# Разработка приложений ОСИ

Оба клиента собираются на компьютере разработчика. Auth, PostgreSQL, Storage и Edge Functions работают в облачном проекте Supabase Frankfurt. Для сборки используйте существующий source/admin/.env.local с VITE_SUPABASE_URL и VITE_SUPABASE_PUBLISHABLE_KEY. При необходимости задайте VITE_SUPABASE_FUNCTION_REGION. Веб и нативные сборки обоих продуктов используют эти публичные параметры.

## Веб

Из корня репозитория установите зависимости. Каждую команду запуска клиента выполняйте в своём терминале.

```sh
npm ci --prefix source
npm run dev --prefix source -w admin -- --strictPort
npm run dev --prefix source -w resident
```

Кабинет сотрудника доступен на http://localhost:5173, жителя на http://localhost:5174.

## Storybook

Из каталога `source` запустите `npm run storybook` и откройте [каталог компонентов](http://localhost:6006). Данные в историях демонстрационные. В панели Accessibility отображаются результаты проверки выбранной истории. Команда `npm run build-storybook` собирает статический каталог в `source/ui/storybook-static`.

## macOS и Android

Нужны Node.js 22+, Python 3, Go 1.26+, Xcode и Wails CLI 3.1.0. Для Android ARM64 используются Android SDK 36, build-tools 36.0.0, NDK 29.0.14206865 и JDK Android Studio.

```sh
python3 source/native/build.py resident macos
python3 source/native/build.py staff macos
open 'source/native/bin/Мунар Тау — Житель.app'
open 'source/native/bin/Мунар Тау — Сотрудник.app'

python3 source/native/build.py resident android
python3 source/native/build.py staff android
adb install -r source/native/bin/resident.apk
adb install -r source/native/bin/staff.apk
```

Для нескольких устройств укажите adb -s SERIAL. Оба APK подписаны локальным отладочным ключом, устанавливаются рядом и напрямую подключаются к облаку по HTTPS.

## Telegram

Обе кнопки входа используют действующий облачный провайдер custom:telegram и PKCE. Подтверждение личности и полномочия профиля описаны в ADR-001 и ADR-004. Боты жителя и сотрудника используют отдельные токены для webhook и уведомлений. Токены ботов и OIDC Client Secret хранятся на сервере.

Callback, зарегистрированный у провайдера, — https://ohpjqsudibkcymjjuedy.supabase.co/auth/v1/callback. В Supabase Auth → URL Configuration разрешены оба локальных веб-адреса и точные нативные адреса kz.munartau.resident://auth/callback и kz.munartau.staff://auth/callback. После подтверждения Telegram возвращает пользователя через Supabase в исходное приложение.

На Android Supabase возвращает Chrome на отдельную HTTPS-страницу. Адреса https://android-return.osi-admin.pages.dev/resident и https://android-return.osi-admin.pages.dev/staff разрешены по отдельности в URL Configuration. Нажатие кнопки запускает соответствующий пакет Android и передаёт одноразовый PKCE-код. После одобрения на телефоне продолжайте в Chrome эмулятора. При просроченном или повторном callback Supabase может вернуть браузер на Site URL проекта (кабинет ОСИ). Новую попытку начинайте из исходного приложения.

Страница возврата находится в source/native/android-return. Публикация на постоянный адрес ветки Pages выполняется из корня репозитория:

```sh
npx wrangler@4 pages deploy source/native/android-return --project-name osi-admin --branch android-return
```

В Frankfurt секрет Edge Function CABINET_ORIGIN перечисляет через запятую origin кабинета Pages, обоих локальных веб-клиентов, https://wails.localhost для Android и wails://localhost для macOS.

[Настройка облачного Telegram OIDC](docs/setup-telegram-oidc.md) · [Результаты проверок](docs/specs/SPEC-0001-local-clients/verification.md)
