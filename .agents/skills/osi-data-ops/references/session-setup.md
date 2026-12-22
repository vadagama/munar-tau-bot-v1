# Настройка сеанса osi-data-ops

Скрипт читает только окружение процесса и не печатает токен.

## Переменные

В `source/.env.local` (файл не коммитится, `.env*` в `.gitignore`):

```sh
OSI_API_TOKEN=<личный JWT из сеанса кабинета>
OSI_API_BASE=https://<project-ref>.supabase.co/functions/v1/api
```

- `OSI_API_TOKEN` — личный JWT сотрудника (Telegram OIDC), не service-role и не
  publishable/anon ключ. Все действия журналируются личным именем (AUD-02).
- `OSI_API_BASE` — базовый URL функции `api` выбранной среды. Сверься с
  `environment.mode` и `docs/guides/environments.md` (ADR-029): в `cloud` для
  демонстрационного стенда Frankfurt — проект `ohpjqsudibkcymjjuedy`
  (`https://ohpjqsudibkcymjjuedy.supabase.co/functions/v1/api`), для self-hosted —
  адрес своего Supabase; в `local` — локальный стенд OrbStack
  (`http://127.0.0.1:54321/functions/v1/api`). Не смешивай контуры.
- Шаблоны: `source/tools/scripts/env.example.txt` (облако) и
  `source/tools/scripts/env.local.example.txt` (локальный стенд), секция
  `osi-data-ops`; значения хранятся только в `source/.env.local`.

## Запуск

Из корня репозитория:

```sh
node --env-file=source/.env.local .agents/skills/osi-data-ops/scripts/osi_api.mjs whoami
```

Если Node не загружает `--env-file`, задай переменные в окружении вручную.

## Сеанс и отзыв

- Токен живёт в пределах сеанса кабинета (AUTH-06: лимиты простоя и длительности).
- Отзыв сеанса в кабинете прекращает действие токена; при `UNAUTHENTICATED` или
  `SESSION_EXPIRED` обнови токен из нового сеанса кабинета.
- Не передавай токен в аргументах команд, в чат, в логи и в коммиты; не сохраняй в
  файлах вне `source/.env.local`.

## Безопасность вывода

Если в выводе API встретились персональные данные, токены или содержимое вложений —
не пересказывай их в отчёте, ограничься полями и ссылками.
