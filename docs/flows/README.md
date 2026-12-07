# Флоу процессов ОСИ «Мунар Тау»

Краткие описания и схемы процессов продукта. Каждый файл отвечает на три
вопроса: кто участвует, как процесс идёт и где лежит источник истины.

Схема здесь — навигация, а не замена спецификации. Точные состояния и
разрешённые переходы — в [модели процессов](../request-lifecycle.md), полные
требования — в [требованиях v1.1](../requirements-v1.md), права — в
[матрице прав](../access-matrix.md).

## Как читать

1. Выберите процесс по таблице ниже.
2. Посмотрите схему и краткие шаги.
3. Откройте связанные спецификации и требования по ссылкам в конце файла.
4. При расхождении источника и схемы приоритет у спецификации и модели процессов.

## Интерактивная карта состояний

[interactive/index.html](interactive/index.html) — интерактивная карта состояний
по четырём ключевым ролям: житель, исполнитель, администратор, председатель.
Работает без сервера и зависимостей: выбор роли приглушает чужие переходы,
нажатие на состояние показывает действия роли и ожидаемых участников,
под картой — полная таблица переходов. Описание, покрытие и порядок обновления —
[interactive/README.md](interactive/README.md).

## Реестр процессов

Единая точка входа: каждый процесс, его результат, участники, флоу и основной
источник. Идентификаторы `PROC-NN` служебные — для навигации, они не заменяют
ID требований (`REG`, `REQ`, `WRK`, …).

| ID | Процесс | Результат | Участники | Флоу | Основной источник |
| --- | --- | --- | --- | --- | --- |
| PROC-01 | Регистрация жителя | Подтверждённая основная анкета | житель, сотрудник | [registration.md](registration.md) | REG-01/02, SPEC-registration-lite |
| PROC-02 | Связь с помещением | Подтверждённая связь или приглашение | житель, собственник, сотрудник | [registration.md](registration.md) | REG-03–08/11–14, SPEC-invite-binding |
| PROC-03 | Исправление и удаление анкеты | Обновлённые данные или прекращённый доступ | житель, сотрудник | [registration.md](registration.md) | REG-02a, PRV-02a, ADR-016 |
| PROC-04 | Обращение: основной путь | Подтверждённый результат под номером | автор, администратор, исполнители | [requests.md](requests.md) | REQ-01–09, SPEC-request-flow |
| PROC-05 | Обращение: исключения | Уточнение, отсрочка, отказ, отмена, доработка | автор, администратор | [requests.md](requests.md) | REQ-07, модель процессов §4 |
| PROC-06 | Переписка, участие, файлы | Сообщения и вложения по обращению | автор, участники, сотрудники | [requests.md](requests.md) | SHR/MSG/FIL, ADR-006/017 |
| PROC-07 | Задание исполнителю | Проверенный результат объёма | администратор, исполнитель | [tasks-and-visits.md](tasks-and-visits.md) | WRK-02/11/16–18, ADR-013 |
| PROC-08 | Визит | Подтверждённый доступ на объект | исполнитель, автор | [tasks-and-visits.md](tasks-and-visits.md) | WRK-03–05, TIM-06 |
| PROC-09 | Общая работа | Общий объём и личные результаты | администратор, авторы | [common-work-and-incidents.md](common-work-and-incidents.md) | WRK-10–12 |
| PROC-10 | Авария | Проверенное восстановление охвата | дежурный, исполнители | [common-work-and-incidents.md](common-work-and-incidents.md) | EMG-01–07, TIM-05 |
| PROC-11 | Платная услуга и Kaspi | Согласованный заказ и сверенный платёж | плательщик, администратор, финансы | [paid-services.md](paid-services.md) | PAY-01–14 |
| PROC-12 | Регулярные и внутренние работы | Выполненное плановое обслуживание | администратор, исполнитель | [regular-works.md](regular-works.md) | JOB-01–06 |
| PROC-13 | Документ | Проверенная версия документа | подготовитель, проверяющий | [documents-and-publications.md](documents-and-publications.md) | DOC-01–03, SPEC-documents |
| PROC-14 | Финансовый отчёт | Опубликованный разрешённый комплект | председатель, администратор | [documents-and-publications.md](documents-and-publications.md) | FIN-01–04, SPEC-financial-publications |
| PROC-15 | Публикации и плановые отключения | Опубликованное сообщение или план | администратор, жители | [documents-and-publications.md](documents-and-publications.md) | PUB-01–03, ADR-008 |
| PROC-16 | Информационный опрос | Сводные результаты без имён | администратор, жители | [polls-and-initiatives.md](polls-and-initiatives.md) | POL-01–04, SPEC-polls |
| PROC-17 | Инициатива жителя | Решение по предложению | житель, администратор, председатель | [polls-and-initiatives.md](polls-and-initiatives.md) | IDEA-01–03, SPEC-initiatives |
| PROC-18 | Модерация | Скрытие или ограничение с причиной | модератор, житель | [polls-and-initiatives.md](polls-and-initiatives.md) | MOD-01–03 |
| PROC-19 | Отчётность | Показатели и выгрузка по правам | роли по доступу | [reports-and-timing.md](reports-and-timing.md) | REP-01–06, SPEC-reports |
| PROC-20 | Сроки и эскалация | Напоминание или передача ответственности | система, сотрудники | [reports-and-timing.md](reports-and-timing.md) | TIM-01–07 |
| PROC-21 | Уведомления | Доставленное событие или задача на контакт | система, получатели | [notifications.md](notifications.md) | NTF-01–03, ADR-009/010/011 |
| PROC-22 | Сотрудники и роли | Набор ролей и переданные обязанности | управляющий, техадмин | [staff-and-registry.md](staff-and-registry.md) | ROL-01–06, ADR-014 |
| PROC-23 | Реестр и импорт | Загруженные здания, помещения, лица, связи | администратор, председатель | [staff-and-registry.md](staff-and-registry.md) | IMP-01–13 |
| PROC-24 | Эмуляция и шаблоны | Проверенные роли и новые версии текстов | техадмин, редактор | [emulation-and-templates.md](emulation-and-templates.md) | ADR-010/011/017 |
| PROC-25 | Сбои, поддержка, ПДн, журнал | Восстановленный доступ и след действий | техадмин, председатель | [failures-and-audit.md](failures-and-audit.md) | OPS-01–03, PRV, AUD |
| PROC-26 | Вход, сессии и проверка полномочий | Подтверждённый доступ к действию | пользователь, PDP | [access-and-sessions.md](access-and-sessions.md) | AUTH-01–07, ACC |
| PROC-27 | Локальные клиенты и вход PKCE | Работающий клиент и вход через облако | житель, сотрудник | [local-clients.md](local-clients.md) | SPEC-0001, SPEC-0002, ADR-022/023 |

