---
name: bot-message-templates
description: Чтение и правка каталога шаблонов сообщений обоих Telegram-ботов ОСИ — страница /templates кабинета (https://osi-admin.pages.dev/templates) над каталогом source/core/src/templates/catalog. Быстрый список шаблонов, структура и содержимое конкретного шаблона, правка текстов ru/kk одного или нескольких шаблонов по промпту, добавление и удаление управляющих кнопок, обновление golden-фикстур, проверки и релизный аудит кнопок. Use when the task touches bot message templates, кнопки сообщений и reply-меню ботов, каталог templates или страницу /templates кабинета.
---

# Шаблоны сообщений ботов (кабинет /templates)

## Область применения и подтверждение операций

Навык применим как для локального тестирования (локальная среда, тестовые данные), так и для работы с реальными данными на облачном сервере.

- Операции чтения (просмотр каталога, шаблонов, версий, примеров, списков и диагностических выводов) выполняются без дополнительных ограничений и подтверждения не требуют.
- Любые операции редактирования или удаления записей — правка текстов и кнопок в каталоге, сохранение, откат или сброс версии через кабинет, удаление или переименование кнопок — выполняются только после явного подтверждения пользователя: агент сначала показывает, что меняет, и не применяет изменение без «да».
- Прямая правка БД в обход кабинета и серверных проверок по-прежнему запрещена.

## Карта слоёв

Страница https://osi-admin.pages.dev/templates — редактор кабинета над двумя слоями:

1. **Дефолты в коде** — `source/core/src/templates/catalog/` (ADR-010/011). Единственный слой, который правит агент. Ключи стабильны, каталог объединяет оба бота (ADR-009) и содержит целые сообщения и legacy-фрагменты.
2. **Переопределения в БД** — `message_template` / `message_template_version` (append-only, триггер запрещает UPDATE/DELETE версий). Правятся только из кабинета: privileged-действие `settings.templates.edit` (chairman/administrator/tech_admin), оба языка, причина, аудит, Idempotency-Key, проверка `base_version` → `409 CONCURRENT_MODIFICATION`. Откат (`rollback_to`) и сброс (`use_default`) создают новые версии; сброс кнопок хранит SQL NULL, не JSON null. Агент БД напрямую не правит.

Активный текст = последняя версия БД, иначе дефолт каталога. Подписи кнопок резолвит `messageButton(store, lang, key, id, vars)` в `source/core/src/templates/message.ts`: из `buttons_ru/buttons_kk` версии, иначе из каталога; обрезка до 64 символов (лимит Telegram). Неизвестные key/id бросают ошибку (`Unknown message button`).

Код страницы кабинета — `source/admin/src/pages/templates.tsx` (правки UI — навык `frontend-ui-engineering`, не этот). Редактор показывает только не-`deprecated` шаблоны (`listTemplates`), у каждого должен быть `scenario` (проверяет `message.test.ts`).

## Карта каталога

| Файл (`source/core/src/templates/catalog/`) | Содержимое |
| --- | --- |
| `types.ts` | `TemplateDef`, `SectionId` (`registration`, `requests`, `tasks`, `incidents`, `help`, `errors`, `notices`, `common`), `MessageButton { id, ru, kk, variables? }`, `MessageExample { id, title, ru, kk, buttons?, blocks? }`; `blocks` — доверенные серверные блоки (`safeBlock`) |
| `index.ts` | Сборка `TEMPLATE_CATALOG`: целые сообщения перекрывают legacy по ключу; оставшиеся legacy получают `deprecated: true` (кроме раздела `notices`, если ключ не поглощён). `list.ts` показывает весь каталог с пометкой `deprecated` |
| Целые сообщения (`messages`) | `messages-requests.ts`, `messages-registration-tasks.ts`, `messages-other.ts`, `access-applications.ts`, `reports.ts`, `document-dialogs.ts`, `financial-dialogs.ts`, `staff-requests.ts`, `bot-ui.ts` (общие подписи и диалоговые тексты), части диалогов из `polls.ts` и `initiatives.ts` |
| Legacy-фрагменты (`legacyCatalog`) | `common.ts`, `notices.ts`, `notifications.ts`, `requests.ts`, `inbound.ts`, `help.ts`, `request-text.ts`, `request-files.ts`, `incidents.ts`, `tasks.ts`, `registration.ts`, `errors.ts`, `staff.ts`, `documents.ts`, `financial.ts`, `financial-publications.ts`, legacy-части `polls.ts` и `initiatives.ts`; плюс `common.error_help` в `index.ts` |
| `fixtures/*.json` | Golden-литералы: `common`, `help`, `help-full`, `inbound`, `incidents`, `notices`, `notifications`, `registration`, `request-files`, `request-text`, `requests`, `tasks`. `catalog.test.ts` сверяет `getTemplate(key)[lang]` и `t(undefined, lang, key)` с JSON; ключи `message.*` не закреплены |

Структура `TemplateDef`:

```
key, section (registration|requests|tasks|incidents|help|errors|notices|common),
title, description,
variables: { name, description, example }[],
ru, kk,                        // дефолтные тексты, Telegram HTML
deprecated?, scenario?, command?, legacyKeys?,
buttons?: MessageButton[],     // { id, ru, kk, variables? }
examples?: MessageExample[]    // { id, title, ru, kk, buttons?, blocks? }
```

## Быстрый список шаблонов

Из корня репозитория:

```sh
deno run .agents/skills/bot-message-templates/list.ts --key <подстрока>
```

Печатает `key`, section, scenario/command, `deprecated`, подписи кнопок (`id="ru"`) и title. Без `--key` — весь каталог; `--section <id>` — только один раздел; `--json` — машинный вывод. Если Deno недоступен — `grep -rn "key:" source/core/src/templates/catalog/`.

## Структура и содержимое шаблона

```sh
deno run .agents/skills/bot-message-templates/list.ts --full <точный-key>
```

Печатает все поля: описание, переменные с примерами, полные тексты ru и kk, кнопки, кнопки примеров. Альтернатива: `grep -rn "<key>" source/core/src/templates/catalog/`, затем чтение определения.

## Правка текстов (одного или нескольких шаблонов)

1. Найдите шаблон(ы) списком выше, определите файл. Для пакета правок обработайте каждый ключ одним циклом и в конце дайте сводку «key: старый текст → новый» по обоим языкам.
2. Правьте дефолт в каталоге. Правила (нарушение отклоняется при сохранении и ломает тесты):
   - Оба языка обязательны: ru и kk правятся вместе.
   - Переменные `{name}` — только описанные в `variables`; новая переменная получает запись `name/description/example`; неизвестные переменные отклоняются (`validateTemplate`).
   - Примеры `examples[].ru/kk` и `examples[].buttons` ссылаются только на объявленные переменные и кнопки (`message.test.ts`); `blocks` — только имена серверных `safeBlock`, не пользовательский ввод.
   - Telegram HTML: только `b, i, u, s, code, pre, a, tg-spoiler, blockquote`; атрибуты запрещены, кроме постоянного `href` с `http(s)://` или `tg://`; подстановка в атрибуты не поддерживается. Значения переменных — текст через `esc()`; `safeBlock` — только серверные списки.
   - Не более 4000 символов на язык.
   - Команды `/...` в основном тексте не добавляйте (кроме `help.registration_help`, `help.worker_help` и раздела `notices`): релизный аудит `auditButtonTemplates` (`source/core/src/templates/button-audit.ts`) считает это замечанием; управление — кнопками.
   - Условные части — отдельные варианты шаблонов, не условия в тексте; повторяющиеся строки и история — серверные блоки.
   - Ключи, `legacyKeys`, сценарии, команды и адресаты не меняются; исторические подписи reply-меню сохраняют маршрутизацию.
3. Golden-фикстуры: если ключ закреплён (`grep -rl '"<key>"' source/core/src/templates/fixtures/`), обновите его `ru`/`kk` в JSON идентично новому дефолту. Ключи `message.*` в фикстурах не закреплены.
4. Проверки (из `source/`): точечно `npm test -w core -- templates`, затем `npm test`, `npm run lint`, `npm run typecheck`. Интеграционные тесты не запускать (см. AGENTS.md). Перед выпуском обязателен read-only аудит кнопок:
   ```sh
   deno run --env-file=.env.local --allow-env --allow-net tools/scripts/audit-bot-button-templates.ts
   ```
   Проверяет активные переопределения в БД (команды в основном тексте, коллизии подписей меню); нужен `DATABASE_URL`. Если окружения нет, зафиксируйте ограничение — не считайте проверку пройденной.
5. Ветка и PR — по навыку `git-workflow-and-versioning`.

## Кнопки: добавить / удалить / переименовать

- Подписи кнопок входят в версию вместе с текстом (ADR-011): в каталоге — `MessageButton { id, ru, kk, variables? }` в `buttons` шаблона; в БД — `buttons_ru/buttons_kk` (JSON-объект `id → подпись`); сброс хранит SQL NULL.
- **id и действие кнопки задаёт код.** Добавление кнопки меняет не только каталог, но и обработчик в `source/core/src/bot/`: call-site вида `btn(messageButton(store, lang, key, id, vars), callbackData)`. `messageButton` бросает `Unknown message button: key/id`, если id отсутствует в каталоге, — удалять или переименовывать id можно только вместе со всеми call-sites и их тестами. Быстрый поиск мест: `grep -rn "messageButton(" source/core/src/`.
- Подпись ≤ 64 символа, без `<` и `>`; переменные в подписи — только объявленные в `button.variables`; подставляются из `vars` call-site'а. Коллизии подписей разных действий отклоняются под транзакционной блокировкой (сервис сохранения) — не заводите две кнопки с одинаковой подписью на одном ключе и не дублируйте подписи меню между языками/карточками/прежними подписями (`validateMenuLabels`).
- Типовые места кнопок: `messages-registration-tasks.ts` (`consentButtons`, `taskButtons`, `overrides`, `completeDefs`, `stateButton`); доменные файлы целых сообщений (`bot-ui.ts`, `access-applications.ts`, `document-dialogs.ts`, `financial-dialogs.ts`, `polls.ts`, `initiatives.ts`, `reports.ts`); обработчики в `source/core/src/bot/*` (`registration.ts`, `requests.ts`, `tasks.ts`, `request-text.ts`, `incidents.ts`, `help.ts`, `access-applications.ts`, `documents.ts`, `financial-publications.ts`, `polls.ts`, `initiatives.ts`, `reports.ts`) и уведомления в `source/core/src/domains/notifications/service.ts`.
- Reply-меню: `source/core/src/bot/help.ts` (`MENU_LABELS`, `menuCommand`, `validateMenuLabels`); прежние подписи хранятся в `historicalButtons` (`source/core/src/templates/store.ts`) и продолжают маршрутизироваться после переименования или сброса.
- Примеры в каталоге (`examples[].buttons`) обновляются вместе с кнопками: тесты сверяют превью с фактическим выводом бота (`registration-task-messages.test.ts`, `message.test.ts`).
- При деплое миграция кнопок (`source/db/migrations/*_message_buttons.sql`) предшествует функциям.

## Не делать

- Не править БД-переопределения и версии напрямую — только кабинет, append-only.
- Не менять идентификаторы и действия кнопок, FSM, полномочия, адресатов и условия отправки — это код, а не каталог (ADR-010).
- Не добавлять реплики и уведомления строками в сценариях — только через каталог.
- Не добавлять команды в основной текст шаблонов и не обходить релизный аудит кнопок.
- Описания команд, словари состояний и авторский контент в каталоге не редактируются.
- Не заводить новые ключи без необходимости: сначала проверьте, что подходящего шаблона нет в списке.
