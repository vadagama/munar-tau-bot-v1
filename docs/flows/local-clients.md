# Флоу: локальные клиенты, общий UI и вход PKCE

**Назначение:** собрать веб- и нативные клиенты жителя и сотрудника на общем
UI, сохранив единый вход через облачный Supabase.

**Участники:** житель, сотрудник, разработчик.

```mermaid
flowchart TB
    A["Пользователь открывает клиент"] --> B{"Веб или приложение?"}
    B -->|"Веб"| C["Кабинет сотрудника или веб жителя"]
    B -->|"macOS / Android"| D["Сборка Wails"]
    C --> E["Telegram OIDC + PKCE"]
    D --> E
    E --> F["Supabase Auth, облако Frankfurt"]
    F --> G{"Платформа возврата"}
    G -->|"Web"| H["Локальный адрес клиента"]
    G -->|"macOS"| I["kz.munartau.*://auth/callback"]
    G -->|"Android"| J["HTTPS-страница возврата"]
    I --> K["Продолжение в приложении"]
    J --> K
    K --> L["API /v1 с JWT пользователя"]
```

## Кратко

- Веб и соответствующий desktop используют один и тот же исходный UI.
- Общие компоненты — workspace `@munar/ui` (shadcn/ui, ADR-023); Storybook — `source/ui`.
- Адреса возврата и локальное состояние двух приложений разделяются.
- Авторизацию операций проверяет облачный Supabase Frankfurt.
- Обе сборки читают публичные параметры кабинета из `source/admin/.env.local`.
- Callback зарегистрирован у провайдера: `https://ohpjqsudibkcymjjuedy.supabase.co/auth/v1/callback`.
- В Supabase Auth разрешены оба локальных веб-адреса и точные нативные адреса.
- На Android возврат идёт через HTTPS-страницу и передаёт одноразовый PKCE-код.
- Просроченный или повторный callback может вернуть браузер на Site URL; попытку начинают из приложения.
- Секрет OIDC и токены ботов хранятся на сервере, не в сборке.

## Связанные документы

- [SPEC-0001 local clients](../specs/SPEC-0001-local-clients/requirements.md), [design](../specs/SPEC-0001-local-clients/design.md), [verification](../specs/SPEC-0001-local-clients/verification.md).
- [SPEC-0002 resident APK parity](../specs/SPEC-0002-resident-apk-parity/capability-map.md), [SPEC-resident-registration](../specs/SPEC-0002-resident-apk-parity/SPEC-resident-registration.md).
- [ADR-022](../decisions/022-local-client-apps.md), [ADR-023](../decisions/023-shadcn-ui.md).
- [Карта клиентских приложений](../../CLIENTS-CAPABILITY-MAP.md).
- [Настройка Telegram OIDC](../setup-telegram-oidc.md), [MANUAL](../../MANUAL.md).
