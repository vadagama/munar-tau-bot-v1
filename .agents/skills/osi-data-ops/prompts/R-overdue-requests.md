# Просроченные обращения (чтение)

Цель: показать просроченные обращения в доступной области без изменений.

Команды (из корня репозитория):

```sh
node --env-file=source/.env.local .agents/skills/osi-data-ops/scripts/osi_api.mjs whoami
node --env-file=source/.env.local .agents/skills/osi-data-ops/scripts/osi_api.mjs get /v1/requests --query status=overdue --limit 20
```

Проверки: `whoami` определил профиль и роли; ответ — JSON `{ok:true,data}`; при
`FORBIDDEN`/ошибке не повторять, сообщить пользователю.

Отчёт: количество, номера, дома, сроки и ответственные; без лишних персональных данных.
Изменений не выполнять.
