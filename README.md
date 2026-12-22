# Мунар Тау — ОСИ

Репозиторий `munar-tau-bot-v1`: система управления ОСИ жилого комплекса «Мунар Тау» — около 45 трёхэтажных домов, около 600 квартир, коммерческие помещения, паркинги и кладовки.

Система заменяет процесс «всё через WhatsApp» на управляемый: у каждого обращения есть номер, состояние, срок и ответственный; полномочия проверяет серверный PDP при каждом запросе; действия и переходы состояний фиксируются в журнале. В репозитории — два Telegram-бота (`@munar_tau_user_bot` — жители, `@munar_tau_worker_bot` — сотрудники), веб-кабинет ОСИ, веб-клиенты жителя и сотрудника (включая Telegram Mini App), нативные приложения для macOS, iOS и Android, публичный лендинг жителей и AI-ассистент кабинета.

## Возможности

- **Обращения жителей** — жизненный цикл от черновика до подтверждённого результата: уточнение, отсрочка, доработка, отмена, отказ и оспаривание; переписка, совместные участники, файлы; оценка 1–5.
- **Задания и визиты** — назначение любому действующему сотруднику, принятие и отказ, отчёт с доказательствами, приёмка, приостановка, переназначение, отмена; согласование визита исполнителя.
- **Общие работы и аварии** — один объём работ для нескольких обращений, инцидент с дежурством, охватом, частичным восстановлением и адресными уведомлениями.
- **Документы и публикации** — версии и обязательные документы, финансовые отчёты с разрешением председателя, объявления, отчёты о работах, плановые отключения.
- **Опросы и инициативы** — информационные опросы, предложения жителей, поддержка, этапы, модерация и оспаривание.
- **Регистрация и реестр** — анкета-минимум, приглашения и привязка помещений, связи и споры, импорт Excel, справочник жителей.
- **Заявки на проезд и пропуска** — отдельный домен по ADR-024: формы, назначения, регламент реакции охраны.
- **Сотрудники и роли** — иерархия председатель → администратор → заместитель → исполнитель, наследование полномочий, техадминистратор, эмуляция тестовых персон для проверки ролей.
- **Регламенты времени и уведомления** — декларативные сроки (TIM), эскалации, очередь уведомлений с проверкой аудитории, два бота.
- **Отчётность и журнал** — операционные отчёты и выгрузки по правам, append-only журнал действий.
- **AI-ассистент** — пилот read-only на Cloudflare Worker + Durable Objects; по умолчанию выключен сервером.

## Архитектура

- **Клиенты.** `source/admin` — кабинет ОСИ на Vite + React 18 + Refine v4 + shadcn/ui; `source/resident` — кабинет жителя для telegram; `source/worker` — кабинет сотрудника для telegram; `source/native` — оболочки Wails 3.1 для macOS, iOS и Android; `source/landing` — статический лендинг жителей. Общая библиотека компонентов и тема — `source/ui` (shadcn/ui, Radix/ReUI, Tailwind CSS v4, Storybook).
- **Сервер.** Supabase Edge Functions. Бизнес-правила общие для ботов и кабинета и живут в `source/core` — домены requests, tasks, incidents, documents, publications, polls, initiatives, reports, registrations, registry, access-applications, notifications, timing, audit, emulation и другие.
- **Данные.** PostgreSQL (Supabase) и S3 Bucket.
- **Размещение.** Статика клиентов и лендинга — Cloudflare Pages, API и данные — Supabase.

## Структура репозитория

- `source/` — монорепозиторий npm workspaces:
  - `core/` — общие домены, PDP, шаблоны сообщений ботов, типы и SQL-репозитории;
  - `admin/`, `resident/`, `worker/` — веб-клиенты кабинета ОСИ, жителя и сотрудника;
  - `ui/` — общая библиотека компонентов, тема и Storybook;
  - `landing/` — статический лендинг жителей без клиентского JS;
  - `assistant/` — AI-ассистент;
  - `functions/` — Edge Functions (`api`, `bot-webhook`, `jobs`, `resident-telegram`, `worker-telegram`);
  - `db/` — миграции, `rls.sql`, сиды; `supabase/` — `config.toml` и symlink миграций и сида;
  - `native/` — нативные приложения Wails и скрипт сборки;
  - `tools/` — служебные скрипты (окружение, боты, проверки, деплой).
- `docs/` — документация: требования, процессы, HLD/LLD, ADR, спецификации, приёмка;
- `tasks/` — планы, реестры задач и аудиты.
- `prototypes/` — эксперименты (`dashboard-library`, `estate-map`) и прототипы интерфейсов (`resident-prototype`, `worker-prototype`, `worker-mini-prototype`).
- `.github/workflows/ci.yml` — CI и условный деплой.

## Быстрый старт

### Требования

- Node.js 22+ (`source/.nvmrc`) и npm;
- Deno 2 — для Edge Functions;
- Python 3, Go 1.26+, Wails CLI 3.1.0, Xcode и Android SDK 36 — только для нативных приложений.

### Установка и веб-клиенты

Из корня репозитория:

