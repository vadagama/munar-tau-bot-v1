# Настройка входа через Telegram OIDC (BotFather + Supabase Dashboard)

Пошаговая настройка входа сотрудников в веб-кабинет по [ADR-001](../decisions/001-telegram-auth.md).
Выполняется один раз для среды; для пилотной и рабочей сред повторить с их значениями,
не переиспользуя dev-секреты.

Код кабинета уже вызывает провайдер `custom:telegram` (`source/client/src/telegram-auth.ts`,
`signInWithOAuth`) — настройка по этой инструкции закрывает риск R3 плана VS-1 (точная форма
custom-провайдера проверяется при настройке среды).

## 0. Что нужно

- Доступ к Dashboard Supabase dev-проекта (референс `ohpjqsudibkcymjjuedy` — вымышленные
  данные, HLD §20; Dashboard → Project Settings → General).
- Telegram-аккаунт с доступом к @BotFather.
- Клиенты по HTTPS: кабинет ОСИ `https://osi-admin.pages.dev`, кабинет сотрудника `https://osi-worker.pages.dev`, кабинет жителя `https://osi-resident.pages.dev` ([ADR-002](../decisions/002-admin-cloudflare-pages.md), [ADR-022](../decisions/022-local-client-apps.md)). Для локальной проверки — `http://localhost:5173` (`admin`), `http://localhost:5174` (`resident`), `http://localhost:5188` (`worker`) с публичными переменными в `.env.local` соответствующего workspace.
- Нативные приложения жителя и сотрудника (Wails, ADR-022) возвращаются по `kz.munartau.resident://auth/callback` и `kz.munartau.staff://auth/callback`; Android использует промежуточные HTTPS-адреса `https://android-return.osi-admin.pages.dev/resident` и `https://android-return.osi-admin.pages.dev/staff` (подробнее — `MANUAL.md`, раздел «Telegram»).
- Требование ADR-001: Supabase Auth не ниже v2.196.0 (в облачных проектах версия актуальная;
  критично при переносе на self-hosted).

## 1. BotFather: Client ID, Client Secret и callback

1. Откройте **@BotFather** в Telegram и запустите его мини-апп.
2. Выберите бота (для dev допустим тот же бот, что и для webhook бота — на OIDC это не влияет).
3. Откройте раздел **Login Widget**.
4. Если OIDC-полей нет — нажмите **Switch to OpenID Connect Login**.
5. **Add a Redirect URI** → введите callback Supabase dev-проекта:

   ```
   https://ohpjqsudibkcymjjuedy.supabase.co/auth/v1/callback
   ```

6. С этого же экрана возьмите **Client ID** и **Client Secret**. Client Secret — секрет
   провайдера: хранится только в Supabase Dashboard; не в коде, не в `.env*`, не в статической
   сборке (см. AGENTS.md, «Границы и безопасность»).

Для рабочей среды: повторить шаги 1–6 с callback рабочей среды и отдельными учётными данными.

## 2. Supabase Dashboard: провайдер и адреса возврата

1. **Authentication → Sign In / Providers → New Provider**, способ конфигурации —
   **Auto-discovery (OIDC)**.
2. Identifier: `custom:telegram` — ровно это значение использует `telegram-auth.ts`.
3. Client ID и Client Secret — из раздела 1.
4. Issuer URL: `https://oauth.telegram.org` (endpoints подтянутся через discovery).
5. Scopes: `openid`, `profile`; `phone` — только если нужен номер телефона.
6. **Email optional: включить** — Telegram не возвращает email, без этого вход не проходит.
7. Callback URL на форме (read-only) должен совпасть с URI из раздела 1 →
   **Create and enable provider**.
8. **Authentication → URL Configuration**:
   - Site URL: `https://osi-admin.pages.dev`
   - Redirect URLs: `https://osi-admin.pages.dev/**`, `https://osi-worker.pages.dev/**`, `https://osi-resident.pages.dev/**`, `http://localhost:5173/**`, `http://localhost:5174/**`, `http://localhost:5188/**` (клиенты делают `redirectTo: window.location.origin`, адрес должен быть в allow-list).
   - Для нативных приложений добавьте `kz.munartau.resident://auth/callback`, `kz.munartau.staff://auth/callback`, `https://android-return.osi-admin.pages.dev/resident` и `https://android-return.osi-admin.pages.dev/staff`.

Примечания:

- PKCE закреплён в клиенте кабинета (`flowType: "pkce"` в `source/client/src/supabase.ts`) —
  возврат приходит с `?code=...`, обмен выполняет supabase-js. Не переключать
  клиент на имплицитный поток: дефолт библиотеки устарел и противоречит ADR-001.
- `skip_nonce_check` не включать; если вход упадёт на проверке nonce — это точка проверки R3,
  вернуться к разбору формы провайдера.
- Облачный free-план допускает до 3 custom-провайдеров на проект.
- Секрет Edge Functions `CABINET_ORIGIN` перечисляет через запятую origin кабинета Pages, обоих локальных веб-клиентов, `https://wails.localhost` (Android) и `wails://localhost` (macOS/iOS): CORS API проверяет список.

Запасной вариант: если discovery не принимается (ошибка на шаге 7), создать провайдер того же
identifier, но типом **Manual configuration (OAuth2)** с ручными URL Telegram; форму уточнить
по документации из «Источников».

## 3. Привязка профиля (точка О-1)

Первый вход даёт 401 `NO_PROFILE` — это ожидаемо: вход не выдаёт роль (AUTH-01),
пользователь создан в `auth.users`, но ещё не связан с профилем ОСИ.

