# Анкеты на рассмотрении (чтение)

Цель: показать анкеты, ожидающие решения, без изменений.

Команды:

```sh
node --env-file=source/.env.local .agents/skills/osi-data-ops/scripts/osi_api.mjs whoami
node --env-file=source/.env.local .agents/skills/osi-data-ops/scripts/osi_api.mjs get /v1/registrations
```

Проверки: ответ `{ok:true,data}`; отфильтровать анкеты в ожидающих состояниях по
доступным полям; при `FORBIDDEN` не повторять.

Отчёт: число анкет, этапы, самые старые; без изменения статусов.
