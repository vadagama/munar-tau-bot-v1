# Документация Мунар Тау

Индекс документации системы ОСИ ЖК «Мунар Тау». Основные правила и доменные контексты — в [AGENTS.md](../AGENTS.md), запуск и проверки — в [MANUAL.md](../MANUAL.md).

## Основные документы

- [Требования к системе (v2.0)](requirements.md) — согласованные сценарии с ID (REG, REQ, WRK, PAY, TIM, AUTH, …) и приёмка.
- [HLD: высокоуровневая архитектура](hld/README.md) — границы компонентов, модель данных и доступа, потоки, безопасность, эксплуатация.

## Руководства

- [Локальный тестовый стенд](guides/local-stand.md) — копирование Frankfurt в OrbStack, три localhost-кабинета, закрытые S3-бакеты, Telegram и перенос изменений.
- **Руководство сотрудника** доступно после входа в кабинет ОСИ через последний пункт меню «Руководство».
- [Как работает ОСИ: процессы в схемах](guides/process-guide.md) — обзор процессов простыми словами и в схемах.
- [Матрица прав](guides/access-matrix.md) — модель доступа: роль, область домов, связь с помещением, аудитория данных.
- [Настройка Telegram OIDC](guides/setup-telegram-oidc.md) — BotFather, провайдер `custom:telegram` в Supabase, привязка профиля и проверка входа (ADR-001).
- [Облачный и локальный режим (переключатель среды)](guides/environments.md) — `environment.mode`, Supabase Cloud/Cloudflare и локальный стенд OrbStack/localhost, порядок переключения.
- [Резервные копии и восстановление (OPS-03)](ops/backups/README.md) — реестр копий в Git, правила ведения и шаблон пробного восстановления.
- [Журнал выпусков](ops/releases.md) — изменения на стендах и результаты проверок после публикации.
- [Проектные исключения платформы](guides/agent-policy.md).
- [Доменные инварианты и заметки](guides/domain-invariants.md) — подробные правила по доменам, вынесенные из `AGENTS.md`; читать перед изменением соответствующего домена.

## Архитектурные решения (ADR)

- [ADR-001. Вход сотрудников через Telegram и Supabase Auth](decisions/001-telegram-auth.md)
- [ADR-002. Статическая админка на Cloudflare Pages](decisions/002-admin-cloudflare-pages.md)
- [ADR-003. TypeScript, Edge Functions и разделение сред](decisions/003-edge-functions-and-environments.md)
- [ADR-004. Начальная регистрация, временный импорт и идентичность VS-2](decisions/004-vs2-registration-bootstrap.md)
- [ADR-005. Регион API рядом с облачной БД](decisions/005-api-region-near-database.md)
- [ADR-006. Обращения, закрытые вложения и граница VS-3](decisions/006-vs3-request-files-and-boundaries.md)
- [ADR-007. Отдельный статический лендинг жителей](decisions/007-resident-landing.md)
- [ADR-008. Адресные обновления инцидента и выбранные медиа публикаций](decisions/008-vs7-audience-and-publication-media.md)
- [ADR-009. Два Telegram-бота — жители и сотрудники ОСИ](decisions/009-two-telegram-bots.md)
- [ADR-010. Шаблоны сообщений Telegram-ботов](decisions/010-bot-message-templates.md)
- [ADR-011. Целые сообщения бота и кнопки по сценариям](decisions/011-bot-message-scenarios.md)
- [ADR-012. Действия внутри единственной шторки карточки](decisions/012-card-drawer-actions.md)
- [ADR-013. Исполнителем задания может быть любой сотрудник ОСИ](decisions/013-task-assignee-any-staff.md)
- [ADR-014. Управление сотрудниками перечнем ролей и наследование полномочий](decisions/014-staff-role-management.md)
- [ADR-015. Анкета-минимум и обращения без привязки помещения](decisions/015-registration-lite.md)
- [ADR-016. Единая анкета аккаунта, проверяемые исправления и прекращение доступа](decisions/016-registration-management.md)
- [ADR-017. Контекст ботов и служебная работа с обращениями](decisions/017-staff-bot-request-interaction.md)
- [ADR-018. Документы, участие жителей и отчётность VS-8](decisions/018-vs8-documents-participation-reports.md)
- [ADR-019. История аудитории и порядок блокировок опросов](decisions/019-audience-history-serialization.md)
- [ADR-020. Приглашение = регистрация, привязка жильца — отдельное действие](decisions/020-invite-binding.md)
- [ADR-021. AI-ассистент кабинета на Cloudflare Worker и Durable Objects](decisions/021-ai-assistant-cloudflare-worker.md)
- [ADR-022. Клиенты жителя и сотрудника](decisions/022-local-client-apps.md)
- [ADR-023. Общий UI жителя и сотрудника на shadcn/ui](decisions/023-shadcn-ui.md)
- [ADR-024. Хранение и обработка заявок на доступ](decisions/024-access-applications.md)
- [ADR-025. Cloudflare R2 для файлов демонстрационного стенда](decisions/025-r2-attachments.md)
- [ADR-026. Сеанс жителя в Telegram Mini App](decisions/026-resident-mini-app-session.md)
- [ADR-027. Кабинет сотрудника и сеанс Telegram Mini App](decisions/027-worker-mini-app-session.md)
- [ADR-028. Главная кабинета — серверные очереди и аналитика](decisions/028-home-dashboard.md)
- [ADR-029. Выдача ключа AI-провайдера только Worker](decisions/029-assistant-runtime-auth.md)
- [ADR-030. Локальная копия Frankfurt для разработки](decisions/030-local-development-stand.md)
- [ADR-031. Назначение председателя при свободной роли](decisions/031-chairman-appointment.md)
- [ADR-032. Прикладная роль Root Admin](decisions/032-root-admin-system-role.md)
- [ADR-033. Переключатель облачного и локального режимов](decisions/033-cloud-local-mode-switch.md)
- [ADR-034. Общая библиотека веб-клиентов](decisions/034-shared-client.md)
- [ADR-035. Поддерживаемые клиентские платформы](decisions/035-client-platforms.md)

