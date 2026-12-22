---
id: "POLICY-agent"
kind: "policy"
status: "current"
owner: "maintainer"
related: ["../../engineering.yaml", "../../product.yaml", "../../AGENTS.md"]
---

# Проектные исключения платформы

Документ фиксирует отклонения этого продукта от профилей Go Product Platform.
Всё, что здесь не перечислено, действует по платформе без изменений. Паспорт —
`product.yaml`, состав набора — `engineering.yaml`.

## 1. Стек

- Сервер — TypeScript и Supabase Edge Functions (Deno), а не Go. Go используется
  только в оболочках нативных клиентов Wails (`source/native`), поэтому профили
  `go-api`/`web` не применяются: профиль `custom`, а GoKG не подключён.
- Данные и Auth — Supabase PostgreSQL; админка и клиенты — React + Vite,
  компоненты shadcn/ui (ADR-023 заменил Ant Design из ADR-002).
- Деплой — статика Cloudflare Pages и облачный Supabase; на демонстрационном
  стенде файлы хранятся в Cloudflare R2 (ADR-025), AI-ассистент развёрнут
  отдельным Cloudflare Worker (ADR-021); контейнерный стек OrbStack используется для локальной разработки (ADR-030).
  Переключатель контура — `environment.mode` ([ADR-033](../decisions/033-cloud-local-mode-switch.md), [руководство](environments.md)); в продукте и CI контейнеров, Kubernetes и GitOps нет.
  Поля `deployment` в `engineering.yaml` это отражают.

## 2. Документы

- Архитектурные решения ведутся в `docs/decisions/` (ADR-001…ADR-033), а не в
  `docs/adrs/`. Перенос каталога — отдельное согласованное изменение со
  ссылками из AGENTS.md, `docs/README.md` и кода.
- Спецификации — каталоги `docs/specs/SPEC-NNNN-name/` с документами
  `requirements.md`, `design.md`, `plan.md`, `tasks.md`, `verification.md`,
  `review.md` и при необходимости `capability-map.md`; плоских `SPEC-*.md` нет.
- Инициативы — файлы `docs/initiatives/INIT-NNNN-slug.md`.
- `docs/hld/README.md` — единый HLD; руководства (настройка OIDC, процессы,
  матрица прав) и этот документ — в `docs/guides/`.
- `docs/ui/` пока не создан: дизайн-система описана в ADR-023 (токены, kit),
  Storybook — в `source/ui`. Создание `docs/ui/DESIGN.md` — отдельная задача UI.

## 3. Проверки

- Интеграционные тесты сохранены в Git, но не запускаются автоматически и не
  запускаются агентом без явного запроса (решение пользователя 23.10.2026).
  Ручной запуск: `RUN_INTEGRATION_TESTS=1 npm run test:integration`.
  В режиме `cloud` допустима только БД Sydney, в режиме `local` — локальная БД
  `127.0.0.1:54322` (см. `docs/guides/environments.md`).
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
  продукта остаются только собственные навыки в `.agents/skills/`:
  `bot-message-templates`, `switch-environment`, `osi-data-ops`,
  `service-health`, `service-backup`, `service-release`, `service-incident`.
- Ревизии общих навыков указаны как `global-install`: точные SHA проверяются
  через `go-project-platform-manager` (гейт актуальности G5) и фиксируются
  отдельным изменением.
