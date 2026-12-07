# Машина состояний: инициатива жителя

**Что делает житель:** описывает предложение и аудиторию, собирает поддержку,
следит за оценкой и решением, оспаривает модерацию.

**Что видит:** опубликована ли инициатива, на каком этапе находится и чем
закончилась.

```mermaid
stateDiagram-v2
    state "Отправлена" as Submitted
    state "Отклонена" as Rejected
    state "Опубликована" as Published
    state "Сбор поддержки" as Collecting
    state "На оценке" as Assessing
    state "Запланирована" as Planned
    state "В реализации" as Implementing
    state "Реализована" as Completed
    state "Отложена" as Deferred

    [*] --> Submitted: житель отправил предложение
    Submitted --> Published: модерация разрешила
    Submitted --> Rejected: отказ с объяснением
    Published --> Collecting: сбор мнений и поддержки
    Collecting --> Assessing: передано на оценку
    Assessing --> Planned: есть основание, ответственный и срок
    Planned --> Implementing: работа начата
    Implementing --> Completed: реализовано

    Collecting --> Deferred: отложено
    Assessing --> Deferred: отложено
    Planned --> Deferred: отложено
    Implementing --> Deferred: отложено
    Deferred --> Assessing: вернулись к оценке

    Collecting --> Rejected: отклонено
    Assessing --> Rejected: отклонено
    Planned --> Rejected: отклонено
    Implementing --> Rejected: отклонено
    Deferred --> Rejected: отклонено

    Completed --> [*]
    Rejected --> [*]

    note right of Collecting
        Поддержка — один раз на человека с возможностью
        отзыва. Она не означает согласие оплатить работу
        и не является решением выполнить её
    end note
```

## Кратко

- Аудитория инициативы ограничена домами подтверждённых связей автора.
- Расширение на весь ЖК разрешает председатель.
- Публикацию утверждает сотрудник в пределах полномочий.
- Отказ в публикации приходит с объяснением.
- Отложенная инициатива возвращается на оценку, а не публикуется повторно сама.
- Если нужно решение собственников, прикладывается соответствующий документ.
- Модерация скрывает нарушающий комментарий с причиной и уведомляет автора.
- Чужой текст модератор не редактирует.
- Временные ограничения действуют с причиной и сроком; оспаривание рассматривает председатель.

## Связанные документы

- [SPEC-initiatives](../../SPEC-initiatives.md) — подача, жизненный цикл, модерация.
- [Требования v1.1, раздел 10](../../requirements-v1.md) — IDEA-01–03, MOD-01–03.
- [polls-and-initiatives.md](../polls-and-initiatives.md) — процесс целиком.
- Доменный код: `source/core/src/domains/initiatives/fsm.ts`.
