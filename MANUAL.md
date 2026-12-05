# Локальная разработка приложений ОСИ

Команды запускаются из корня репозитория. Для веб нужны Node.js 22+ и npm, для нативной сборки — Python 3, Go 1.26+, Xcode и Wails CLI 3.1.0. Для Android ARM64 используются Android SDK 36, build-tools 36.0.0, NDK 29.0.14206865 и JDK из Android Studio. macOS и Android имеют отдельные пакеты жителя и сотрудника.

## Supabase в OrbStack

Выберите Docker-контекст orbstack. Первый запуск загружает образы Supabase, применяет миграции и сид репозитория. Локальная сеть публикует порты на 127.0.0.1. Команда остаётся в терминале и обслуживает Edge Functions в режиме разработки.

```sh
docker --context orbstack info --format '{{.ServerVersion}}'
npm ci --prefix source
DOCKER_CONTEXT=orbstack node source/tools/scripts/local-supabase.mjs start
```

Studio — http://127.0.0.1:54323, API — http://127.0.0.1:54321. Файлы в source/.local-stack создаются автоматически. Там хранится локальный секрет jobs. После остановки режима функций его можно запустить командой `node source/tools/scripts/local-supabase.mjs serve`. Для остановки стенда с сохранением данных завершите serve и выполните `node source/tools/scripts/local-supabase.mjs stop`.

## Веб

Запустите в разных терминалах. Скрипт читает публичный ключ локального Supabase. Исходники сотрудника находятся в source/admin, жителя — в source/resident.

```sh
node source/tools/scripts/local-web.mjs staff
node source/tools/scripts/local-web.mjs resident
```

Сотрудник — http://localhost:5173, житель — http://localhost:5174. Для статического веб-выпуска задайте VITE_SUPABASE_URL и VITE_SUPABASE_PUBLISHABLE_KEY нужной среды, затем в source выполните `npm run build -w admin` или `npm run build -w resident`.

## macOS и Android

```sh
python3 source/native/build.py resident macos
python3 source/native/build.py staff macos
open 'source/native/bin/Мунар Тау — Житель.app'
open 'source/native/bin/Мунар Тау — Сотрудник.app'

python3 source/native/build.py resident android
python3 source/native/build.py staff android
adb reverse tcp:54321 tcp:54321
adb install -r source/native/bin/resident.apk
adb install -r source/native/bin/staff.apk
```

Для нескольких устройств передайте `adb -s SERIAL` каждой команде. Проброс порта повторяется после переподключения. APK собраны для arm64-v8a и подписаны локальным отладочным ключом. Пакеты имеют ID kz.munartau.resident и kz.munartau.staff. Изменения UI видны в Vite при сохранении. Для проверки встроенных ресурсов повторите нативную сборку. На Android схемы возврата совпадают с именами пакетов, на macOS их регистрирует Info.plist.

## Вход и проверка сценариев

Для реального входа настройте отдельный тестовый custom:telegram в локальном Supabase Auth по инструкции проекта. Укажите доступный тестовый callback Auth в BotFather и тот же внешний адрес OAuth callback в конфигурации тестовой среды. Адрес callback провайдера и адрес возврата из Supabase в приложение выполняют разные функции. Два локальных веб-origin и два нативных адреса возврата уже входят в allow-list локального Auth. Секрет провайдера хранится только на сервере. Действующие webhook обоих ботов для этой работы менять не требуется.

После входа проверяйте личный список и создание обращения в приложении жителя. На втором клиенте сотрудника откройте «Задания → Мои задания». Назначение требует версий регламентов task_accept и task_escalation. Их значения задаёт уполномоченный сотрудник. Проверяйте работу на вымышленных данных. Полные команды интеграционного набора и ограничения Sydney остаются в AGENTS.md.

[Настройка входа через Telegram](docs/setup-telegram-oidc.md) · [Сценарии и результаты](docs/specs/SPEC-0001-local-clients/verification.md)
