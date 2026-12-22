# Недоставленные уведомления (чтение)

Цель: показать ошибки доставки уведомлений без изменений.

Команды:

```sh
node --env-file=source/.env.local .agents/skills/osi-data-ops/scripts/osi_api.mjs whoami
node --env-file=source/.env.local .agents/skills/osi-data-ops/scripts/osi_api.mjs get /v1/notifications/failures
```

Проверки: ответ `{ok:true,data}`, перечислить записи (получатель/событие/причина — без
лишних персональных данных), при `FORBIDDEN` не повторять.

Отчёт: сколько ошибок, какие события/адресаты затронуты, предложить следующий шаг
(например, повторить доставку через предусмотренное действие — только с подтверждением).
