# Кабинет сотрудника

Рабочая сборка доступна на [osi-worker.pages.dev](https://osi-worker.pages.dev/). Из Telegram её открывает меню бота [@munar_tau_worker_bot](https://t.me/munar_tau_worker_bot). Клиент обращается к функции worker-telegram и использует общие API заявок, заданий и обращений.

## Сборка

Из source:

```sh
npm run typecheck -w @munar/worker
npm run build -w @munar/worker
deno test --allow-env functions/worker-telegram/index.test.ts
```

Vite читает публичные VITE_SUPABASE_URL и VITE_SUPABASE_PUBLISHABLE_KEY из окружения или из source/admin/.env.local. Результат сборки хранится в worker/dist. Cloudflare Pages обслуживает статику. Для сборки и сеанса используются [SPEC-0005](../../docs/specs/SPEC-0005-worker-web-telegram/capability-map.md) и [ADR-029](../../docs/decisions/029-worker-mini-app-session.md).

## Выпуск

1. Примените миграцию worker_telegram_session. Настройте TELEGRAM_WORKER_BOT_TOKEN, WORKER_TELEGRAM_SESSION_SECRET и WORKER_TELEGRAM_ORIGIN в Supabase. Для ключа сеанса нужны 32 случайных байта в hex.
2. Разверните worker-telegram с настройками source/supabase/config.toml. В настройках Supabase Auth добавьте точный адрес возврата osi-worker.
3. Опубликуйте worker/dist в проекте Pages osi-worker, затем установите кнопку меню бота через setChatMenuButton. Для кнопок в личных уведомлениях worker-бота разверните jobs с WORKER_TELEGRAM_ORIGIN.
4. Откройте карточку из бота под исполнителем и управляющим. Проверьте отказ для чужого запуска, отозванной роли и прямого перехода к недоступному обращению. Кнопки уведомлений проверяются на новых сообщениях.
