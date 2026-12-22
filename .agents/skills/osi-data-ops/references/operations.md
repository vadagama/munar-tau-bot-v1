# Каталог операций osi-data-ops

Пути — примеры фактических маршрутов `source/functions/api/` на 20.12.2026.
Полноту allow-list проверяет `node .agents/skills/osi-data-ops/scripts/osi_api.mjs check`.
Права и область проверяет сервер (PDP); класс риска нужен агенту для предупреждения.

Классы: **R** — чтение; **W1** — деловая запись по обычным правам роли;
**W2** — привилегированная запись (причина + идемпотентность, вне эмуляции,
chairman/administrator/tech_admin по действию); **X** — запрещено всегда.

## Чтение (R)

| Домен | Операции | Примеры путей |
| --- | --- | --- |
| Метаданные | кто я, словари, оформление кабинета | `GET /v1/meta/me`, `/v1/meta/dictionary`, `/v1/meta/cabinet-appearance` |
| Главная и аналитика | очереди, графики, разрезы | `GET /v1/dashboard`, `/v1/dashboard/analytics`, `/v1/dashboard/tasks-analytics`, `/v1/dashboard/tasks-workload`, `/v1/dashboard/quality-analytics`, `/v1/dashboard/incidents-analytics`, `/v1/dashboard/registrations-analytics`, `POST /v1/dashboard/requests` (read-only) |
| Обращения | списки, поиск, карточка, хронология, визиты | `GET /v1/requests`, `POST /v1/requests/search`, `GET /v1/requests/:id`, `/v1/requests/:id/timeline/:section` |
| Задания | списки, отчёты, общие работы, шаблоны и расписания | `GET /v1/tasks/:id/reports`, `/v1/common-works`, `/v1/job-templates`, `/v1/job-templates/:id/versions`, `/v1/job-templates/:id/schedule` |
| Реестр | здания, помещения, лица, привязки, сотрудники, очереди, ошибки доставки, импорт/экспорт | `GET /v1/registry/{staff,buildings,persons,premises,connections,phases,building-options}`, `/v1/registry/notification-failures`, `/v1/registry/imports`, `/v1/registry/export` |
| Заявки на проезд и пропуска | списки, карточки, ограждения, настройки назначения | `GET /v1/access-applications`, `/v1/access-applications/:id`, `/v1/access-applications/barriers`, `/v1/access-applications/assignment` |
| Уведомления | ошибки доставки, настройки предпочтений | `GET /v1/notifications/failures`, `/v1/notifications/preferences` |
| Шаблоны сообщений | активные шаблоны и версии | `GET /v1/templates`, `/v1/templates/:key/versions` |
| AI-ассистент | настройки, свой доступ, расход | `GET /v1/assistant/settings`, `/v1/assistant/settings/me`, `/v1/assistant/usage` |
| Жители и анкеты | каталог анкет, журнал, поиск персон, приглашения | `GET /v1/registrations`, `/v1/registrations/journal`, `/v1/admin/persons-lookup`, `/v1/registrations/invites` |
| Документы, финансы, опросы, инициативы, отчёты, публикации, аварии | чтение по существующим правам | GET-эндпоинты соответствующих групп |
| Аудит | журнал действий с фильтрами | `GET /v1/audit`, `/v1/audit/actors` |
| Эмуляция | список тестовых персон | `GET /v1/emulation/persons` |
| Здоровье ботов | вебхуки, очередь, ошибки `bot_inbound` за 24 ч | `tools/scripts/check-bot-health.ts` (только чтение, вне скрипта API) |

## Запись (W1)

| Домен | Операции | Примеры путей |
| --- | --- | --- |
| Обращения | начать работу, уточнение, отложить, отклонить, итоговый ответ; правка карточки; визиты | `POST /v1/requests/:id/start-work`, `PATCH /v1/requests/:id`, `POST /v1/visits`, `PATCH /v1/visits/:id` |
| Задания | отчёты, проблемы, переходы общих работ, шаблоны и запуск/повтор | `POST /v1/tasks/:id/reports`, `POST /v1/common-works/:id/transitions`, `POST /v1/job-templates/:id/run`, `POST /v1/job-runs/:id/retry` |
| Реестр | очередь строительства, привязка/отвязка, правка помещения, фазы | `POST/PATCH /v1/registry/{buildings,premises,connections,persons}`, `POST /v1/registry/time-rules/:key` |
| Заявки на проезд и пропуска | принятие, переназначение, действия, варианты/ограждения | `POST /v1/access-applications/:id/accept`, `/reassign`, `/actions` |
| Документы, финансы, опросы, инициативы, отчёты, публикации, аварии | создание, закрытие, этапы, модерация — по серверным правам | эндпоинты DOCUMENT/PUBLICATION/POLL/INITIATIVE/REPORT/INCIDENT_ROUTES |

## Запись (W2)

| Домен | Операции | Примеры путей |
| --- | --- | --- |
| Анкеты | approve/reject/clarify/manage, удаление анкеты, восстановление Telegram-привязки | `POST /v1/registrations/:id/{approve,reject,clarify}`, `/v1/registrations/:id/manage` |
| Сотрудники | назначение/снятие ролей только вниз по иерархии (ADR-014), отзыв сеансов | `POST/PATCH /v1/admin/assignments…`, `POST /v1/admin/sessions/:id/revoke` |
| Шаблоны сообщений | правка ru/kk (`settings.templates.edit`, причина обязательна) | `POST /v1/templates/:key` (лучше навык `bot-message-templates`) |
| Финансы FIN | выпуск/архив комплекта — только председатель | DOCUMENT/PUBLICATION_ROUTES |
| Настройки ассистента и кабинета | изменение настроек с аудитом и идемпотентностью | `PUT /v1/assistant/settings`, `PUT /v1/settings/cabinet-appearance` |

## Запрещено (X)

- Прямой SQL/psql/migrations к любым средам, service-role, anon-key в обход API.
- Назначение/снятие `chairman`/`tech_admin` (запрещено и формой — ADR-014).
- Привилегированные действия из эмулированного сеанса.
- Массовые записи без построчного подтверждения; перенос реальных персональных данных в облачный прототип.
- Редактирование или удаление записей без явного подтверждения человека.
- Миграции, деплой, резервные копии, доступы, секреты и инциденты сервиса — вне этого скилла (INIT-0007).
