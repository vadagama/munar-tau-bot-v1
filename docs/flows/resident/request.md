# Машина состояний: обращение жителя

**Что делает житель:** создаёт обращение, отвечает на уточнения, согласует визит,
подтверждает результат, возвращает на доработку, отменяет или оспаривает отказ.

**Что видит:** номер, состояние, срок, ответственного, причину задержки и итог.

```mermaid
stateDiagram-v2
    state "Черновик" as Draft
    state "Новая" as New
    state "На рассмотрении" as UnderReview
    state "Нужно уточнение" as NeedClarification
    state "В работе" as InProgress
    state "Отложена" as Postponed
    state "Ожидает подтверждения" as AwaitingConfirmation
    state "На доработке" as Rework
    state "Закрыта" as Closed
    state "Отменена" as Cancelled
    state "Отказано" as Refused

    [*] --> Draft: житель начал обращение
    Draft --> New: отправлено, присвоен номер
    New --> UnderReview: администратор принял разбор
    UnderReview --> InProgress: организован план
    UnderReview --> AwaitingConfirmation: готов итоговый ответ
    InProgress --> AwaitingConfirmation: работы приняты, документы проверены
    AwaitingConfirmation --> Closed: житель подтвердил версию
    AwaitingConfirmation --> Rework: житель не принял результат
    Closed --> Rework: возврат в окно 7 дней
    Rework --> InProgress: назначены исправления
    AwaitingConfirmation --> InProgress: отзыв ошибочного отчёта

    New --> NeedClarification: вопрос жителю
    UnderReview --> NeedClarification: вопрос жителю
    InProgress --> NeedClarification: вопрос жителю
    Rework --> NeedClarification: вопрос жителю
    NeedClarification --> UnderReview: ответ получен

    UnderReview --> Postponed: причина и дата следующего действия
    InProgress --> Postponed: причина и дата следующего действия
    NeedClarification --> Postponed: причина и дата следующего действия
    Rework --> Postponed: причина и дата следующего действия
    Postponed --> UnderReview: администратор возобновил

    New --> Cancelled: отмена до начала работ
    UnderReview --> Cancelled: отмена до начала работ
    NeedClarification --> Cancelled: отмена до начала работ
    InProgress --> Cancelled: остановка согласована
    Rework --> Cancelled: остановка согласована
    Postponed --> Cancelled: остановка согласована

    New --> Refused: нет ответственности ОСИ
    UnderReview --> Refused: нет ответственности ОСИ
    NeedClarification --> Refused: нет ответственности ОСИ
    InProgress --> Refused: нет ответственности ОСИ
    Rework --> Refused: нет ответственности ОСИ
    Postponed --> Refused: нет ответственности ОСИ
    Refused --> UnderReview: председатель удовлетворил оспаривание

    note right of Closed
        Подтверждается конкретная версия результата.
        Оценка 1–5 необязательна и не возвращает
        обращение в работу автоматически
    end note

    note right of Cancelled
        Отмена после начала работ — согласование
        остановки и обязательств, а не мгновенная смена
    end note
```

## Кратко

- Пока это черновик, номера и отсчёта сроков нет; удаление черновика не является отменой.
- Повторная отправка не создаёт дубль.
- Молчание жителя не закрывает обращение: приходят напоминание и проверка администратором.
- Подтверждать результат, отменять и управлять совместным доступом вправе только автор.
- Оценка 1–2 уведомляет администратора, но обращение не возвращает.
- Уточнение, отсрочка и смена исполнителя не обнуляют просрочку и возраст.
- Отмена после начала работ не отменяет уже понесённые финансовые обязательства.
- Отказ можно оспорить у председателя, статус «Отказано» сохраняется до решения.
- Закрытое обращение можно вернуть в доработку в течение 7 календарных дней.
- После окна возврата создаётся новое связанное обращение, а не меняется закрытое.

## Связанные документы

- [Модель процессов, раздел 4](../../request-lifecycle.md#4-обращение-разрешённые-переходы) — полная таблица переходов.
- [Требования v1.1, раздел 6](../../requirements-v1.md) — REQ-01–09.
- [SPEC-request-flow](../../specs/SPEC-request-flow.md), [SPEC-registration-lite](../../specs/SPEC-registration-lite.md).
- [requests.md](../requests.md) — процесс целиком, включая переписку и файлы.
