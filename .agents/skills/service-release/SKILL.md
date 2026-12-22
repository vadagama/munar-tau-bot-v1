---
name: service-release
description: Подготовка и выполнение выпуска сервиса ОСИ — проверка CI, свежесть резервной копии перед обновлением, порядок миграций expand/contract, деплой Edge Functions, статики Cloudflare Pages и AI-ассистента, пост-проверки и план отката. Использовать перед любым обновлением стенда, рабочей среды или клиентов.
---

# Выпуск сервиса (service-release)

## Область применения и подтверждение операций

Навык применим как для локального тестирования, так и для работы с реальными данными на облачном сервере.

- **Чтение** статуса CI, реестра копий и результатов проверок ограничений не имеет и подтверждения не требует.
- **Любые операции редактирования или удаления записей**, миграции, деплой функций, публикация статики, изменение секретов и откат — только после явного подтверждения человека. Сначала покажи план и получи «да».
- Перед выпуском прочитай `environment.mode` и `docs/guides/environments.md` (ADR-029). В режиме `local` деплой не выполняется — только локальные сборки и проверки на `localhost`/OrbStack; в режиме `cloud` — команды деплоя из этого навыка. Не смешивай среды: Frankfurt (демонстрационный стенд), Sydney (тестовые интеграционные тесты), будущая рабочая среда SmartCloud и локальный запуск. Preview не подключается к рабочим данным.

Короткая форма для отчёта — `references/release-checklist.md`.

## Обязательные гейты перед выпуском

1. **CI зелёный** на нужном коммите/PR: `node` (lint, typecheck, тесты `core`/`assistant`, сборки `admin`/`landing`/`resident`, Storybook, secret-scan), `admin-tests` и `deno` (check, lint, test). Интеграционные тесты в CI не выполняются и агентом не запускаются без отдельного явного запроса (AGENTS.md).
2. **Свежая копия**: перед обновлением есть успешная полная копия «база + вложения» не старше 24 ч (OPS-03). Проверь `docs/ops/backups/registry.md`; если записи нет или копия старше RPO — остановись и передай задачу `service-backup`.
3. **Порядок миграций**: expand/contract, обратная совместимость с предыдущим релизом; миграции применяются до функций. Дрейф схемы проверяется `core/src/db/schema-drift.test.ts` в `npm test`.
4. **План отката** подготовлен до изменений: предыдущий артефакт/функции, откат статики Pages, контрактная фаза миграций, восстановление данных из копии при необходимости (HLD §22).

## Команды (из `source/`)

Проверки перед выпуском:

```sh
npm run lint
npm run typecheck
npm test
deno task check
deno task lint
deno task test
```

Сборки и проверка статики на секреты:

```sh
npm run build -w admin
npm run build -w resident
npm run build -w worker
npm run build -w landing
npm run build-storybook
sh tools/scripts/check-build-secrets.sh admin/dist
sh tools/scripts/check-build-secrets.sh landing/dist
```

Для сборки клиентов на демонстрационном стенде задаётся `VITE_SUPABASE_FUNCTION_REGION=eu-central-1`; для self-hosted переменная остаётся пустой (ADR-005).

Миграции:

```sh
npm run db:push
```

Деплой Edge Functions (через обёртку, читающую `source/.env.local`):

```sh
node tools/scripts/supabase-with-env.mjs functions deploy api --use-api --import-map deno.json
node tools/scripts/supabase-with-env.mjs functions deploy bot-webhook --use-api --import-map deno.json
node tools/scripts/supabase-with-env.mjs functions deploy jobs --use-api --import-map deno.json
```

`resident-telegram` и `worker-telegram` разворачиваются тем же способом, если затронуты (см. MANUAL.md); CI сейчас деплоит `api`, `bot-webhook`, `jobs`. Секреты функций — отдельно, значения не печатать.

Статика Cloudflare Pages (имена проектов проверь в README и секретах среды):

```sh
node tools/scripts/wrangler-with-env.mjs pages deploy admin/dist --project-name "$CF_PAGES_PROJECT"
node tools/scripts/wrangler-with-env.mjs pages deploy resident/dist --project-name osi-resident
node tools/scripts/wrangler-with-env.mjs pages deploy worker/dist --project-name osi-worker
node tools/scripts/wrangler-with-env.mjs pages deploy landing/dist --project-name munar-tau-residents
```

AI-ассистент (вне CI, из `source/assistant/`):

```sh
node ../tools/scripts/wrangler-with-env.mjs deploy
```

## Пост-проверки

- `GET <API_BASE>/v1/meta/health` — 200 и `status: ok`.
- Из `source/`: `deno run --env-file=.env.local --allow-env --allow-net tools/scripts/check-bot-health.ts` — код 0, без свежих ошибок.
- HTTP-проверка затронутых Pages-адресов (лендинг, админка, приложения) — 200.
- Проверка ключевого сценария изменения на затронутой среде; для миграций — контрольный запрос/чтение по правилам.
- Зафиксируй результат, время, коммит и ограничения; при провале — остановись и выполни план отката по согласованию с человеком.

## Стоп-правила

- Красный CI, нет свежей копии или неясен откат — не начинать выпуск.
- Не печатать секреты и персональные данные; не помещать их в аргументы, логи и отчёты.
- Не выполнять миграции/деплой без явного подтверждения человека на каждый изменяющий шаг.
- Не смешивать среды и не подключать preview к рабочим данным.
- Не запускать интеграционные тесты без отдельного явного запроса пользователя.