### Диаграммы состояний жителя

Отдельный набор машин состояний (`stateDiagram-v2`) только по процессам жителя —
[resident/README.md](resident/README.md): анкета, связь с помещением, обращение,
визит, оплата, опрос, инициатива.

## Флоу по процессам

| Файл | Процесс | Участники | Ключевые ID |
| --- | --- | --- | --- |
| [registration.md](registration.md) | Регистрация, помещения, связи, исправление и удаление | житель, сотрудник | REG-01–14, PRV-01/02 |
| [requests.md](requests.md) | Обращение: путь, исключения, переписка и файлы | автор, администратор, участники | REQ-01–09, SHR-01–04, MSG-01–03, FIL-01–03 |
| [tasks-and-visits.md](tasks-and-visits.md) | Задание исполнителю и визит | администратор, исполнитель, житель | WRK-02–05/11/16–18, TIM-06 |
| [common-work-and-incidents.md](common-work-and-incidents.md) | Общая работа и авария | администратор, дежурный, исполнители | WRK-10–12, EMG-01–07 |
| [paid-services.md](paid-services.md) | Платная услуга и ручная сверка Kaspi | автор, плательщик, администратор, финансы | PAY-01–14 |
| [regular-works.md](regular-works.md) | Регулярные и внутренние работы | администратор, исполнитель | JOB-01–06 |
| [documents-and-publications.md](documents-and-publications.md) | Документы, финансовые отчёты, публикации, отключения | подготовитель, проверяющий, председатель | DOC-01–03, FIN-01–04, PUB-01–03 |
| [polls-and-initiatives.md](polls-and-initiatives.md) | Опросы, инициативы и модерация | житель, администратор, председатель | POL-01–04, IDEA-01–03, MOD-01–03 |
| [reports-and-timing.md](reports-and-timing.md) | Отчётность и сроки с эскалацией | все роли | REP-01–06, TIM-01–07 |
| [notifications.md](notifications.md) | Уведомления и два Telegram-бота | система, житель, сотрудник | NTF-01–03 |
| [staff-and-registry.md](staff-and-registry.md) | Сотрудники, роли и реестр | председатель, администратор, техадмин | ROL-01–06, IMP-01–13, REG-09/11–13 |
| [emulation-and-templates.md](emulation-and-templates.md) | Эмуляция персон и шаблоны сообщений | техадмин, редактор шаблонов | ADR-010/011/017 |
| [failures-and-audit.md](failures-and-audit.md) | Сбои, поддержка, персональные данные, журнал | техадмин, председатель, поддержка | OPS-01–03, AUTH-07, PRV-01–04, AUD-01/02 |
| [access-and-sessions.md](access-and-sessions.md) | Вход, сессии и проверка полномочий | житель, сотрудник, PDP | AUTH-01–07, ACC-01–04 |
| [local-clients.md](local-clients.md) | Локальные клиенты, Storybook и вход PKCE | житель, сотрудник, разработчик | SPEC-0001, SPEC-0002, ADR-022/023 |

