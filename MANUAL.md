# Разработка приложений ОСИ

Для разработки и приёмки новой фичи или исправления выполните `npm run stand` из `source/`. Команда обновляет локальную копию Frankfurt в OrbStack и запускает три кабинета. Адреса, права на чтение источника, запуск Telegram и путь релиза приведены в [руководстве стенда](docs/guides/local-stand.md).

## Режим среды

Режим проекта задаёт одна строка корневого `environment.mode`: `cloud` (Supabase Cloud + Cloudflare) или `local` (Supabase CLI в Docker OrbStack + localhost). Агенты читают файл до первой команды; порядок переключения и локальный запуск — в [docs/guides/environments.md](docs/guides/environments.md). В режиме `local` нативные сборки `source/native/build.py` не выполняются: им нужен HTTPS-origin.

## Клиенты с облачным бэкендом

Оба клиента собираются на компьютере разработчика. В режиме `cloud` Auth, PostgreSQL, Storage и Edge Functions работают в облачном проекте Supabase Frankfurt; в режиме `local` — в локальном Supabase CLI (Docker OrbStack). Для сборки используйте существующий source/admin/.env.local с VITE_SUPABASE_URL и VITE_SUPABASE_PUBLISHABLE_KEY. При необходимости задайте VITE_SUPABASE_FUNCTION_REGION. Веб и нативные сборки обоих продуктов используют эти публичные параметры.

## Веб

Из корня репозитория установите зависимости. Каждую команду запуска клиента выполняйте в своём терминале.

```sh
npm ci --prefix source
npm run dev --prefix source -w admin -- --strictPort
npm run dev --prefix source -w resident
```

Кабинет сотрудника доступен на http://localhost:5173, жителя на http://localhost:5174.

## Storybook

