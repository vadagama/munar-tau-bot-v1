---
name: switch-environment
description: Переключение проекта ОСИ между облачным режимом (Supabase Cloud + Cloudflare) и локальным стендом для тестирования (Supabase CLI в Docker OrbStack + localhost) по одной строке файла environment.mode. Использовать, когда пользователь просит переключить облако/локальную среду, включить локальный стенд, вернуться на облако или проверить, какой контур выбран.
---

# Переключение среды (switch-environment)

## Область применения и подтверждение операций

Единственный источник режима — первая строка корневого файла `environment.mode`:
`cloud` или `local`. Порядок действий и адреса — в
[`docs/guides/environments.md`](../../../docs/guides/environments.md).

- **Чтение и проверка** (`show`, `check`, чтение `.env.local` только по именам
  ключей) подтверждения не требуют.
- **Переключение режима и правка `.env.local`** — после явной просьбы
  пользователя переключить среду. Сначала покажи текущий режим и план, затем
  меняй.
- **Запуск OrbStack/локального Supabase** — часть локального переключения;
  остановка и удаление томов (`supabase stop --no-backup`, `db reset` при
  существующих данных) требуют отдельного подтверждения.
- **Деплой** в облако — отдельная задача и отдельное подтверждение
  (`service-release`). В режиме `local` ничего не деплоится.
- Не смешивать контуры и не печатать секреты: значения ключей, токенов,
  паролей и `TEST_DATABASE_URL` с учётными данными в чат и логи не выводить.

## Порядок действий

### 1. Определи текущий и целевой режим

Из `source/`:

```sh
npm run env:show
npm run env:check
```

Если цель не названа явно («переключи на local», «верни облако»), уточни у
пользователя. Не угадывай.

### 2. Переключи одну строку

Предпочтительно скриптом (он же проверит значение):

```sh
npm run env:switch -- local
# или
npm run env:switch -- cloud
```

Допустимо вручную изменить единственную строку `environment.mode` на `cloud`
или `local`. Больше в файле ничего не писать.

### 3. Режим local — подготовь локальный стенд

1. Проверь OrbStack/Docker: `docker info`. Если недоступен — попроси/запусти
   OrbStack (`orb start`), не меняя данные.
2. Из `source/supabase` подними локальный Supabase (контейнеры в OrbStack):
   ```sh
   npx --yes supabase@^2 start
   npx --yes supabase@^2 status -o env
   ```
   `status -o env` печатает локальные URL и ключи. Не выводи их целиком в чат.
3. При необходимости примени миграции и сид: `npx --yes supabase@^2 db reset`
   (очищает **только локальную** БД; при существующих локальных данных сначала
   спроси). Сид по умолчанию — `identity_dev.sql` через symlink `seed.sql`.
4. Сохрани облачные публичные параметры перед заменой: скопируй
   `source/admin/.env.local` в `source/admin/.env.cloud.local` (файл в
   `.gitignore`), если резервной копии ещё нет.
5. Приведи `source/admin/.env.local` к локальному контуру:
   ```dotenv
   VITE_SUPABASE_URL=http://127.0.0.1:54321
   VITE_SUPABASE_PUBLISHABLE_KEY=<локальный ключ из supabase status -o env>
   VITE_SUPABASE_FUNCTION_REGION=
   ```
   `ADMIN_UPSTREAM_URL` в local не нужен — убери, если он есть.
   Клиенты `resident` и `worker` читают этот же `envDir` (`../admin`).
6. Серверные переменные локального стенда — по шаблону
   `source/tools/scripts/env.local.example.txt`: `SUPABASE_URL`, `SUPABASE_DB_URL`,
   `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_JWKS`, `FILE_STORAGE_BACKEND=supabase`,
   `TEST_DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:54322/postgres`.
   Облачные секреты (`SUPABASE_ACCESS_TOKEN`, `CLOUDFLARE_API_TOKEN`, токены
   ботов) не подставляй в локальные функции; реальные webhook'и не
   регистрируй — тестовые уведомления идут в `simulator`.
7. Локальные функции: `supabase functions serve` из `source/supabase` (см.
   ограничения и историю проверки в `docs/guides/environments.md` и
   `docs/specs/SPEC-0001-local-clients/verification.md`); при прямом запуске
   через Deno — `deno run --env-file=... functions/<имя>/index.ts`.
8. AI-ассистент локально: `npx wrangler dev` из `source/assistant`
   (`127.0.0.1:8787`), в кабинете `VITE_ASSISTANT_WS_URL=ws://127.0.0.1:8787`.
   Ассистент сервером выключен по умолчанию, платных запросов не делать.
9. Нативные сборки (`source/native/build.py`) требуют HTTPS-origin и остаются
   облачными; в local их не собирать.

### 4. Режим cloud — верни облачный контур

1. Верни в `source/admin/.env.local` облачные `VITE_SUPABASE_URL`,
   `VITE_SUPABASE_PUBLISHABLE_KEY` и `VITE_SUPABASE_FUNCTION_REGION=eu-central-1`
   для стенда Frankfurt (ADR-005); для self-hosted регион пустой.
   Если есть `source/admin/.env.cloud.local`, значения можно взять оттуда, но
   не перезаписывай секреты без необходимости.
2. Верни облачные значения в `source/.env.local`: проект/токен/пароль Supabase,
   `TEST_DATABASE_URL` — только Sydney (`fuwsmewtmxmzttwkbdex`), session pooler
   5432. Никогда не подставляй Frankfurt, пилот или рабочую среду.
3. Локальный Supabase можно остановить: `npx --yes supabase@^2 stop` (тома не
   удалять без подтверждения).
4. Деплой функций, статики и миграций — только по явному запросу и после
   подтверждения пользователя, по навыку `service-release`. Секреты не
   печатать.

### 5. Проверь и отчитайся

```sh
npm run env:check
```

В отчёте укажи: было/стало, что изменено в `environment.mode` и `.env.local`
(без значений секретов), какие сервисы запущены/остановлены, результат
проверки, ограничения. При проблемах — не выдавай их за успех.

## Стоп-правила

- Не менять другие контуры и не смешивать облачные и локальные адреса/ключи.
- Не печатать и не коммитить секреты; `.env*` не коммитится.
- Не запускать очищающие интеграционные тесты без отдельного явного запроса
  пользователя (AGENTS.md, «Команды»); в local допустима только локальная БД.
- Не деплоить и не регистрировать реальные webhook'и в режиме `local`.
- Не удалять тома OrbStack и не делать `db reset` поверх существующих локальных
  данных без подтверждения.
- Не считать режим переключённым, пока `environment.mode` и `.env.local` не
  согласованы и `npm run env:check` не выполнен.