```sh
npm ci --prefix source
npm run dev --prefix source -w admin -- --strictPort   # http://localhost:5173 — кабинет ОСИ
npm run dev --prefix source -w resident                # http://localhost:5174 — клиент жителя
npm run dev --prefix source -w worker                  # http://localhost:5188 — кабинет сотрудника
```

Storybook и лендинг — из каталога `source/`:

```sh
npm run storybook          # http://localhost:6006
npm run build -w landing
npm run preview -w landing # http://127.0.0.1:4174
```

### Функции, база и боты

Из каталога `source/`:

```sh
cp tools/scripts/env.example.txt .env.local   # серверные переменные, не коммитится
deno task check                               # также deno task lint, deno task test
deno run --allow-env functions/api/index.ts   # локальный запуск функции
npm run db:push                               # миграции через Supabase CLI
```

### Нативные приложения

```sh
python3 source/native/build.py resident macos
python3 source/native/build.py staff macos
```

## Проверки

Команды выполняются из `source/`:

| Команда | Что проверяет |
| --- | --- |
| `npm run lint` | ESLint для TypeScript и TSX (кроме functions) |
| `npm run typecheck` | TypeScript по всем workspaces |
| `npm test` | Vitest: `core`, `admin` (jsdom-сценарии), `assistant` |
| `npm run build` | Сборка workspaces (`admin`, `resident`, `worker`, `landing`) |
| `npm run build-storybook` | Статический каталог компонентов |
| `deno task check` / `deno task lint` / `deno task test` | Edge Functions |
| `sh tools/scripts/check-build-secrets.sh admin/dist` | Отсутствие секретов в статике |
| `RUN_INTEGRATION_TESTS=1 npm run test:integration` | Интеграционные тесты `core` против dev-БД; только по явному запросу, нужен `TEST_DATABASE_URL` |

CI ([.github/workflows/ci.yml](.github/workflows/ci.yml)) запускается на PR (кроме правок только в `docs/`, `tasks/`, `.agents/` и `*.md`) и push в `main`: Node-джоба (lint, typecheck, тесты `core` и `assistant`, сборки `admin`, `landing`, `resident` и Storybook, проверка статики на секреты), три параллельных шарда jsdom-тестов `admin` и Deno-джоба (`check`, `lint`, `test`). Интеграционные тесты в CI не выполняются; Playwright не установлен — браузерные сценарии кабинета идут в jsdom. Деплой в `main` условный: выполняется только при настроенных секретах репозитория (см. [AGENTS.md](AGENTS.md), «Команды»).

## Среды и выпуск

- **Режим среды** — одна строка в корневом [`environment.mode`](environment.mode): `cloud` (Supabase Cloud + Cloudflare) или `local` (Supabase CLI в Docker OrbStack + localhost). Порядок действий и команды — в [docs/guides/environments.md](docs/guides/environments.md).
- **Демонстрационный стенд** — облачный Supabase во Франкфурте (`eu-central-1`), [кабинет сотрудника](https://osi-worker.pages.dev/). Вход — через Telegram (OIDC и Telegram Mini App).
- **Рабочая среда** — self-hosted Supabase в Казахстане;
- **Клиенты жителя.** Веб-клиент `source/resident` и Telegram Mini App (целевой адрес `osi-resident.pages.dev`). Лендинг — отдельная статика для Cloudflare Pages-проекта `munar-tau-residents`.
- **Нативные приложения** — отдельные сборки для жителя и сотрудника: macOS, iOS (TestFlight), Android (Google Play).
- **AI-ассистент** — выключен сервером по умолчанию; пилот read-only.

## Безопасность

- Секреты (токены ботов, OIDC Client Secret, service-role key) — только в переменных окружения сервера и секретах Supabase/Cloudflare; `.env*` не коммитится, в браузере и статической сборке только publishable-значения.
- Проверка полномочий — всегда на сервере (PDP), для чтения и записи, при каждом защищённом запросе; отозванная роль блокирует следующий запрос.
- Демонстрационный стенд и preview используют только вымышленные данные; персональные данные не попадают в URL, статические файлы и журналы сборки.

## Документация

| Документ | Содержание |
| --- | --- |
| [docs/README.md](docs/README.md) | Индекс всей документации |
| [docs/guides/process-guide.md](docs/guides/process-guide.md) | Все процессы простыми словами и в схемах |
| [docs/requirements.md](docs/requirements.md) | Требования с ID и приёмкой |
| [docs/guides/access-matrix.md](docs/guides/access-matrix.md) | Модель доступа: роль, область, связь, аудитория |
| [docs/hld/README.md](docs/hld/README.md) | Высокоуровневая архитектура, модель данных, API, потоки |
| [docs/decisions/](docs/decisions/) | Принятые архитектурные решения (ADR) |
| [docs/specs/](docs/specs/) | Спецификации клиентов, ботов, заявок и модулей |
| [docs/guides/agent-policy.md](docs/guides/agent-policy.md) | Проектные исключения платформы |
| [MANUAL.md](MANUAL.md) | Запуск, сборка и проверка приложений |
| [AGENTS.md](AGENTS.md) | Правила, контекст, доменные ограничения, команды, среды |
