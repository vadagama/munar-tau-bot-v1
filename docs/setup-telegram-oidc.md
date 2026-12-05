# Настройка входа через Telegram OIDC (BotFather + Supabase Dashboard)

Пошаговая настройка входа сотрудников в веб-кабинет по [ADR-001](decisions/001-telegram-auth.md).
Выполняется один раз для среды; для пилотной и рабочей сред повторить с их значениями,
не переиспользуя dev-секреты.

Код кабинета уже вызывает провайдер `custom:telegram` (`source/admin/src/lib/telegram-auth.ts`,
`signInWithOAuth`) — настройка по этой инструкции закрывает риск R3 плана VS-1 (точная форма
custom-провайдера проверяется при настройке среды).

## 0. Что нужно

- Доступ к Dashboard Supabase dev-проекта (референс `ohpjqsudibkcymjjuedy` — вымышленные
  данные, HLD §20; Dashboard → Project Settings → General).
- Telegram-аккаунт с доступом к @BotFather.
- Кабинет по HTTPS: `https://osi-admin.pages.dev` ([ADR-002](decisions/002-admin-cloudflare-pages.md)).
  Для локальной проверки — `http://localhost:5173` (`npm run dev -w admin`, публичные
  переменные в `admin/.env.local`).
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
   - Redirect URLs: `https://osi-admin.pages.dev/**` и `http://localhost:5173/**`
     (кабинет делает `redirectTo: window.location.origin`, адрес должен быть в allow-list).

Примечания:

- PKCE закреплён в клиенте кабинета (`flowType: "pkce"` в `lib/supabase.ts`) —
  возврат приходит с `?code=...`, обмен выполняет supabase-js. Не переключать
  клиент на имплицитный поток: дефолт библиотеки устарел и противоречит ADR-001.
- `skip_nonce_check` не включать; если вход упадёт на проверке nonce — это точка проверки R3,
  вернуться к разбору формы провайдера.
- Облачный free-план допускает до 3 custom-провайдеров на проект.

Запасной вариант: если discovery не принимается (ошибка на шаге 7), создать провайдер того же
identifier, но типом **Manual configuration (OAuth2)** с ручными URL Telegram; форму уточнить
по документации из «Источников».

## 3. Привязка профиля (точка О-1)

Первый вход подтверждённого жителя связывает его существующий профиль по [ADR-025](decisions/025-telegram-oidc-profile-id.md). Для первоначального профиля председателя действует отдельная процедура проверенной привязки из [инструкции сида](../source/db/seed/README.md).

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

## Источники

Проверены 2026-10-16:

- [Custom OAuth/OIDC Providers (Supabase)](https://supabase.com/docs/guides/auth/custom-oauth-providers)
- [Self-hosting: пример Telegram (Supabase)](https://supabase.com/docs/guides/self-hosting/self-hosted-custom-oauth-providers)
- [Telegram Login](https://core.telegram.org/bots/telegram-login)


## Уточнение после VS-2

Supabase Auth должен запрашивать scopes `openid` и `profile` и сохранять проверенный числовой claim `id`. В Auth Admin API прочитайте текущую настройку через `GET /auth/v1/admin/custom-providers/custom:telegram`. Затем обновите то же имя провайдера методом `PUT`, передав `custom_claims_allowlist` с добавленным `id` и сохранив ранее указанные поля списка. Для изменения нужна серверная авторизация администратора проекта. Настройки `issuer`, `client_id` и callback сохраняют свои значения.

После настройки и развёртывания API заново войдите через Telegram, чтобы Supabase записал claim в `auth.identities.identity_data.custom_claims.id`. Проверьте ответ `/v1/meta/me` для существующего жителя и его личные обращения в APK. Вход связывает существующий профиль по сохранённой identity и фиксирует аудит. Для учётной записи с несколькими identities автоматическая привязка недоступна.

[Контракт Auth Admin API](https://github.com/supabase/auth/blob/v2.199.0/openapi.yaml) · [ADR-025](decisions/025-telegram-oidc-profile-id.md).