## Карта «спецификация → флоу»

| Спецификация | Флоу |
| --- | --- |
| [SPEC-registration-lite.md](../specs/SPEC-registration-lite.md) | [registration.md](registration.md), [requests.md](requests.md) |
| [SPEC-request-flow.md](../specs/SPEC-request-flow.md) | [requests.md](requests.md) |
| [SPEC-staff-bot-requests.md](../specs/SPEC-staff-bot-requests.md) | [requests.md](requests.md), [notifications.md](notifications.md) |
| [bot-message-scenarios.md](../specs/bot-message-scenarios.md) | [notifications.md](notifications.md), [emulation-and-templates.md](emulation-and-templates.md) |
| [bot-message-templates.md](../specs/bot-message-templates.md) | [notifications.md](notifications.md), [emulation-and-templates.md](emulation-and-templates.md) |
| [SPEC-0001-local-clients](../specs/SPEC-0001-local-clients/requirements.md) | [local-clients.md](local-clients.md) |
| [SPEC-0002-resident-apk-parity](../specs/SPEC-0002-resident-apk-parity/capability-map.md) | [local-clients.md](local-clients.md) |
| [SPEC-documents.md](../SPEC-documents.md) | [documents-and-publications.md](documents-and-publications.md) |
| [SPEC-financial-publications.md](../SPEC-financial-publications.md) | [documents-and-publications.md](documents-and-publications.md), [paid-services.md](paid-services.md) |
| [SPEC-initiatives.md](../SPEC-initiatives.md) | [polls-and-initiatives.md](polls-and-initiatives.md) |
| [SPEC-invite-binding.md](../SPEC-invite-binding.md) | [registration.md](registration.md) |
| [SPEC-polls.md](../SPEC-polls.md) | [polls-and-initiatives.md](polls-and-initiatives.md) |
| [SPEC-reports.md](../SPEC-reports.md) | [reports-and-timing.md](reports-and-timing.md) |
| [SPEC-vs8-conventions.md](../SPEC-vs8-conventions.md) | [documents-and-publications.md](documents-and-publications.md), [polls-and-initiatives.md](polls-and-initiatives.md), [reports-and-timing.md](reports-and-timing.md) |
| [VS8-CAPABILITY-MAP.md](../VS8-CAPABILITY-MAP.md) | [documents-and-publications.md](documents-and-publications.md), [polls-and-initiatives.md](polls-and-initiatives.md), [reports-and-timing.md](reports-and-timing.md) |

## Общие источники

- [Требования v1.1](../requirements-v1.md) — согласованные сценарии с ID.
- [Модель процессов](../request-lifecycle.md) — состояния и разрешённые переходы.
- [Матрица прав](../access-matrix.md) — роль, область, связь с помещением, аудитория.
- [Путеводитель по процессам](../process-guide.md) — расширенное описание схемами.
- [HLD](../hld.md) — архитектура, данные, API.
- [ADR](../decisions/) — принятые решения.
- [Индекс документации](../README.md) — полная карта документации.
