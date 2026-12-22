# Начать работу по обращению (запись W1)

Цель: перевести согласованное обращение в работу с подтверждением человека.

1. Прочитай карточку:

```sh
node --env-file=source/.env.local .agents/skills/osi-data-ops/scripts/osi_api.mjs get /v1/requests/<id>
```

2. Подготовь `body.json` с актуальной версией/полями по контракту API.
3. Покажи план без применения:

```sh
node --env-file=source/.env.local .agents/skills/osi-data-ops/scripts/osi_api.mjs write POST /v1/requests/<id>/start-work --file body.json --reason "<причина>"
```

4. Только после явного «да»:

```sh
node --env-file=source/.env.local .agents/skills/osi-data-ops/scripts/osi_api.mjs write POST /v1/requests/<id>/start-work --file body.json --reason "<причина>" --apply
```

Проверки: `--reason` указан, `Idempotency-Key` показан в плане, при `409` перечитать
карточку, при `FORBIDDEN` не повторять. Отчёт: результат и ссылка на обращение.