## Спецификации

### Клиентские приложения

- [SPEC-0001. Первый локальный срез](specs/SPEC-0001-local-clients/requirements.md) — [устройство](specs/SPEC-0001-local-clients/design.md), [план](specs/SPEC-0001-local-clients/plan.md), [приёмка](specs/SPEC-0001-local-clients/tasks.md), [проверки](specs/SPEC-0001-local-clients/verification.md), [ревью](specs/SPEC-0001-local-clients/review.md).
- [SPEC-0002. Функциональное соответствие APK боту жителя (архив)](specs/SPEC-0002-resident-apk-parity/capability-map.md) — [требования: регистрация и профиль в APK](specs/SPEC-0002-resident-apk-parity/requirements.md).
- [SPEC-0003. Кабинет жителя в браузере и Telegram](specs/SPEC-0003-resident-web-telegram/requirements.md) — [карта выпуска](specs/SPEC-0003-resident-web-telegram/capability-map.md), [техническое решение](specs/SPEC-0003-resident-web-telegram/design.md), [план](specs/SPEC-0003-resident-web-telegram/plan.md), [задачи](specs/SPEC-0003-resident-web-telegram/tasks.md), [матрица покрытия и сквозные сценарии](specs/SPEC-0003-resident-web-telegram/verification.md).
- [SPEC-0004. Сообщения бота жителя](specs/SPEC-0004-resident-bot-messages/capability-map.md) — [требования](specs/SPEC-0004-resident-bot-messages/requirements.md), [проверка](specs/SPEC-0004-resident-bot-messages/verification.md).
- [SPEC-0005. Кабинет сотрудника в Telegram](specs/SPEC-0005-worker-web-telegram/capability-map.md) — [требования](specs/SPEC-0005-worker-web-telegram/requirements.md), [проверка](specs/SPEC-0005-worker-web-telegram/verification.md).

### Функции и модули

- [SPEC-0019. Роль Root Admin и системные назначения](specs/SPEC-0019-root-admin/requirements.md) · [порядок подтверждения и применения](specs/SPEC-0019-root-admin/design.md)
- [SPEC. Обращения сотрудников в Telegram-боте](specs/SPEC-0010-staff-bot-requests/requirements.md)
- [SPEC. registration-lite](specs/SPEC-0008-registration-lite/requirements.md)
- [SPEC. request-flow](specs/SPEC-0009-request-flow/requirements.md)
- [SPEC. Заявки на проезд и доступ](specs/SPEC-0018-access-applications/requirements.md)
- [Целые сообщения и сценарии бота](specs/SPEC-0007-bot-message-scenarios/requirements.md)
- [Раздел «Шаблоны»](specs/SPEC-0006-bot-message-templates/requirements.md) · [намерение](intent/bot-message-templates.md)

### VS-8: документы, публикации, опросы, инициативы, отчётность

- [Карта возможностей VS-8](specs/SPEC-0011-vs8/capability-map.md) · [общие соглашения](specs/SPEC-0011-vs8/requirements.md)
- [documents](specs/SPEC-0012-documents/requirements.md)
- [financial-publications](specs/SPEC-0013-financial-publications/requirements.md)
- [polls](specs/SPEC-0014-polls/requirements.md)
- [initiatives](specs/SPEC-0015-initiatives/requirements.md)
- [reports](specs/SPEC-0016-reports/requirements.md)
- [Приглашение и привязка жильца](specs/SPEC-0017-invite-binding/requirements.md)

## Инициативы и идеи

- [INIT-0001. Клиенты жителя и сотрудника](initiatives/INIT-0001-local-clients.md)
- [INIT-0002. Скилл «операции с данными ОСИ» для IDE-агентов](initiatives/INIT-0002-agent-skill.md)
- [INIT-0003. AI-ассистент кабинета на Pi Durable](initiatives/INIT-0003-ai-assistant.md)
- [INIT-0004. Munar Tau User AI Bot — оценка и концепция](initiatives/INIT-0004-munar-tau-user-ai-bot.md)
- [INIT-0005. Инфраструктура продакшена: пилот Cloudflare → SmartCloud IaaS + S3](initiatives/INIT-0005-production-infrastructure-smartcloud.md)
- [INIT-0006. Регистрация с уточнением помещения и новый сценарий обращения](initiatives/INIT-0006-registration-and-request-flow.md)
- [INIT-0007. Набор скиллов «Управление сервисом»](initiatives/INIT-0007-service-management-skills.md)
- [INIT-0008. Чат технической поддержки](initiatives/INIT-0008-technical-support-chat.md)
