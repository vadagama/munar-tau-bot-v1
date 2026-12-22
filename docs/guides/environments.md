# Облачный и локальный режим (переключатель среды)

Режим работы проекта задаётся **одной строкой** в корневом файле
[`environment.mode`](../../environment.mode): `cloud` или `local`. Агенты читают
этот файл до первой команды (см. `AGENTS.md`, «Режим среды») и действуют по
этому руководству. Пользователь меняет строку в IDE сам либо просит агента —
навык `switch-environment` и скрипт `environment-mode.mjs` делают то же самое.

Решение зафиксировано в [ADR-033](../decisions/033-cloud-local-mode-switch.md).

## Переключатель

| Значение | Контур | Когда использовать |
| --- | --- | --- |
| `cloud` | Supabase Cloud (демонстрационный стенд Frankfurt `eu-central-1`) и Cloudflare (Pages, Worker, R2) | работа с облачным стендом, деплой, проверка облака и ботов |
| `local` | Supabase CLI в Docker OrbStack и localhost-адреса (Vite, функции, Worker) | локальная разработка и тестирование на вымышленных данных |

Изменить вручную — отредактировать единственную строку файла
`environment.mode`. Агент делает это по явной просьбе пользователя навыком
`switch-environment`.

Команды из `source/`:

```sh
npm run env:show                  # показать текущий режим и адреса
npm run env:switch -- local       # переключить одну строку на local
npm run env:switch -- cloud       # вернуть облачный режим
npm run env:check                 # проверить согласованность режима и .env.local
```

Скрипт `tools/scripts/environment-mode.mjs` не печатает секреты и не меняет
`.env.local` сам: он переключает строку, показывает следующие шаги и проверяет
несоответствия. Привести файлы окружения к выбранному контуру должен агент по
навыку `switch-environment` или пользователь вручную.

Переключение режима **не переносит данные и не меняет секреты**. Не смешивайте
контуры: облачные ключи и адреса не должны попадать в локальный стенд, а
локальные — в облако.

## Что меняется

| Компонент | `cloud` | `local` |
| --- | --- | --- |
| Данные, Auth, Storage, Edge Functions | Supabase Cloud: Frankfurt `ohpjqsudibkcymjjuedy` (демо, `eu-central-1`); Sydney `fuwsmewtmxmzttwkbdex` — только тестовая БД | Supabase CLI в Docker OrbStack: API `http://127.0.0.1:54321`, PostgreSQL `127.0.0.1:54322`, Studio `http://127.0.0.1:54323`, Inbucket `http://127.0.0.1:54324` |
| Функции | развёрнутые `api`, `bot-webhook`, `jobs`, `resident-telegram`, `worker-telegram`; путь `/functions/v1/<имя>` | локальный runtime функций; `VITE_SUPABASE_FUNCTION_REGION` пустой |
| Кабинет и клиенты | Cloudflare Pages: `osi-admin.pages.dev`, `osi-resident.pages.dev`, `osi-worker.pages.dev`, `munar-tau-residents` | Vite на localhost: кабинет `http://localhost:5173`, житель `http://localhost:5174`, сотрудник `http://localhost:5188`; лендинг `http://127.0.0.1:4174` |
| Файлы | Cloudflare R2 (`FILE_STORAGE_BACKEND=r2`, ADR-025) или Supabase Storage по ADR-003 | Supabase Storage локального стека (`FILE_STORAGE_BACKEND=supabase`) |
| AI-ассистент | Cloudflare Worker `munar-assistant` | `wrangler dev` на `127.0.0.1:8787`; `VITE_ASSISTANT_WS_URL=ws://127.0.0.1:8787` |
| Тестовая БД | Sydney `fuwsmewtmxmzttwkbdex` (session pooler 5432) в `TEST_DATABASE_URL` | локальная БД `postgresql://postgres:postgres@127.0.0.1:54322/postgres` |
| Telegram | облачные webhook'и ботов и OIDC-провайдер Supabase | локальные/тестовые сценарии и канал `simulator`; реальные webhook'и не регистрируются |
| Нативные сборки | `source/native/build.py` собирает клиенты на облачный HTTPS-origin | не собираются: сборка требует HTTPS-origin |

## Режим cloud

Облачный режим — текущее поведение проекта; команды из `AGENTS.md` и
`MANUAL.md` относятся к нему.

Проверьте файлы окружения (они не коммитятся, `.env*` в `.gitignore`):

- `source/.env.local` — серверные переменные и CLI: `SUPABASE_PROJECT_ID`,
  `SUPABASE_ACCESS_TOKEN`, `SUPABASE_DB_PASSWORD`, токены ботов, секреты
  webhook'ов, `X_ASSISTANT_SECRET`, `ASSISTANT_API_KEY_SECRET`;
  `TEST_DATABASE_URL` — только Sydney, session pooler (5432).
  Шаблон: [`source/tools/scripts/env.example.txt`](../../source/tools/scripts/env.example.txt).