Из каталога `source` запустите `npm run storybook` и откройте [каталог компонентов](http://localhost:6006). Раздел «Тема» показывает токены. В разделах «Компоненты», «Сотрудник», «Житель» и «Лендинг» используются компоненты приложений и демонстрационные данные. В панели просмотра доступны размеры 390, 834 и 1440 px. Панель Accessibility проверяет выбранную историю. Команда `npm run build-storybook` собирает статический каталог в `source/ui/storybook-static`.

Чтобы обновить палитру, импортируйте блок `:root` из `source/ui/src/theme/tweakcn.css` в редактор tweakcn. Из экспорта Tailwind CSS v4 перенесите значения светлой темы обратно в этот файл. `source/ui/src/theme.css` связывает их с Tailwind и хранит токены состояний и графитовый вариант предпросмотра. [Редактор tweakcn](https://tweakcn.com/editor/theme)

Для компонентов ReUI используется реестр `@reui` в `source/ui/components.json` со стилем Radix Vega. Просматривайте исходники командой `npx shadcn@latest view @reui/<компонент>` из `source/ui`. Адаптированные компоненты хранятся в `source/ui/src/components/ui`. [Реестр ReUI](https://reui.io/docs/registry)

## macOS и Android

Нужны Node.js 22+, Python 3, Go не ниже 1.26.12, Xcode и Wails CLI 3.1.0. Для Android ARM64 используются Android SDK 36, build-tools 36.0.0, NDK 29.0.14206865 и JDK Android Studio. Для воспроизведения сборок на Go 1.26.12 задайте `GOTOOLCHAIN=go1.26.12` перед командами сборки.

```sh
python3 source/native/build.py resident macos
python3 source/native/build.py staff macos
open 'source/native/bin/Мунар Тау — Житель.app'
open 'source/native/bin/Мунар Тау — Сотрудник.app'

python3 source/native/build.py resident android
python3 source/native/build.py staff android
adb install -r source/native/bin/resident.apk
adb install -r source/native/bin/staff.apk
```

Для нескольких устройств укажите adb -s SERIAL. Оба APK подписаны локальным отладочным ключом, устанавливаются рядом и напрямую подключаются к облаку по HTTPS.

Проверяйте версию компилятора в самом Go-бинарнике командой `go version -m <файл>`, затем запускайте `govulncheck -mode=binary <файл>`. В macOS бинарник находится в `Contents/MacOS/` пакета `.app`. Для Android извлеките `lib/arm64-v8a/libwails.so` из APK. Для iOS проверьте исполняемый файл в `.xcarchive/Products/Applications/<приложение>.app/`. Если формат или метаданные файла не поддерживаются сканером, отдельно зафиксируйте результат проверки исходников или промежуточной сборки для той же платформы.
В Android-приложении сотрудника роль «Исполнитель» открывает «Мои задания».
Если у сотрудника есть другие роли, этот раздел доступен из меню кабинета.
Список с адресами, историей и статистикой загружается из `GET /v1/tasks/mine/workspace`.
Операции используют действующие API заданий, визитов, файлов и Telegram OIDC.
Проверка APK на тестовой учётной записи и развёртывание API выполняются отдельно.

## Тестовые сборки для iPhone и Android

Для жителя используется `kz.munartau.resident`, для сотрудника — `kz.munartau.staff`. Оба клиента работают с облаком Frankfurt. Для тестирования используйте выделенные профили. Перед каждой следующей загрузкой увеличивайте номер сборки соответствующего приложения.

### iPhone и TestFlight

Войдите в Xcode → Settings → Accounts с доступом к команде Apple Developer. Команды с `--team` разрешают Xcode зарегистрировать идентификатор и создать профиль подписи. Без этого параметра получается только локальный архив с суффиксом `-unsigned`.

```sh
python3 source/native/build.py resident ios --build-number 1 --team 8URK32RQDL
python3 source/native/build.py staff ios --build-number 1 --team 8URK32RQDL
```

В [App Store Connect](https://appstoreconnect.apple.com/apps) создайте отдельную карточку для каждого Bundle ID. Откройте подписанный архив `source/native/bin/<приложение>-<номер>.xcarchive` в Xcode Organizer. Выберите Distribute App → App Store Connect и загрузите сборку. После обработки проверьте сведения об экспортном контроле и добавьте сборку в группу [внутреннего тестирования TestFlight](https://developer.apple.com/help/app-store-connect/test-a-beta-version/add-internal-testers/). Для жителей без роли App Store Connect используйте внешнее тестирование с Beta App Review. Не выдавайте им служебный доступ.

### Android и Google Play

```sh
python3 source/native/build.py resident play --build-number 1
python3 source/native/build.py staff play --build-number 1
```

Сборка читает ключ загрузки из `~/Library/Application Support/MunarTau/upload/<идентификатор>.p12` и пароль из связки ключей macOS (служба `<идентификатор>.play-upload`, учётная запись `upload`). Храните защищённую резервную копию ключей и паролей отдельно. На другой машине можно задать все четыре переменные `ANDROID_KEYSTORE_FILE`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD` через хранилище секретов.

В [Google Play Console](https://play.google.com/console/) создайте две карточки. Для каждой откройте «Внутреннее тестирование», выберите список тестировщиков, создайте выпуск и загрузите соответствующий `source/native/bin/<приложение>-<номер>.aab`. При первой загрузке настройте Play App Signing. После выпуска во внутреннем канале проверьте ссылку подключения с разрешённого аккаунта. [Инструкция Google](https://support.google.com/googleplay/android-developer/answer/9845334?hl=ru)

На обеих платформах проверьте одновременную установку, вход через Telegram, возврат в нужное приложение и разделение сеансов. При проблеме остановите раздачу в соответствующей группе и загрузите исправление с новым номером.

## Telegram

Обе кнопки входа используют действующий облачный провайдер custom:telegram и PKCE. Подтверждение личности и полномочия профиля описаны в ADR-001 и ADR-004. Боты жителя и сотрудника используют отдельные токены для webhook и уведомлений. Токены ботов и OIDC Client Secret хранятся на сервере.

Callback, зарегистрированный у провайдера, — https://ohpjqsudibkcymjjuedy.supabase.co/auth/v1/callback. В Supabase Auth → URL Configuration разрешены оба локальных веб-адреса и точные нативные адреса kz.munartau.resident://auth/callback и kz.munartau.staff://auth/callback. После подтверждения Telegram возвращает пользователя через Supabase в исходное приложение.

На Android Supabase возвращает Chrome на отдельную HTTPS-страницу. Адреса https://android-return.osi-admin.pages.dev/resident и https://android-return.osi-admin.pages.dev/staff разрешены по отдельности в URL Configuration. Нажатие кнопки запускает соответствующий пакет Android и передаёт одноразовый PKCE-код. После одобрения на телефоне продолжайте в Chrome эмулятора. При просроченном или повторном callback Supabase может вернуть браузер на Site URL проекта (кабинет ОСИ). Новую попытку начинайте из исходного приложения.

Страница возврата находится в source/native/android-return. Публикация на постоянный адрес ветки Pages выполняется из корня репозитория:

```sh
npx wrangler@4 pages deploy source/native/android-return --project-name osi-admin --branch android-return
```

В Frankfurt секрет Edge Function CABINET_ORIGIN перечисляет через запятую origin кабинета Pages, обоих локальных веб-клиентов, https://wails.localhost для Android и wails://localhost для macOS и iOS.

[Настройка облачного Telegram OIDC](docs/guides/setup-telegram-oidc.md) · [Результаты проверок](docs/specs/SPEC-0001-local-clients/verification.md)

### Кабинет жителя в Mini App

Функция `resident-telegram` использует миграцию `resident_telegram_session` и секреты Supabase `TELEGRAM_BOT_TOKEN`, `RESIDENT_TELEGRAM_SESSION_SECRET` и `RESIDENT_TELEGRAM_ORIGIN`. Для ключа сеанса используйте отдельные 32 случайных байта в hex-представлении. Origin задаётся точным HTTPS-адресом кабинета жителя. [Контракт сеанса и ограничения](docs/decisions/026-resident-mini-app-session.md).

На демонстрационной среде сначала примените миграцию и опубликуйте `resident-telegram` с настройками из `source/supabase/config.toml`. Соберите workspace `resident` с публичными параметрами нужного Supabase и опубликуйте его на Pages. Добавьте origin кабинета жителя в `CABINET_ORIGIN` для обычного OIDC API и в разрешённые адреса возврата Supabase Auth. В BotFather настройте Main Mini App бота жителя на этот HTTPS-адрес, затем назначьте ссылку в кнопке меню.

Проверьте запуск из меню, переход с подписанной целью, недоступность пересланной карточки второму профилю, выход и повторное открытие. Только после этого на той же среде задайте `RESIDENT_TELEGRAM_LINKS_ENABLED=true` и имя бота в `TELEGRAM_BOT_USERNAME` без `@`. Новые поддерживаемые уведомления будут открывать карточки внутри Telegram. Уточнения и результаты обращений поддерживают действие из карточки. Кнопка **Открыть приложение** в уведомлении **Решение по анкете** открывает профиль текущего пользователя. Уточнение анкеты, раздел доступов и события визита используют чатовые переходы. Для возврата новых уведомлений к чатовым кнопкам выключите флаг. [Настройка запуска Mini App в Telegram](https://core.telegram.org/bots/webapps#launching-the-main-mini-app)

## Проверки

В CI сборки кабинетов проверяются в задаче Node и передаются как артефакт
`pages-static`. При отправке в `main` сборка получает публичные переменные
`VITE_*` из GitHub Actions Variables. При проверке PR параметры целевой
среды не передаются. Supabase и Cloudflare Pages публикуются отдельными
задачами. Секреты каждого провайдера доступны только шагам публикации
этого провайдера. Cloudflare повторно проверяет полученный артефакт и
загружает статику без повторной сборки.

- Установка: `npm ci --prefix source`
- Линт: `npm run lint` (из `source/`)
- Типы: `npm run typecheck` (из `source/`)
- Модульные тесты: `npm test` (Vitest: core, admin, resident, ui)
- Сборка: `npm run build` (из `source/`)
- Storybook: `npm run storybook` и `npm run build-storybook` (из `source/`)
- Сборка кабинета: `npm run build -w admin`
- Функции Deno из `source/`: `export DENO_NO_PACKAGE_JSON=1`, `deno install --frozen --lockfile-only`, затем `deno task check`, `deno task lint`, `deno task test`
- Аудит зависимостей из `source/`: `npm audit`, `DENO_NO_PACKAGE_JSON=1 deno audit --frozen-lockfile`. В `deno.lock` фиксируется дерево Edge Functions. При обновлении ExcelJS сверяйте `archiver`, `unzipper`, `uuid` и `glob` в обоих lock-файлах и проверяйте чтение и запись XLSX.
- Секреты в сборке: `sh tools/scripts/check-build-secrets.sh admin/dist`
- Тест сканера запускается из `source/` командой `sh tools/scripts/check-build-secrets.test.sh`. При совпадении сканер завершается с кодом 1, при ошибке чтения с кодом 2. В журнал попадает только общий статус без совпавших строк и имён файлов.
- Интеграционные тесты: `RUN_INTEGRATION_TESTS=1 npm run test:integration` — только по явному запросу, нужен `TEST_DATABASE_URL`
- Playwright: не установлен (см. `docs/guides/agent-policy.md`); браузерные сценарии — jsdom

## Чек-лист готовности

| Компонент | Проверка | Что подтверждает |
| --- | --- | --- |
| Node | `node --version` (≥22) | окружение сборки |
| Зависимости | `npm ci --prefix source` | lockfile воспроизводим |
| Линт | `npm run lint` | стиль и правила ESLint |
| Типы | `npm run typecheck` | TypeScript по workspaces |
| Тесты | `npm test` | модульные Vitest |
| Сборка | `npm run build` | production-сборки |
| Storybook | `npm run build-storybook` | каталог компонентов собирается |
| Функции | `deno task check` | Edge Functions |
| Секреты | `sh tools/scripts/check-build-secrets.sh admin/dist` | в статике нет секретов |
| Индекс | `list_projects`, `search_graph` | граф кода и документов |

## Индекс кода и документации

- Инструмент — MCP `codebase-memory-mcp`, корень — текущее дерево репозитория.
- Исключения — `.cbmignore`.
- Первичная и повторная индексация — `index_repository` из корня; проверка — `list_projects` и `index_status`.
- После правок кода или документов индекс обновляется повторно.
- В новом worktree индекс строится заново: проект определяется по абсолютному пути.

## Целевой UI и эксперименты

- Целевые приложения — `source/admin` (кабинет), `source/resident` (веб-клиент жителя), `source/native` (Wails).
- Библиотека компонентов — `source/ui` (shadcn/ui, ADR-023); истории — `source/ui/src/*.stories.tsx`.
- Проверки UI — `npm run typecheck`, `npm run lint`, `npm test` кабинета, `npm run build-storybook`, Accessibility в Storybook (`@storybook/addon-a11y`).
- Дизайн-система — ADR-023 (токены: `#244c43`, `#2e5f54`, `#f6f7f8`, `#24292f`); `docs/ui/DESIGN.md` пока не создан.
- Эксперименты — `prototypes/dashboard-library` (`PROTOTYPE-0001`, status `testing`); единый стек — React + TypeScript + Vite.
- Impeccable — глобальный навык; результаты ревью — `.impeccable/`.
- Мобильный кабинет жителя на вымышленных данных — [прототип и запуск](prototypes/resident-prototype/README.md). Вариант для исполнителя описан в [прототипе исполнителя](prototypes/worker-prototype/README.md).

## ADE, модели и харнесы

- `engineering.yaml`: `ai.surfaces: [zed]`, `primary_surface: zed`; другие среды используют указатели на `AGENTS.md`.
- `ai.assignments` пуст, роли не назначены — точные модели выбирает владелец; `fallback: ask`.
- Результаты проверки харнеса и модели фиксируются здесь после фактического запуска.

## Проектные исключения

Отклонения от платформы (стек, документы, проверки, модели) — `docs/guides/agent-policy.md`.

## Результаты проверки (2026-12-05)

- Версии: `node` v22.23.2, `npm` 10.9.8, `deno` 2.9.7, `python3` 3.14.8, `go` 1.25.5.
- `npm ci` — 965 пакетов; `npm audit` сообщает 28 уязвимостей (19 moderate, 6 high, 3 critical) — не исправлялись.
- `npm run typecheck` — успешно (все workspaces).
- `npm run lint` — успешно.
- `npm test` — core 1237, admin 445; у `resident` и `ui` нет test-скрипта.
- `npm run build` — успешно (`admin`, `resident`, `landing` и др.).
- `npm run build-storybook` — успешно; `axe` входит в сборку.
- `deno task check` и `deno task lint` — успешно.
- `sh tools/scripts/check-build-secrets.sh admin/dist` — секретов не найдено.
- Индекс `codebase-memory-mcp` — 9363 узла, 42912 связей.

Не запускались: интеграционные тесты (по решению 23.10.2026 — только явный запрос) и Playwright (не установлен).