1. Выполните вход в кабинет через Telegram (раздел 2 настроен).
2. Dashboard → **Authentication → Users** → скопируйте `id` нового пользователя
   (claim `sub` его JWT).
3. Привяжите профиль по `source/db/seed/README.md`:

   ```sql
   -- Председатель (техадминистратор — telegram_user_id = 900000000002)
   update profile set supabase_user_id = '<SUB ИЗ AUTH.USERS>'
   where telegram_user_id = 900000000001;
   ```

4. Повторный вход: `/v1/meta/me` возвращает роли и пределы сеанса AUTH-06.

## 4. Проверка

По «Проверке при реализации» ADR-001 сразу после настройки:

- Назначенный сотрудник входит через Telegram и видит только разрешённые данные.
- Пользователь без привязанного профиля не получает доступа (401 `NO_PROFILE`).
- Изменение username в Telegram не меняет полномочия (привязка по `sub`, не по username).

Проверки отзыва полномочий и переноса привязки выполняются на срезах с бот-контуром
и эмуляцией (полный перечень — ADR-001).

## 5. Диагностика: после аутентификации в Telegram возврата нет

Симптом: на странице oauth.telegram.org вход проходит, но кабинет не открывается —
браузер остаётся на Telegram/Supabase или возвращается на страницу входа без входа.
Кабинет показывает ошибку возврата на странице входа («Ошибка входа через Telegram»
с описанием от Auth-сервера) — начните с этого сообщения.

Типовые причины (по порядку проверки):

1. **Callback в BotFather не соответствует среде.** Redirect URI в
   BotFather → Login Widget должен указывать на callback той же среды, что в
   `VITE_SUPABASE_URL` кабинета. После переноса стенда 2026-10-17 это
   `https://ohpjqsudibkcymjjuedy.supabase.co/auth/v1/callback`; старый callback
   ломает обмен кода уже после подтверждения входа на стороне Telegram.
2. **Ошибка на стороне Supabase** (обмен кода с провайдером, проверка nonce,
   привязка identity) — код и описание приходят в `error_description` на странице
   входа; сопоставьте с логами Auth в Dashboard.
3. **Адрес возврата не в allow-list.** Кабинет возвращает браузер на
   `window.location.origin` — адрес должен проходить Authentication → URL
   Configuration → Redirect URLs (например, `http://localhost:5173/**`). Адреса
   `localhost` и `127.0.0.1` с любым портом GoTrue допускает по умолчанию —
   это актуально для нестандартных хостов (туннели, IP, другой порт по HTTPS).
4. **Возврат с кодом есть, а сеанса нет.** Теперь кабинет показывает это
   отдельно («Возврат из Telegram получен, но сеанс не создан»): обмен кода
   на сеанс провалился уже в браузере. Смотрите консоль браузера (запрос
   `POST /auth/v1/token?grant_type=pkce`) и логи Supabase Auth: типовые
   причины — возврат открыт в другом браузере/профиле, чем был начат вход
   (code_verifier хранится в localStorage исходного origin), повторное
   открытие устаревшей ссылки возврата, отказ Supabase Auth.

## 6. Telegram Mini App (ADR-026, ADR-027)

Mini App не использует OIDC-провайдер Supabase: сеанс выпускают Edge Functions `resident-telegram` (бот жителя) и `worker-telegram` (бот сотрудника). Функция проверяет подпись запуска Telegram (HMAC токена бота, `auth_date`, окно 5 минут), обменивает одноразовый `exchange_nonce` на непрозрачный токен и далее проверяет PDP/AUTH-06 на каждом запросе.

- В BotFather укажите Main Mini App: для `@munar_tau_user_bot` — `https://osi-resident.pages.dev`, для `@munar_tau_worker_bot` — `https://osi-worker.pages.dev`; кнопку меню направьте на тот же адрес.
- Для жителя используются секреты `TELEGRAM_BOT_TOKEN`, `RESIDENT_TELEGRAM_SESSION_SECRET` и `RESIDENT_TELEGRAM_ORIGIN`; секреты `worker-telegram` и параметры функций — по ADR-027 и `source/supabase/config.toml`.
- Переходы из уведомлений жителя включаются только после стендовой проверки флагом `RESIDENT_TELEGRAM_LINKS_ENABLED=true` и `TELEGRAM_BOT_USERNAME` без `@`.
- Обычный вход в веб-клиенты через провайдер `custom:telegram` сохраняется; Mini App отдельных провайдеров в Supabase Dashboard не требуется.

## Источники

Проверены 2026-10-16; актуализировано 2026-12-20:

- [Custom OAuth/OIDC Providers (Supabase)](https://supabase.com/docs/guides/auth/custom-oauth-providers)
- [Self-hosting: пример Telegram (Supabase)](https://supabase.com/docs/guides/self-hosting/self-hosted-custom-oauth-providers)
- [Telegram Login](https://core.telegram.org/bots/telegram-login)


## Уточнение после VS-2

Подтверждённые в боте профили и восстановленные привязки подключаются к кабинету автоматически **только** по серверной auth.identities провайдера custom:telegram: provider_id должен совпадать с проверенным Telegram ID профиля. Вход не создаёт person/profile и не выдаёт назначения. Редактируемые пользователем metadata, email, телефон и username не участвуют. Учётная запись Auth с несколькими identities не используется для автоматического первичного сопоставления. Для первого председателя по-прежнему требуется проверенная первоначальная настройка, а не самостоятельная регистрация с выбором служебной роли. Подробнее — ADR-004.
