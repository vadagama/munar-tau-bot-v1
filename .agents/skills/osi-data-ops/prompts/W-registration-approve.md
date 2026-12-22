# Подтвердить анкету (запись W2)

Цель: подтвердить анкету регистрации после проверки человеком.

1. Прочитай анкету и журнал (только чтение):

```sh
node --env-file=source/.env.local .agents/skills/osi-data-ops/scripts/osi_api.mjs get /v1/registrations/<id>
```

2. Подготовь `body.json` с причиной и актуальной версией по контракту API.
3. Покажи план без применения:

```sh
node --env-file=source/.env.local .agents/skills/osi-data-ops/scripts/osi_api.mjs write POST /v1/registrations/<id>/approve --file body.json --reason "<основание>"
```

4. Только после явного «да»:

```sh
node --env-file=source/.env.local .agents/skills/osi-data-ops/scripts/osi_api.mjs write POST /v1/registrations/<id>/approve --file body.json --reason "<основание>" --apply
```

Проверки: причина обязательна, ключ идемпотентности показан, `409` → перечитать,
`FORBIDDEN` не повторять. Отчёт: результат и ссылка на анкету; без лишних ПДн.