- `source/admin/.env.local` — публичные параметры клиентов:
  `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`,
  `VITE_SUPABASE_FUNCTION_REGION=eu-central-1` для стенда Frankfurt (ADR-005),
  при необходимости `VITE_ASSISTANT_WS_URL=wss://…`. Клиенты `resident` и
  `worker` читают этот же файл (`envDir: "../admin"`). Секреты в него
  помещать запрещено.
- Локальный прокси на облако допустим по `source/admin/README.md`:
  `VITE_SUPABASE_URL=http://localhost:5173` и `ADMIN_UPSTREAM_URL=<облачный Supabase>`
  — тогда Vite проксирует `/auth/v1` и `/functions/v1`, а браузер ходит на свой
  origin.

Типовые действия (из `source/`, подробности — `AGENTS.md` и `MANUAL.md`):

```sh
npm run dev -w admin -- --strictPort   # http://localhost:5173
npm run dev -w resident                # http://localhost:5174
npm run dev -w worker                  # http://localhost:5188
npm run db:push                        # миграции в облако через supabase-with-env.mjs
node tools/scripts/supabase-with-env.mjs functions deploy api --use-api --import-map deno.json
node tools/scripts/wrangler-with-env.mjs pages deploy admin/dist --project-name "$CF_PAGES_PROJECT"
```

Правила:

- Frankfurt — демонстрационный стенд только с вымышленными данными; реальные
  персональные данные и рабочие секреты туда не переносятся.
- Очищающие интеграционные тесты — только Sydney (или локальная БД в режиме
  `local`), никогда Frankfurt/пилот/рабочая среда. Запуск — только по явному
  запросу пользователя (`RUN_INTEGRATION_TESTS=1 npm run test:integration`).
- Любой деплой и изменение секретов — после явного подтверждения пользователя
  (навык `service-release`). Секреты не печатать.

## Режим local

Локальный режим поднимает тестовый стенд на этой машине: Supabase в Docker
через **OrbStack** и клиенты/функции на **localhost**.

### Предпосылки

- OrbStack запущен (`orb start` или приложение OrbStack), проверка: `docker info`.
- Node.js 22+ и Deno 2 (как в `AGENTS.md`).
- Supabase CLI — через `npx --yes supabase@^2` (проект проверен с CLI 2.12x;
  v3 не используется).

### 1. Локальный Supabase

Из `source/supabase`:

```sh
npx --yes supabase@^2 start
npx --yes supabase@^2 status -o env
```

Первый старт поднимает контейнеры в OrbStack. `status -o env` печатает
локальные URL и ключи (API `http://127.0.0.1:54321`, БД
`postgresql://postgres:postgres@127.0.0.1:54322/postgres`, Studio
`http://127.0.0.1:54323`, Inbucket `http://127.0.0.1:54324`).

Применить миграции и сид:

```sh
npx --yes supabase@^2 db reset
```

`db reset` применяет `source/supabase/migrations` (symlink на
`source/db/migrations`) и `seed.sql` (symlink на
`source/db/seed/identity_dev.sql`). Другие сиды из `source/db/seed/` не
подключены к symlink и при необходимости применяются отдельно. Остановка:
`npx --yes supabase@^2 stop` (без `--no-backup`, чтобы не удалять тома без
подтверждения).

### 2. Публичные переменные клиентов

`source/admin/.env.local` в локальном режиме:

```dotenv
VITE_SUPABASE_URL=http://127.0.0.1:54321
VITE_SUPABASE_PUBLISHABLE_KEY=<локальный anon/publishable key из supabase status -o env>
VITE_SUPABASE_FUNCTION_REGION=
```

- `ADMIN_UPSTREAM_URL` не нужен: в локальном режиме прокси на облако не
  используется.
- `VITE_SUPABASE_FUNCTION_REGION` должен быть пустым (ADR-005).
- Клиенты `resident` и `worker` читают тот же файл через `envDir: "../admin"`.
- Перед заменой облачных значений сохраните их, например в
  `source/admin/.env.cloud.local` (файл в `.gitignore`).
- Запуск клиентов — те же команды Vite из `source/`; адреса localhost выше.
- Встроенная панель AI-ассистента без `VITE_ASSISTANT_WS_URL` не подключается;
  для локального Worker задайте `ws://127.0.0.1:8787`.

### 3. Функции и серверные переменные

Шаблон локальных серверных переменных:
[`source/tools/scripts/env.local.example.txt`](../../source/tools/scripts/env.local.example.txt).
Основные значения: `SUPABASE_URL=http://127.0.0.1:54321`,
`SUPABASE_DB_URL=postgresql://postgres:postgres@127.0.0.1:54322/postgres`,
`SUPABASE_SERVICE_ROLE_KEY` и `SUPABASE_JWKS` из локального стенда/тестовой
пары, `FILE_STORAGE_BACKEND=supabase`,
`TEST_DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:54322/postgres`.

