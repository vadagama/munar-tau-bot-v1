---
id: "POLICY-agent"
kind: "policy"
status: "current"
owner: "maintainer"
related: ["../engineering.yaml", "../product.yaml", "../AGENTS.md"]
---

# Проектные исключения платформы

Документ фиксирует отклонения этого продукта от профилей Go Product Platform.
Всё, что здесь не перечислено, действует по платформе без изменений. Паспорт —
`product.yaml`, состав набора — `engineering.yaml`.

## 1. Стек

- Сервер — TypeScript и Supabase Edge Functions (Deno), а не Go. Go-модуля в
  продукте нет, поэтому профили `go-api`/`web` не применяются: профиль `custom`,
  а GoKG не подключается. При появлении Go-модуля (native-клиенты Wails) GoKG
  подключается по инструкции платформы.
- Данные и Auth — Supabase PostgreSQL; админка и клиенты — React + Vite,
  компоненты shadcn/ui (ADR-023 заменил Ant Design из ADR-002).
- Деплой — статика Cloudflare Pages и облачный Supabase; контейнеров,
  Kubernetes и GitOps нет. Поля `deployment` в `engineering.yaml` это отражают.

## 2. Документы

- Архитектурные решения ведутся в `docs/decisions/` (ADR-001…ADR-023), а не в
  `docs/adrs/`. Перенос каталога — отдельное согласованное изменение со
  ссылками из AGENTS.md, `docs/README.md` и кода.
- Спецификации смешанные: новые фичи — в `docs/specs/SPEC-NNNN-name/`
  (например `SPEC-0001-local-clients`), исторические — плоскими файлами
  `docs/specs/SPEC-*.md`. Оба вида допустимы до отдельного переноса.
- `docs/hld.md` остаётся единым HLD; `docs/hld/` хранит материалы модернизации.
- `docs/ui/` пока не создан: дизайн-система описана в ADR-023 (токены, kit),
  Storybook — в `source/ui`. Создание `docs/ui/DESIGN.md` — отдельная задача UI.

## 3. Проверки

- Интеграционные тесты сохранены в Git, но не запускаются автоматически и не
  запускаются агентом без явного запроса (решение пользователя 23.10.2026).
  Ручной запуск: `RUN_INTEGRATION_TESTS=1 npm run test:integration`.
- Playwright в продукте не установлен. Браузерные сценарии кабинета выполняются
  в jsdom (Vitest). Доступность проверяется через `@storybook/addon-a11y` в
  Storybook. Подключение Playwright — отдельное согласованное изменение.
- `npm run test:integration` без переменной окружения завершается пропуском;
  пропуск не считается пройденной проверкой.

## 4. Агенты и модели

- `ai.surfaces`/`primary_surface` ограничены Zed (текущая среда). Остальные
  среды (Codex, Cursor, Claude Code) используют указатели на `AGENTS.md`, но
  их адаптеры и модели не настроены.
- `ai.assignments` пуст, роли не назначены: точные модели выбирает владелец.
  До назначения действует `fallback: ask` — молчаливая смена модели запрещена.

## 5. Навыки

- Общие навыки берутся из глобального каталога `~/.agents/skills/`; в Git
  продукта остаётся только собственный `.agents/skills/bot-message-templates`.
- Ревизии общих навыков указаны как `global-install`: точные SHA проверяются
  через `go-project-platform-manager` (гейт актуальности G5) и фиксируются
  отдельным изменением.