Запуск локального runtime функций:

```sh
cd source/supabase
npx --yes supabase@^2 functions serve api --env-file ../.env.local --import-map ../deno.json
```

Важно (проверка 5 декабря 2026, см.
[`docs/specs/SPEC-0001-local-clients/verification.md`](../specs/SPEC-0001-local-clients/verification.md)):
- исходный `config.toml` с symlink `core`/`functions` давал `BOOT_ERROR` на
  импорте `core` в локальном edge-runtime; рабочий локальный конфиг указывал
  физические entrypoint, import map и монтировал `exceljs-document.d.ts`;
- фоновый runtime команды `start` не разрешал имя контейнера PostgreSQL в Node
  DNS; команда `serve` использует алиас `db`;
- локальный Auth может подписывать JWT иначе, чем облачный ES256; проверка
  `verifyJwt` требует ES256 (JWKS). Для прямой проверки API используйте
  тестовую пару подписи `core/src/testing/sign-jwt.ts` или локальный JWKS,
  если Auth выдаёт ES256.

Прямой запуск из Deno (альтернатива для точечной проверки):
`deno run --env-file=... functions/api/index.ts` (аналогично `bot-webhook`,
`jobs`, `resident-telegram`, `worker-telegram`).

В локальном режиме:
- не задавайте реальные токены Telegram-ботов и не регистрируйте webhook'и —
  тестовые уведомления идут в канал `simulator`;
- `FILE_STORAGE_BACKEND=supabase` (без Cloudflare R2);
- `CABINET_ORIGIN` можно не задавать: без него функция `api` разрешает
  localhost-origin в dev (см. `source/functions/api/http.ts`).

### 4. AI-ассистент

Из `source/assistant`:

```sh
npx wrangler dev    # http://127.0.0.1:8787
```

Секреты локального Worker (`.dev.vars`, не коммитится; не печатать):
`SUPABASE_URL=http://127.0.0.1:54321`, `SUPABASE_JWKS`, `CABINET_ORIGIN=http://localhost:5173`,
`X_ASSISTANT_SECRET` (локальное значение). Ассистент выключен сервером по
умолчанию; платных запросов при открытии главной не делать (ADR-021/028).

### 5. Проверка локального стенда

```sh
npm run env:check          # из source/: режим, .env.local, OrbStack, ответ 127.0.0.1:54321
curl -s -H "apikey: <локальный anon key>" http://127.0.0.1:54321/functions/v1/api/v1/meta/health
```

Ожидаемо: `{"status":"ok","service":"api",...}`. Клиенты открываются на
localhost-адресах выше. В режиме `local` **ничего не деплоится** и реальные
webhook'и не регистрируются.

## Переключение cloud ↔ local: чек-лист

1. Покажите текущий режим: `npm run env:show` и `npm run env:check` (из `source/`).
2. Измените одну строку: `npm run env:switch -- local|cloud` или
   `environment.mode` вручную.
3. **Cloud → local:** запустите OrbStack и `supabase start`, при необходимости
   `db reset`; сохраните облачные `.env.local` в резервную копию
   (`.env.cloud.local`); переведите `source/admin/.env.local` на
   `http://127.0.0.1:54321` с пустым регионом; серверные переменные — по
   локальному шаблону; перезапустите dev-серверы/функции (Vite читает env при
   старте); не деплоить.
4. **Local → cloud:** верните облачные значения в `source/admin/.env.local`
   (`eu-central-1` для стенда) и `source/.env.local` (`TEST_DATABASE_URL` —
   Sydney); локальный Supabase можно остановить `supabase stop`; деплой —
   только по отдельному явному подтверждению.
5. Выполните `npm run env:check` и зафиксируйте результат без секретов.
6. Не смешивайте контуры: облачные ключи/адреса не попадают в local, локальные
   — в облако; Frankfurt/пилот/рабочие данные не используются для очищающих
   тестов.

## Связанные документы

- [ADR-033. Переключатель облачного и локального режимов](../decisions/033-cloud-local-mode-switch.md)
- [ADR-003. TypeScript, Edge Functions и разделение сред](../decisions/003-edge-functions-and-environments.md)
- [ADR-002. Статическая админка на Cloudflare Pages](../decisions/002-admin-cloudflare-pages.md)
- [ADR-021. AI-ассистент на Cloudflare Worker](../decisions/021-ai-assistant-cloudflare-worker.md)
- [ADR-025. Cloudflare R2 для файлов стенда](../decisions/025-r2-attachments.md)
- [AGENTS.md](../../AGENTS.md) · [MANUAL.md](../../MANUAL.md) · [README.md](../../README.md)
- [Проверка локального стенда SPEC-0001](../specs/SPEC-0001-local-clients/verification.md)
- [Кабинет: переменные среды](../../source/admin/README.md)
