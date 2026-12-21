import type { TemplateDef } from "./types.ts";
import { requestNoticeTemplates } from "./request-notices.ts";
const cardContext = {
  variables: [
    { name: "date", description: "Дата и время события по Алматы", example: "14.12.2026 15:21" },
    { name: "status", description: "Текущий статус карточки", example: "В работе" },
  ],
  ru: "Дата события: {date}\nТекущий статус: {status}",
  kk: "Оқиға уақыты: {date}\nАғымдағы күйі: {status}",
};

export const noticesTemplates: readonly TemplateDef[] = [
  {
    key: "notices.incidents.recovery", section: "notices", title: "Восстановление после аварии → жителю",
    description: "Полное восстановление подтверждено", scenario: "Уведомления · Аварии",
    variables: [
      { name: "row_title", description: "Заголовок", example: "Подача холодной воды" },
      { name: "row_public_text", description: "Опубликованное обновление", example: "Услуга восстановлена" },
      { name: "restored_at", description: "Время восстановления", example: "16.12.2026 16:18" },
      { name: "buildings", description: "Дома в охвате", example: "12, 14" },
    ],
    ru: "<b>Восстановление подтверждено</b>\n{row_title}\nДома: {buildings}\nФактическое время: {restored_at}\n{row_public_text}",
    kk: "<b>Қалпына келтіру расталды</b>\n{row_title}\nҮйлер: {buildings}\nНақты уақыт: {restored_at}\n{row_public_text}",
    examples: [{ id: "default", title: "Работы завершены",
      ru: { row_title: "Подача холодной воды", row_public_text: "Услуга восстановлена", restored_at: "16.12.2026 16:18", buildings: "12, 14" },
      kk: { row_title: "Суық су беру", row_public_text: "Қызмет қалпына келтірілді", restored_at: "16.12.2026 16:18", buildings: "12, 14" },
    }],
  },
  {
    key: "notices.incidents.partial_recovery", section: "notices", title: "Частичное восстановление → жителю",
    description: "Опубликованы сведения о восстановлении в проверенных зонах", scenario: "Уведомления · Аварии",
    variables: [
      { name: "row_title", description: "Заголовок", example: "Подача холодной воды" },
      { name: "row_public_text", description: "Опубликованное обновление", example: "Проверяем остальные зоны" },
      { name: "restored_at", description: "Время восстановления", example: "16.12.2026 16:18" },
      { name: "areas", description: "Подтверждённые зоны", example: "12 · первый подъезд" },
    ],
    ru: "<b>Подтверждено частичное восстановление</b>\n{row_title}\nПодтверждённые зоны: {areas}\nФактическое время: {restored_at}\n{row_public_text}",
    kk: "<b>Ішінара қалпына келтіру расталды</b>\n{row_title}\nРасталған аймақтар: {areas}\nНақты уақыт: {restored_at}\n{row_public_text}",
    examples: [{ id: "default", title: "Восстановление в одной зоне",
      ru: { row_title: "Подача холодной воды", row_public_text: "Проверяем остальные зоны", restored_at: "16.12.2026 16:18", areas: "12 · первый подъезд" },
      kk: { row_title: "Суық су беру", row_public_text: "Қалған аймақтар тексерілуде", restored_at: "16.12.2026 16:18", areas: "12 · бірінші кіреберіс" },
    }],
  },
  {
    key: "notices.resident_alerts.controls", section: "notices", title: "Переход из оповещения → жителю",
    description: "Переход к опубликованному оповещению", scenario: "Уведомления · Аварии и отключения", variables: [],
    ru: "Оповещение", kk: "Ескерту",
    buttons: [{ id: "open", ru: "Открыть оповещение", kk: "Ескертуді ашу" }],
    examples: [{ id: "default", title: "Открытие карточки", ru: {}, kk: {}, buttons: [[{ id: "open" }]] }],
  },
  {
    key: "notices.publications.outage_updated", section: "notices", title: "Изменение планового отключения → жителю",
    description: "Опубликовано обновление плана отключения", scenario: "Уведомления · Публикации",
    variables: [
      { name: "row_title", description: "Заголовок", example: "Отключение холодной воды" },
      { name: "row_body", description: "Опубликованное обновление", example: "Работы продолжаются" },
      { name: "interval", description: "Новый плановый интервал", example: "16.12 10:00–16:30" },
      { name: "buildings", description: "Дома в охвате", example: "12, 14" },
    ],
    ru: "<b>Обновлён план отключения</b>\n{row_title}\nДома: {buildings}\nПлановый интервал: {interval}\n{row_body}",
    kk: "<b>Ажырату жоспары жаңартылды</b>\n{row_title}\nҮйлер: {buildings}\nЖоспарланған уақыт: {interval}\n{row_body}",
    examples: [{
      id: "default", title: "Опубликован новый интервал",
      ru: { row_title: "Отключение холодной воды", interval: "16.12 10:00–16:30", row_body: "Работы продолжаются", buildings: "12, 14" },
      kk: { row_title: "Суық су ажыратылады", interval: "16.12 10:00–16:30", row_body: "Жұмыстар жалғасуда", buildings: "12, 14" },
    }],
  },
  {
    key: "notices.worker_card.context", section: "notices", title: "Контекст карточки → сотруднику",
    description: "Дата события и текущий статус заявки, обращения или задания.",
    scenario: "Уведомления · Кабинет сотрудника",
    ...cardContext,
    buttons: [{ id: "open", ru: "Открыть в приложении", kk: "Қолданбада ашу" }],
    examples: [{
      id: "default", title: "Заявка в работе",
      ru: { date: "14.12.2026 15:21", status: "В работе" },
      kk: { date: "14.12.2026 15:21", status: "Жұмыста" },
      buttons: [[{ id: "open" }]],
    }],
  },
  {
    key: "notices.resident_card.open", section: "notices", title: "Переход в приложение → жителю",
    description: "Кнопка открытия карточки обращения или заявки в приложении жителя.",
    scenario: "Уведомления · Кабинет жителя", variables: [],
    ru: "Подробности в приложении.", kk: "Толық ақпарат қолданбада.",
    buttons: [{ id: "open", ru: "Открыть в приложении", kk: "Қолданбада ашу" }],
    examples: [{ id: "default", title: "Переход в карточку", ru: {}, kk: {}, buttons: [[{ id: "open" }]] }],
  },
  {
    key: "notices.resident_card.context", section: "notices", title: "Контекст карточки → жителю",
    description: "Дата события и текущий статус заявки или обращения.",
    scenario: "Уведомления · Кабинет жителя",
    ...cardContext,
    examples: [{
      id: "default", title: "Ожидает подтверждения",
      ru: { date: "19.12.2026 22:39", status: "Ожидает подтверждения" },
      kk: { date: "19.12.2026 22:39", status: "Растауды күтуде" },
    }],
  },
  ...requestNoticeTemplates,
  {
    key: "notices.access_application.result",
    section: "notices", title: "Результат заявки → жителю",
    description: "Результат заявки готов к проверке.", scenario: "Уведомления · Заявки на доступ",
    variables: [{ name: "number", description: "Номер заявки", example: "ЗА-26-00001" }],
    examples: [{ id: "default", title: "Готов результат", ru: { number: "ЗА-26-00001" }, kk: { number: "ЗА-26-00001" } }],
    ru: "<b>По заявке {number} готов результат</b>\nПроверьте результат в карточке заявки.",
    kk: "<b>{number} өтінімі бойынша нәтиже дайын</b>\nНәтижені өтінім карточкасында тексеріңіз.",
  },
  ...([
    ["gate_opened", "Открытие шлагбаума → жителю", "Шлагбаум открыт. Заявка {number} выполнена.", "Шлагбаум ашылды. {number} өтінімі орындалды."],
    ["remind_author", "Напоминание о результате → жителю", "По заявке {number} готов результат. Откройте карточку и подтвердите его или верните на доработку.", "{number} өтінімінің нәтижесі дайын. Оны растаңыз немесе пысықтауға қайтарыңыз."],
    ["check_result", "Проверка результата → управляющему", "Автор заявки {number} ещё не подтвердил результат. Проверьте заявку.", "{number} өтінімінің авторы нәтижені әлі растаған жоқ. Өтінімді тексеріңіз."],
  ] as const).map(([id,title,ru,kk]) => ({
    key: `notices.access_application.${id}`, section: "notices" as const, title, ru, kk,
    description: "Проверка результата заявки", scenario: "Уведомления · Заявки на доступ",
    variables: [{ name: "number", description: "Номер заявки", example: "ЗА-26-00001" }],
    examples: [{ id: "default", title, ru: { number: "ЗА-26-00001" }, kk: { number: "ЗА-26-00001" } }],
  })),
  {
    key: "notices.access_application.pass_submitted",
    section: "notices", title: "Заявка на пропуск → жителю",
    description: "Подтверждение регистрации заявки", scenario: "Уведомления · Заявки на доступ",
    variables: [{ name: "number", description: "Номер заявки", example: "ЗА-26-00001" }],
    examples: [{ id: "default", title: "Заявка зарегистрирована", ru: { number: "ЗА-26-00001" }, kk: { number: "ЗА-26-00001" } }],
    ru: "Заявка {number} зарегистрирована.", kk: "{number} өтінімі тіркелді.",
  },
  {
    key: "notices.access_application.pass_assigned",
    section: "notices", title: "Заявка на пропуск → исполнителю",
    description: "Назначение на заявку", scenario: "Уведомления · Заявки на доступ",
    variables: [{ name: "number", description: "Номер заявки", example: "ЗА-26-00001" }],
    examples: [{ id: "default", title: "Новая заявка", ru: { number: "ЗА-26-00001" }, kk: { number: "ЗА-26-00001" } }],
    ru: "Вам назначена заявка {number}. Примите её в работу.",
    kk: "Сізге {number} өтінімі тағайындалды. Өтінімді жұмысқа қабылдаңыз.",
  },
  {
    key: "notices.access_application.updated",
    section: "notices",
    title: "Изменение заявки → участнику",
    description: "Сообщение или изменение состояния заявки",
    scenario: "Уведомления · Заявки на доступ",
    variables: [{ name: "number", description: "Номер заявки", example: "ЗА-26-00001" }],
    examples: [{ id: "default", title: "Изменение заявки", ru: { number: "ЗА-26-00001" }, kk: { number: "ЗА-26-00001" } }],
    ru: "Заявка {number} обновилась. Откройте карточку, чтобы посмотреть изменения.",
    kk: "{number} өтінімі жаңартылды. Өзгерістерді көру үшін өтінімді ашыңыз.",
  },
  {
    key: "notices.access_application.reserve",
    section: "notices",
    title: "Заявка на шлагбаум → резервному дежурному",
    description: "Передача заявки после истечения срока реакции",
    scenario: "Уведомления · Заявки на открытие шлагбаума",
    variables: [{ name: "number", description: "Номер заявки", example: "ЗА-26-00001" }],
    examples: [{ id: "default", title: "Передача резервному", ru: { number: "ЗА-26-00001" }, kk: { number: "ЗА-26-00001" } }],
    ru: "Заявка {number} на открытие шлагбаума передана вам. Примите её в работу.",
    kk: "Шлагбаумды ашуға арналған {number} өтінім сізге берілді. Өтінімді жұмысқа қабылдаңыз.",
  },
  {
    key: "notices.access_application.submitted",
    section: "notices",
    title: "Заявка на шлагбаум → жителю",
    description: "Подтверждение регистрации заявки",
    scenario: "Уведомления · Заявки на открытие шлагбаума",
    variables: [{ name: "number", description: "Номер заявки", example: "ЗА-26-00001" }],
    examples: [{ id: "default", title: "Заявка зарегистрирована", ru: { number: "ЗА-26-00001" }, kk: { number: "ЗА-26-00001" } }],
    ru: "Заявка {number} на открытие шлагбаума зарегистрирована.",
    kk: "Шлагбаумды ашуға арналған {number} өтінім тіркелді.",
  },
  {
    key: "notices.access_application.assigned",
    section: "notices",
    title: "Заявка на шлагбаум → дежурному",
    description: "Новая заявка на открытие шлагбаума",
    scenario: "Уведомления · Заявки на открытие шлагбаума",
    variables: [{ name: "number", description: "Номер заявки", example: "ЗА-26-00001" }],
    examples: [{ id: "default", title: "Назначение дежурному", ru: { number: "ЗА-26-00001" }, kk: { number: "ЗА-26-00001" } }],
    ru: "Новая заявка {number} на открытие шлагбаума. Примите её в работу.",
    kk: "Шлагбаумды ашуға арналған жаңа {number} өтінім. Өтінімді жұмысқа қабылдаңыз.",
  },
  ...([
    ["approve", "Исправления анкеты подтверждены. Данные обновлены.", "Өтінім түзетулері расталды. Деректер жаңартылды."],
    ["reject", "Исправления анкеты отклонены. Прежние данные и доступ сохранены. {reason}", "Өтінім түзетулері қабылданбады. Бұрынғы деректер мен қолжетімділік сақталды. {reason}"],
    ["clarify", "Нужно уточнить исправления анкеты. Прежний доступ сохранён. {reason}", "Өтінім түзетулерін нақтылау керек. Бұрынғы қолжетімділік сақталды. {reason}"],
  ] as const).map(([decision, ru, kk]) => ({
    key: `notices.registration.correction_${decision}`, section: "notices" as const, scenario: "Уведомления · Исправление анкеты", title: `${({ approve: "Исправления подтверждены", reject: "Исправления отклонены", clarify: "Уточнение исправлений" })[decision]} → заявителю`,
    description: "Решение ОСИ без изменения прежнего доступа при отказе или уточнении",
    variables: [{ name: "reason", description: "Причина решения", example: "Уточните телефон" }], ru, kk,
    examples: [{ id: "default", title: "Решение по исправлениям", ru: { reason: "Уточните телефон" }, kk: { reason: "Телефонды нақтылаңыз" } }],
  })),

  {
    "key": "notices.registrations_service_submit_registration_1",
    "section": "notices",
    "title": "Новая анкета арендатора → собственнику",
    "description":
      "Новая анкета арендатора → собственнику. Полный текст уведомления на языке получателя.",
    "variables": [
      {
        "name": "fullname",
        "description": "Имя заявителя",
        "example": "Иван Тестов",
      },
      {
        "name": "premisetext",
        "description": "Помещение по-русски",
        "example": "квартира 12",
      },
      {
        "name": "premisetextkk",
        "description": "Помещение по-казахски",
        "example": "пәтер 12",
      },
    ],
    "ru":
      "Новая анкета арендатора: {fullname}, {premisetext}. Рассмотрите её в кабинете или боте (/pending).",
    "kk":
      "Жалға алушының өтінімі: {fullname}, {premisetextkk}. Кабинетте немесе ботыпта қарастырыңыз (/pending).",
    "scenario": "Уведомления · Регистрация и доступ",
    "examples": [
      {
        "id": "default",
        "title": "Пример доставки",
        "ru": {
          "fullname": "Иван Тестов",
          "premisetext": "квартира 12",
          "premisetextkk": "пәтер 12",
        },
        "kk": {
          "fullname": "Иван Тестов",
          "premisetext": "квартира 12",
          "premisetextkk": "пәтер 12",
        },
      },
    ],
  },
  {
    "key": "notices.registrations_service_submit_registration_2",
    "section": "notices",
    "title": "Новая анкета → администратору",
    "description":
      "Новая анкета → администратору. Полный текст уведомления на языке получателя.",
    "variables": [
      {
        "name": "fullname",
        "description": "Имя заявителя",
        "example": "Иван Тестов",
      },
      {
        "name": "premisetext",
        "description": "Помещение по-русски",
        "example": "квартира 12",
      },
      {
        "name": "premisetextkk",
        "description": "Помещение по-казахски",
        "example": "пәтер 12",
      },
    ],
    "ru": "Новая анкета: {fullname}, {premisetext}",
    "kk": "Жаңа өтінім: {fullname}, {premisetextkk}",
    "scenario": "Уведомления · Регистрация и доступ",
    "examples": [
      {
        "id": "default",
        "title": "Пример доставки",
        "ru": {
          "fullname": "Иван Тестов",
          "premisetext": "квартира 12",
          "premisetextkk": "пәтер 12",
        },
        "kk": {
          "fullname": "Иван Тестов",
          "premisetext": "квартира 12",
          "premisetextkk": "пәтер 12",
        },
      },
    ],
  },
  {
    "key": "notices.registrations_service_submit_registration_lite",
    "section": "notices",
    "title": "Новая анкета без помещения → администратору",
    "description":
      "Новая анкета без помещения (REG-01) → администратору. Полный текст уведомления на языке получателя.",
    "variables": [
      {
        "name": "fullname",
        "description": "Имя заявителя",
        "example": "Иван Тестов",
      },
    ],
    "ru": "Новая анкета без помещения: {fullname}",
    "kk": "Үй-жайсыз жаңа өтінім: {fullname}",
    "scenario": "Уведомления · Регистрация и доступ",
    "examples": [
      {
        "id": "default",
        "title": "Пример доставки",
        "ru": { "fullname": "Иван Тестов" },
        "kk": { "fullname": "Иван Тестов" },
      },
    ],
  },
  {
    key: "notices.registration.access_approved",
    section: "notices",
    title: "Доступ подтверждён → жителю",
    description: "ОСИ подтвердила основную анкету. Житель может подать заявку на привязку помещения (REG-01).",
    scenario: "Уведомления · Регистрация и доступ",
    variables: [],
    ru: "<b>Доступ подтверждён</b>\nТеперь вы можете привязать к анкете квартиру или другое имущество.",
    kk: "<b>Қолжетімділік расталды</b>\nЕнді сауалнамаңызға пәтеріңізді немесе басқа мүлікті байланыстыра аласыз.",
    buttons: [
      { id: "open", ru: "Открыть в приложении", kk: "Қолданбада ашу" },
      { id: "add", ru: "Добавить помещение", kk: "Үй-жай қосу" },
    ],
    examples: [
      { id: "app", title: "Переход в приложение", ru: {}, kk: {}, buttons: [[{ id: "open" }]] },
      { id: "chat", title: "Переход к сценарию в чате", ru: {}, kk: {}, buttons: [[{ id: "add" }]] },
    ],
  },
  {
    "key": "notices.registrations_service_review_registration_3",
    "section": "notices",
    "title": "Решение по анкете → заявителю",
    "description":
      "Решение по анкете → заявителю. Полный текст уведомления на языке получателя.",
    "variables": [
      {
        "name": "state_ru",
        "description": "Подпись состояния (ru)",
        "example": "В работе",
      },
      {
        "name": "reason",
        "description": "Причина решения",
        "example": "Уточнить данные",
      },
      {
        "name": "state_kk",
        "description": "Подпись состояния (kk)",
        "example": "Жұмыста",
      },
    ],
    "ru": "<b>Решение по анкете</b>\nСостояние регистрации: {state_ru}.",
    "kk": "<b>Сауалнама бойынша шешім</b>\nТіркелу күйі: {state_kk}.",
    "scenario": "Уведомления · Регистрация и доступ",
    "buttons": [
      { "id": "open_app", "ru": "Открыть приложение", "kk": "Қолданбаны ашу" },
      { "id": "open", "ru": "Открыть анкету", "kk": "Сауалнаманы ашу" },
    ],
    "examples": [
      {
        "id": "default",
        "title": "Пример доставки",
        "ru": {
          "state_ru": "В работе",
          "reason": "Уточнить данные",
          "state_kk": "Жұмыста",
        },
        "kk": {
          "state_ru": "В работе",
          "reason": "Уточнить данные",
          "state_kk": "Жұмыста",
        },
        "buttons": [[{ "id": "open_app" }]],
      },
    ],
  },
  {
    "key": "notices.registrations_service_review_registration_3_clarify",
    "section": "notices",
    "title": "Нужно уточнение анкеты → заявителю",
    "description":
      "Нужно уточнение анкеты → заявителю. Полный текст уведомления на языке получателя.",
    "variables": [
      {
        "name": "state_ru",
        "description": "Подпись состояния (ru)",
        "example": "В работе",
      },
      {
        "name": "reason",
        "description": "Причина решения",
        "example": "Уточнить данные",
      },
      {
        "name": "state_kk",
        "description": "Подпись состояния (kk)",
        "example": "Жұмыста",
      },
    ],
    "ru":
      "<b>В анкете нужно уточнение</b>\nОткройте анкету, чтобы внести исправления.",
    "kk":
      "<b>Сауалнаманы нақтылау қажет</b>\nТүзету енгізу үшін сауалнаманы ашыңыз.",
    "scenario": "Уведомления · Регистрация и доступ",
    "buttons": [{ "id": "open", "ru": "Исправить анкету", "kk": "Сауалнаманы түзету" }],
    "examples": [
      {
        "id": "default",
        "title": "Пример доставки",
        "ru": {
          "state_ru": "В работе",
          "reason": "Уточнить данные",
          "state_kk": "Жұмыста",
        },
        "kk": {
          "state_ru": "В работе",
          "reason": "Уточнить данные",
          "state_kk": "Жұмыста",
        },
      },
    ],
  },
  {
    key: "notices.cabinet_invite_accepted", section: "notices",
    title: "Жилец принял приглашение → сотруднику", description: "Уведомление пригласившему сотруднику.",
    scenario: "Уведомления · Регистрация и доступ", variables: [],
    ru: "Жилец принял ваше приглашение в ОСИ. Статус обновлён в разделе «Приглашения».",
    kk: "Тұрғын сіздің МИБ-ке шақыруыңызды қабылдады. Мәртебе «Шақырулар» бөлімінде жаңартылды.",
    examples: [{ id: "default", title: "Приглашение принято", ru: {}, kk: {} }],
  },
  {
    "key": "notices.registrations_service_invite_registered",
    "section": "notices",
    "title": "Жилец зарегистрировался по приглашению → собственнику",
    "description":
      "Жилец зарегистрировался по приглашению → собственнику. Полный текст уведомления на языке получателя.",
    "variables": [
      {
        "name": "full_name",
        "description": "Имя и фамилия",
        "example": "Алия Омарова",
      },
    ],
    "ru":
      "По вашему приглашению зарегистрировался жилец: {full_name}. Теперь его можно привязать к помещению.",
    "kk":
      "Сіздің шақыруыңыз бойынша тұрғын тіркелді: {full_name}. Енді оны үй-жайға байланыстыруға болады.",
    "scenario": "Уведомления · Регистрация и доступ",
    "examples": [
      {
        "id": "default",
        "title": "Пример доставки",
        "ru": {
          "full_name": "Алия Омарова",
        },
        "kk": {
          "full_name": "Алия Омарова",
        },
      },
    ],
  },
  {
    "key": "notices.registrations_service_bind_resident",
    "section": "notices",
    "title": "Жилец привязан к помещению → жильцу",
    "description":
      "Жилец привязан к помещению → жильцу. Полный текст уведомления на языке получателя.",
    "variables": [
      {
        "name": "premise_ru",
        "description": "Помещение и роль (рус.)",
        "example": "Дом 1, Квартира 4, Арендатор",
      },
      {
        "name": "premise_kk",
        "description": "Помещение и роль (каз.)",
        "example": "Үй 1, Пәтер 4, Жалға алушы",
      },
    ],
    "ru": "Открыт доступ к помещению: {premise_ru}",
    "kk": "Үй-жайға қолжетімділік ашылды: {premise_kk}",
    "scenario": "Уведомления · Регистрация и доступ",
    "examples": [
      {
        "id": "default",
        "title": "Пример доставки",
        "ru": {
          "premise_ru": "Дом 1, Квартира 4, Арендатор",
          "premise_kk": "Үй 1, Пәтер 4, Жалға алушы",
        },
        "kk": {
          "premise_ru": "Дом 1, Квартира 4, Арендатор",
          "premise_kk": "Үй 1, Пәтер 4, Жалға алушы",
        },
      },
    ],
  },
  {
    "key": "notices.registrations_service_revoke_own_connection_6",
    "section": "notices",
    "title": "Связь с помещением прекращена → жителю",
    "description":
      "Связь с помещением прекращена → жителю. Полный текст уведомления на языке получателя.",
    "variables": [
      {
        "name": "reason",
        "description": "Причина решения",
        "example": "Уточнить данные",
      },
    ],
    "ru": "Связь прекращена: {reason}",
    "kk": "Байланыс тоқтатылды: {reason}",
    "scenario": "Уведомления · Регистрация и доступ",
    "examples": [
      {
        "id": "default",
        "title": "Пример доставки",
        "ru": {
          "reason": "Уточнить данные",
        },
        "kk": {
          "reason": "Уточнить данные",
        },
      },
    ],
  },
  {
    "key": "notices.registrations_jobs_sweep_registrations_1",
    "section": "notices",
    "title": "Просрочен спор → ответственному",
    "description":
      "Просрочен спор → ответственному. Полный текст уведомления на языке получателя.",
    "variables": [
      {
        "name": "detail_a",
        "description": "Данные события",
        "example": "Пример",
      },
    ],
    "ru": "Спор просрочен: {detail_a}. Рассмотрите в кабинете.",
    "kk": "Дау мерзімі өтті: {detail_a}. Кабинетте қарастырыңыз.",
    "scenario": "Уведомления · Регистрация и доступ",
    "examples": [
      {
        "id": "default",
        "title": "Пример доставки",
        "ru": {
          "detail_a": "Пример",
        },
        "kk": {
          "detail_a": "Пример",
        },
      },
    ],
  },
  {
    "key": "notices.registrations_jobs_sweep_registrations_2",
    "section": "notices",
    "title": "Просрочено рассмотрение анкеты → ответственному",
    "description":
      "Просрочено рассмотрение анкеты → ответственному. Полный текст уведомления на языке получателя.",
    "variables": [
      {
        "name": "detail_a",
        "description": "Данные события",
        "example": "Пример",
      },
    ],
    "ru": "Требуется решение по анкете: {detail_a}. Рассмотрите в кабинете.",
    "kk": "Өтінім бойынша шешім қажет: {detail_a}. Кабинетте қарастырыңыз.",
    "scenario": "Уведомления · Регистрация и доступ",
    "examples": [
      {
        "id": "default",
        "title": "Пример доставки",
        "ru": {
          "detail_a": "Пример",
        },
        "kk": {
          "detail_a": "Пример",
        },
      },
    ],
  },
  {
    "key": "notices.registrations_jobs_sweep_registrations_3",
    "section": "notices",
    "title": "Анкета передана далее → заявителю",
    "description":
      "Анкета передана далее → заявителю. Полный текст уведомления на языке получателя.",
    "variables": [],
    "ru": "Анкета передана следующему ответственному",
    "kk": "Өтінім келесі жауапты қызметкерге берілді",
    "scenario": "Уведомления · Регистрация и доступ",
    "examples": [
      {
        "id": "default",
        "title": "Пример доставки",
        "ru": {},
        "kk": {},
      },
    ],
  },
  {
    "key": "notices.requests_service_create_request_1",
    "deprecated": true,
    "section": "notices",
    "title": "Обращение зарегистрировано → автору",
    "description":
      "Обращение зарегистрировано → автору. Полный текст уведомления на языке получателя.",
    "variables": [
      {
        "name": "next_number",
        "description": "Номер обращения или работы",
        "example": "З-26-00001",
      },
      {
        "name": "detail_b",
        "description": "Данные события",
        "example": "Пример",
      },
    ],
    "ru":
      "{next_number}: обращение зарегистрировано. Первый ответ до {detail_b}.",
    "kk": "{next_number}: өтініш тіркелді. Алғашқы жауап {detail_b}.",
    "scenario": "Уведомления · Обращения",
    "examples": [
      {
        "id": "default",
        "title": "Пример доставки",
        "ru": {
          "next_number": "З-26-00001",
          "detail_b": "Пример",
        },
        "kk": {
          "next_number": "З-26-00001",
          "detail_b": "Пример",
        },
        "buttons": [
          [
            {
              "id": "request",
            },
          ],
        ],
      },
    ],
    "buttons": [
      {
        "id": "request",
        "ru": "Открыть обращение",
        "kk": "Өтінішті ашу",
      },
    ],
  },
  {
    "key": "notices.requests_service_transition_request_2",
    "deprecated": true,
    "section": "notices",
    "title": "Черновик отправлен → автору",
    "description":
      "Черновик отправлен → автору. Полный текст уведомления на языке получателя.",
    "variables": [
      {
        "name": "next_number",
        "description": "Номер обращения или работы",
        "example": "З-26-00001",
      },
      {
        "name": "detail_b",
        "description": "Данные события",
        "example": "Пример",
      },
    ],
    "ru": "{next_number}: зарегистрировано. Первый ответ до {detail_b}.",
    "kk": "{next_number}: тіркелді. Алғашқы жауап {detail_b}.",
    "scenario": "Уведомления · Обращения",
    "examples": [
      {
        "id": "default",
        "title": "Пример доставки",
        "ru": {
          "next_number": "З-26-00001",
          "detail_b": "Пример",
        },
        "kk": {
          "next_number": "З-26-00001",
          "detail_b": "Пример",
        },
        "buttons": [
          [
            {
              "id": "request",
            },
          ],
        ],
      },
    ],
    "buttons": [
      {
        "id": "request",
        "ru": "Открыть обращение",
        "kk": "Өтінішті ашу",
      },
    ],
  },
  {
    "key": "notices.requests_service_transition_request_3",
    "deprecated": true,
    "section": "notices",
    "title": "Состояние обращения изменилось → участнику",
    "description":
      "Состояние обращения изменилось → участнику. Полный текст уведомления на языке получателя.",
    "variables": [
      {
        "name": "row_number",
        "description": "Номер обращения или работы",
        "example": "З-26-00001",
      },
      {
        "name": "st_ru",
        "description": "Подпись состояния (ru)",
        "example": "В работе",
      },
      {
        "name": "st_kk",
        "description": "Подпись состояния (kk)",
        "example": "Жұмыста",
      },
    ],
    "ru": "{row_number}: {st_ru}. Подробности в карточке обращения.",
    "kk": "{row_number}: {st_kk}. Толығырақ өтініш карточкасында.",
    "scenario": "Уведомления · Обращения",
    "examples": [
      {
        "id": "default",
        "title": "Пример доставки",
        "ru": {
          "row_number": "З-26-00001",
          "st_ru": "В работе",
          "st_kk": "Жұмыста",
        },
        "kk": {
          "row_number": "З-26-00001",
          "st_ru": "В работе",
          "st_kk": "Жұмыста",
        },
        "buttons": [
          [
            {
              "id": "request",
            },
          ],
        ],
      },
    ],
    "buttons": [
      {
        "id": "request",
        "ru": "Открыть обращение",
        "kk": "Өтінішті ашу",
      },
    ],
  },
  {
    "key": "notices.requests_messages_add_message_1",
    "deprecated": true,
    "section": "notices",
    "title": "Новое сообщение → участнику обращения",
    "description":
      "Новое сообщение → участнику обращения. Полный текст уведомления на языке получателя.",
    "variables": [
      {
        "name": "row_number",
        "description": "Номер обращения или работы",
        "example": "З-26-00001",
      },
    ],
    "ru": "{row_number}: новое сообщение. Откройте карточку обращения.",
    "kk": "{row_number}: жаңа хабарлама. Өтініш карточкасын ашыңыз.",
    "scenario": "Уведомления · Обращения",
    "examples": [
      {
        "id": "default",
        "title": "Пример доставки",
        "ru": {
          "row_number": "З-26-00001",
        },
        "kk": {
          "row_number": "З-26-00001",
        },
        "buttons": [
          [
            {
              "id": "request",
            },
          ],
        ],
      },
    ],
    "buttons": [
      {
        "id": "request",
        "ru": "Открыть обращение",
        "kk": "Өтінішті ашу",
      },
    ],
  },
  {
    "key": "notices.request_staff_reply",
    "deprecated": true,
    "section": "notices",
    "title": "Ответ сотрудника → участнику обращения",
    "description": "Номер обращения, время по Алматы и текст ответа сотрудника.",
    "variables": [
      {
        "name": "row_number",
        "description": "Номер обращения",
        "example": "3-26-00028",
      },
      {
        "name": "sent_at",
        "description": "Дата и время ответа по Алматы",
        "example": "06.12.2026 23:08",
      },
      {
        "name": "reply_text",
        "description": "Текст ответа сотрудника",
        "example": "А что именно у вас случилось?",
      },
    ],
    "ru": "Ответ по вашему обращению {row_number}\n\"{sent_at} - {reply_text}\"",
    "kk": "{row_number} өтінішіңізге жауап\n\"{sent_at} - {reply_text}\"",
    "scenario": "Уведомления · Обращения",
    "examples": [
      {
        "id": "default",
        "title": "Пример доставки",
        "ru": {
          "row_number": "3-26-00028",
          "sent_at": "06.12.2026 23:08",
          "reply_text": "А что именно у вас случилось?",
        },
        "kk": {
          "row_number": "3-26-00028",
          "sent_at": "06.12.2026 23:08",
          "reply_text": "Нақты не болды?",
        },
        "buttons": [[{ "id": "request" }]],
      },
    ],
    "buttons": [
      {
        "id": "request",
        "ru": "Открыть обращение",
        "kk": "Өтінішті ашу",
      },
    ],
  },
  {
    "key": "notices.tasks_service_task_log_1",
    "section": "notices",
    "title": "Назначение снято → исполнителю",
    "description":
      "Назначение снято → исполнителю. Полный текст уведомления на языке получателя.",
    "variables": [
      {
        "name": "row_number",
        "description": "Номер обращения или работы",
        "example": "З-26-00001",
      },
    ],
    "ru": "Ваше назначение на задание {row_number} снято.",
    "kk": "{row_number} тапсырмасына тағайындауыңыз алынып тасталды.",
    "scenario": "Уведомления · Задания и работы",
    "examples": [
      {
        "id": "default",
        "title": "Пример доставки",
        "ru": {
          "row_number": "З-26-00001",
        },
        "kk": {
          "row_number": "З-26-00001",
        },
        "buttons": [
          [
            {
              "id": "task",
            },
          ],
        ],
      },
    ],
    "buttons": [
      {
        "id": "task",
        "ru": "Открыть задание",
        "kk": "Тапсырманы ашу",
      },
    ],
  },
  {
    "key": "notices.tasks_service_task_log_2",
    "section": "notices",
    "title": "Состояние задания → исполнителю",
    "description":
      "Состояние задания → исполнителю. Полный текст уведомления на языке получателя.",
    "variables": [
      {
        "name": "row_number",
        "description": "Номер обращения или работы",
        "example": "З-26-00001",
      },
      {
        "name": "state_ru",
        "description": "Подпись состояния (ru)",
        "example": "В работе",
      },
      {
        "name": "state_kk",
        "description": "Подпись состояния (kk)",
        "example": "Жұмыста",
      },
    ],
    "ru": "Задание {row_number}: {state_ru}. Откройте карточку задания.",
    "kk": "{row_number} тапсырма: {state_kk}. Тапсырма картасын ашыңыз.",
    "scenario": "Уведомления · Задания и работы",
    "examples": [
      {
        "id": "default",
        "title": "Пример доставки",
        "ru": {
          "row_number": "З-26-00001",
          "state_ru": "В работе",
          "state_kk": "Жұмыста",
        },
        "kk": {
          "row_number": "З-26-00001",
          "state_ru": "В работе",
          "state_kk": "Жұмыста",
        },
        "buttons": [
          [
            {
              "id": "task",
            },
          ],
        ],
      },
    ],
    "buttons": [
      {
        "id": "task",
        "ru": "Открыть задание",
        "kk": "Тапсырманы ашу",
      },
    ],
  },
  {
    "key": "notices.tasks_service_task_log_2_pause",
    "section": "notices",
    "title": "Запрос остановки → ответственному",
    "description":
      "Запрос остановки → ответственному. Полный текст уведомления на языке получателя.",
    "variables": [
      {
        "name": "row_number",
        "description": "Номер обращения или работы",
        "example": "З-26-00001",
      },
      {
        "name": "reason",
        "description": "Причина решения",
        "example": "Уточнить данные",
      },
    ],
    "ru":
      "Задание {row_number}: исполнитель запросил остановку: {reason}. Откройте карточку задания.",
    "kk":
      "{row_number} тапсырма: орындаушы тоқтату сұрады: {reason}. Тапсырма картасын ашыңыз.",
    "scenario": "Уведомления · Задания и работы",
    "examples": [
      {
        "id": "default",
        "title": "Пример доставки",
        "ru": {
          "row_number": "З-26-00001",
          "reason": "Уточнить данные",
        },
        "kk": {
          "row_number": "З-26-00001",
          "reason": "Уточнить данные",
        },
        "buttons": [
          [
            {
              "id": "task",
            },
          ],
        ],
      },
    ],
    "buttons": [
      {
        "id": "task",
        "ru": "Открыть задание",
        "kk": "Тапсырманы ашу",
      },
    ],
  },
  {
    "key": "notices.tasks_service_task_log_2_problem",
    "section": "notices",
    "title": "Найдена проблема → ответственному",
    "description":
      "Найдена проблема → ответственному. Полный текст уведомления на языке получателя.",
    "variables": [
      {
        "name": "row_number",
        "description": "Номер обращения или работы",
        "example": "З-26-00001",
      },
    ],
    "ru":
      "Задание {row_number}: исполнитель сообщил о найденной проблеме. Откройте карточку задания.",
    "kk":
      "{row_number} тапсырма: орындаушы табылған мәселе туралы хабарлады. Тапсырма картасын ашыңыз.",
    "scenario": "Уведомления · Задания и работы",
    "examples": [
      {
        "id": "default",
        "title": "Пример доставки",
        "ru": {
          "row_number": "З-26-00001",
        },
        "kk": {
          "row_number": "З-26-00001",
        },
        "buttons": [
          [
            {
              "id": "task",
            },
          ],
        ],
      },
    ],
    "buttons": [
      {
        "id": "task",
        "ru": "Открыть задание",
        "kk": "Тапсырманы ашу",
      },
    ],
  },
  {
    "key": "notices.tasks_common_work_log_1",
    "section": "notices",
    "title": "Общая работа: изменение состояния → жителю",
    "description":
      "Общая работа: изменение состояния → жителю. Полный текст уведомления на языке получателя.",
    "variables": [
      {
        "name": "request_number",
        "description": "Номер обращения или работы",
        "example": "З-26-00001",
      },
      {
        "name": "row_number",
        "description": "Номер обращения или работы",
        "example": "З-26-00001",
      },
      {
        "name": "detail_c",
        "description": "Данные события",
        "example": "Пример",
      },
      {
        "name": "detail_e",
        "description": "Данные события",
        "example": "Пример",
      },
    ],
    "ru":
      "Обращение {request_number}: общая работа {row_number} {detail_c}. Проверка вашего обращения остаётся отдельной.",
    "kk":
      "{request_number} өтінім: жалпы жұмыс {row_number} {detail_e}. Сіздің өтінішіңіздің тексерісі бөлек өтеді.",
    "scenario": "Уведомления · Задания и работы",
    "examples": [
      {
        "id": "default",
        "title": "Пример доставки",
        "ru": {
          "request_number": "З-26-00001",
          "row_number": "З-26-00001",
          "detail_c": "Пример",
          "detail_e": "Пример",
        },
        "kk": {
          "request_number": "З-26-00001",
          "row_number": "З-26-00001",
          "detail_c": "Пример",
          "detail_e": "Пример",
        },
        "buttons": [
          [
            {
              "id": "request",
            },
          ],
        ],
      },
    ],
    "buttons": [
      {
        "id": "request",
        "ru": "Открыть обращение",
        "kk": "Өтінішті ашу",
      },
    ],
  },
  {
    "key": "notices.tasks_common_work_log_1_unfinished",
    "section": "notices",
    "title": "Общая работа: остаются локальные задания → жителю",
    "description":
      "Общая работа: остаются локальные задания → жителю. Полный текст уведомления на языке получателя.",
    "variables": [
      {
        "name": "request_number",
        "description": "Номер обращения или работы",
        "example": "З-26-00001",
      },
      {
        "name": "row_number",
        "description": "Номер обращения или работы",
        "example": "З-26-00001",
      },
      {
        "name": "detail_c",
        "description": "Данные события",
        "example": "Пример",
      },
      {
        "name": "detail_e",
        "description": "Данные события",
        "example": "Пример",
      },
    ],
    "ru":
      "Обращение {request_number}: общая работа {row_number} {detail_c}. Остаются локальные задания; результат обращения пока не готов.",
    "kk":
      "{request_number} өтінім: жалпы жұмыс {row_number} {detail_e}. Жергілікті тапсырмалар бар; өтініштің нәтижесі әзірше дайын емес.",
    "scenario": "Уведомления · Задания и работы",
    "examples": [
      {
        "id": "default",
        "title": "Пример доставки",
        "ru": {
          "request_number": "З-26-00001",
          "row_number": "З-26-00001",
          "detail_c": "Пример",
          "detail_e": "Пример",
        },
        "kk": {
          "request_number": "З-26-00001",
          "row_number": "З-26-00001",
          "detail_c": "Пример",
          "detail_e": "Пример",
        },
        "buttons": [
          [
            {
              "id": "request",
            },
          ],
        ],
      },
    ],
    "buttons": [
      {
        "id": "request",
        "ru": "Открыть обращение",
        "kk": "Өтінішті ашу",
      },
    ],
  },
  {
    "key": "notices.tasks_common_work_log_1_ready",
    "section": "notices",
    "title": "Общая работа: результат готовится → жителю",
    "description":
      "Общая работа: результат готовится → жителю. Полный текст уведомления на языке получателя.",
    "variables": [
      {
        "name": "request_number",
        "description": "Номер обращения или работы",
        "example": "З-26-00001",
      },
      {
        "name": "row_number",
        "description": "Номер обращения или работы",
        "example": "З-26-00001",
      },
      {
        "name": "detail_c",
        "description": "Данные события",
        "example": "Пример",
      },
      {
        "name": "detail_e",
        "description": "Данные события",
        "example": "Пример",
      },
    ],
    "ru":
      "Обращение {request_number}: общая работа {row_number} {detail_c}. Администратор подготовит результат для вашего отдельного подтверждения.",
    "kk":
      "{request_number} өтінім: жалпы жұмыс {row_number} {detail_e}. Әкімші нәтижені сіздің жеке растауыңызға дайындайды.",
    "scenario": "Уведомления · Задания и работы",
    "examples": [
      {
        "id": "default",
        "title": "Пример доставки",
        "ru": {
          "request_number": "З-26-00001",
          "row_number": "З-26-00001",
          "detail_c": "Пример",
          "detail_e": "Пример",
        },
        "kk": {
          "request_number": "З-26-00001",
          "row_number": "З-26-00001",
          "detail_c": "Пример",
          "detail_e": "Пример",
        },
        "buttons": [
          [
            {
              "id": "request",
            },
          ],
        ],
      },
    ],
    "buttons": [
      {
        "id": "request",
        "ru": "Открыть обращение",
        "kk": "Өтінішті ашу",
      },
    ],
  },
  {
    "key": "notices.tasks_common_link_2",
    "section": "notices",
    "title": "Обращение включено в общую работу → жителю",
    "description":
      "Обращение включено в общую работу → жителю. Полный текст уведомления на языке получателя.",
    "variables": [
      {
        "name": "request_number",
        "description": "Номер обращения или работы",
        "example": "З-26-00001",
      },
      {
        "name": "work_number",
        "description": "Номер обращения или работы",
        "example": "З-26-00001",
      },
      {
        "name": "detail_d",
        "description": "Данные события",
        "example": "Пример",
      },
    ],
    "ru":
      "Обращение {request_number} включено в общую работу {work_number}. Срок: {detail_d}. Результат по вашему обращению подтвердят отдельно.",
    "kk":
      "{request_number} өтінім {work_number} жалпы жұмысына енгізілді. Мерзім: {detail_d}. Өтінішіңіздің нәтижесі бөлек расталады.",
    "scenario": "Уведомления · Задания и работы",
    "examples": [
      {
        "id": "default",
        "title": "Пример доставки",
        "ru": {
          "request_number": "З-26-00001",
          "work_number": "З-26-00001",
          "detail_d": "Пример",
        },
        "kk": {
          "request_number": "З-26-00001",
          "work_number": "З-26-00001",
          "detail_d": "Пример",
        },
        "buttons": [
          [
            {
              "id": "request",
            },
          ],
        ],
      },
    ],
    "buttons": [
      {
        "id": "request",
        "ru": "Открыть обращение",
        "kk": "Өтінішті ашу",
      },
    ],
  },
  {
    "key": "notices.tasks_common_link_2_plan",
    "section": "notices",
    "title": "Обращение включено в общую работу с планом → жителю",
    "description":
      "Обращение включено в общую работу с планом → жителю. Полный текст уведомления на языке получателя.",
    "variables": [
      {
        "name": "request_number",
        "description": "Номер обращения или работы",
        "example": "З-26-00001",
      },
      {
        "name": "work_number",
        "description": "Номер обращения или работы",
        "example": "З-26-00001",
      },
      {
        "name": "plan",
        "description": "План работы",
        "example": "Проверить оборудование",
      },
      {
        "name": "detail_d",
        "description": "Данные события",
        "example": "Пример",
      },
    ],
    "ru":
      "Обращение {request_number} включено в общую работу {work_number}. План: {plan}. Срок: {detail_d}. Результат по вашему обращению подтвердят отдельно.",
    "kk":
      "{request_number} өтінім {work_number} жалпы жұмысына енгізілді. Жоспар: {plan}. Мерзім: {detail_d}. Өтінішіңіздің нәтижесі бөлек расталады.",
    "scenario": "Уведомления · Задания и работы",
    "examples": [
      {
        "id": "default",
        "title": "Пример доставки",
        "ru": {
          "request_number": "З-26-00001",
          "work_number": "З-26-00001",
          "plan": "Проверить оборудование",
          "detail_d": "Пример",
        },
        "kk": {
          "request_number": "З-26-00001",
          "work_number": "З-26-00001",
          "plan": "Проверить оборудование",
          "detail_d": "Пример",
        },
        "buttons": [
          [
            {
              "id": "request",
            },
          ],
        ],
      },
    ],
    "buttons": [
      {
        "id": "request",
        "ru": "Открыть обращение",
        "kk": "Өтінішті ашу",
      },
    ],
  },
  {
    "key": "notices.tasks_common_unlink_common_request_3",
    "section": "notices",
    "title": "Обращение выведено из общей работы → жителю",
    "description":
      "Обращение выведено из общей работы → жителю. Полный текст уведомления на языке получателя.",
    "variables": [
      {
        "name": "request_number",
        "description": "Номер обращения или работы",
        "example": "З-26-00001",
      },
      {
        "name": "plan",
        "description": "План работы",
        "example": "Проверить оборудование",
      },
    ],
    "ru": "Обращение {request_number}: дальнейший план — {plan}.",
    "kk": "{request_number} өтінім: әрі қарайғы жоспар — {plan}.",
    "scenario": "Уведомления · Задания и работы",
    "examples": [
      {
        "id": "default",
        "title": "Пример доставки",
        "ru": {
          "request_number": "З-26-00001",
          "plan": "Проверить оборудование",
        },
        "kk": {
          "request_number": "З-26-00001",
          "plan": "Проверить оборудование",
        },
        "buttons": [
          [
            {
              "id": "request",
            },
          ],
        ],
      },
    ],
    "buttons": [
      {
        "id": "request",
        "ru": "Открыть обращение",
        "kk": "Өтінішті ашу",
      },
    ],
  },
  {
    "key": "notices.tasks_visits_propose_visit_1",
    "section": "notices",
    "title": "Предложен визит → жителю",
    "description":
      "Предложен визит → жителю. Полный текст уведомления на языке получателя.",
    "variables": [
      {
        "name": "detail_a",
        "description": "Данные события",
        "example": "Пример",
      },
    ],
    "ru":
      "<b>Предложено время визита</b>\n{detail_a}\nПодтвердите интервал в карточке обращения.",
    "kk": "<b>Келу уақыты ұсынылды</b>\n{detail_a}\nУақытты өтініш карточкасында растаңыз.",
    "scenario": "Уведомления · Задания и работы",
    "examples": [
      {
        "id": "default",
        "title": "Пример доставки",
        "ru": {
          "detail_a": "Пример",
        },
        "kk": {
          "detail_a": "Пример",
        },
        "buttons": [
          [
            {
              "id": "request",
            },
          ],
        ],
      },
    ],
    "buttons": [
      {
        "id": "request",
        "ru": "Открыть обращение",
        "kk": "Өтінішті ашу",
      },
    ],
  },
  {
    "key": "notices.tasks_visits_update_visit_2",
    "section": "notices",
    "title": "Нет доступа для визита → жителю",
    "description":
      "Нет доступа для визита → жителю. Полный текст уведомления на языке получателя.",
    "variables": [],
    "ru": "Исполнитель сообщил об отсутствии доступа. Согласуйте новый визит.",
    "kk":
      "Орындаушы қолжетімділік жоқ екенін хабарлады. Жаңа сапарды келістіріңіз.",
    "scenario": "Уведомления · Задания и работы",
    "examples": [
      {
        "id": "default",
        "title": "Пример доставки",
        "ru": {},
        "kk": {},
        "buttons": [
          [
            {
              "id": "request",
            },
          ],
        ],
      },
    ],
    "buttons": [
      {
        "id": "request",
        "ru": "Открыть обращение",
        "kk": "Өтінішті ашу",
      },
    ],
  },
  {
    "key": "notices.registry_service_mutate_registry_1",
    "section": "notices",
    "title": "Сменился собственник → бывшему участнику",
    "description":
      "Сменился собственник → бывшему участнику. Полный текст уведомления на языке получателя.",
    "variables": [],
    "ru": "Связь прекращена при смене собственника",
    "kk": "Меншік иесі ауысқанда байланыс тоқтатылды",
    "scenario": "Уведомления · Регистрация и доступ",
    "examples": [
      {
        "id": "default",
        "title": "Пример доставки",
        "ru": {},
        "kk": {},
      },
    ],
  },
  {
    "key": "notices.registry_service_mutate_registry_2",
    "section": "notices",
    "title": "Связь отозвана с причиной → жителю",
    "description":
      "Связь отозвана с причиной → жителю. Полный текст уведомления на языке получателя.",
    "variables": [
      {
        "name": "after_revoked_reason",
        "description": "Данные события",
        "example": "Пример",
      },
    ],
    "ru": "<b>Доступ к помещению отозван</b>\nДействующие доступы можно посмотреть в своём профиле.",
    "kk": "<b>Үй-жайға қолжетімділік кері қайтарылды</b>\nАғымдағы қолжетімділікті профиліңізден көре аласыз.",
    "scenario": "Уведомления · Регистрация и доступ",
    "buttons": [{ "id": "objects", "ru": "Мои помещения", "kk": "Менің үй-жайларым" }],
    "examples": [
      {
        "id": "default",
        "title": "Пример доставки",
        "ru": {
          "after_revoked_reason": "Пример",
        },
        "kk": {
          "after_revoked_reason": "Пример",
        },
      },
    ],
  },
  {
    "key": "notices.privacy_service_submit_privacy_request_1",
    "section": "notices",
    "title": "Запрос о персональных данных → администратору",
    "description":
      "Запрос о персональных данных → администратору. Полный текст уведомления на языке получателя.",
    "variables": [
      {
        "name": "detail_a",
        "description": "Данные события",
        "example": "Пример",
      },
      {
        "name": "actor_person_fullname",
        "description": "Имя участника",
        "example": "Иван Тестов",
      },
      {
        "name": "detail_c",
        "description": "Данные события",
        "example": "Пример",
      },
    ],
    "ru":
      "Запрос ({detail_a}): {actor_person_fullname}. Рассмотрите его в кабинете ОСИ.",
    "kk":
      "Сұрау ({detail_c}): {actor_person_fullname}. ОСИ кабинетінде қарастырыңыз.",
    "scenario": "Уведомления · Персональные данные",
    "examples": [
      {
        "id": "default",
        "title": "Пример доставки",
        "ru": {
          "detail_a": "Пример",
          "actor_person_fullname": "Иван Тестов",
          "detail_c": "Пример",
        },
        "kk": {
          "detail_a": "Пример",
          "actor_person_fullname": "Иван Тестов",
          "detail_c": "Пример",
        },
      },
    ],
  },
  {
    "key": "notices.publications_service_broadcast_publication_1",
    "section": "notices",
    "title": "Публикация → подписчику",
    "description":
      "Публикация → подписчику. Полный текст уведомления на языке получателя.",
    "variables": [
      { "name": "published_at", "description": "Дата публикации по Алматы", "example": "19.12.2026 15:00" },
      {
        "name": "row_title",
        "description": "Заголовок",
        "example": "Плановые работы",
      },
      {
        "name": "row_body",
        "description": "Содержимое публикации",
        "example": "Работы завершены",
      },
    ],
    "ru": "{row_title}\n{row_body}\n\nДата публикации: {published_at}",
    "kk": "{row_title}\n{row_body}\n\nЖарияланған күні: {published_at}",
    "scenario": "Уведомления · Публикации",
    "examples": [
      {
        "id": "default",
        "title": "Пример доставки",
        "ru": {
          "published_at": "19.12.2026 15:00",
          "row_title": "Плановые работы",
          "row_body": "Работы завершены",
        },
        "kk": {
          "published_at": "19.12.2026 15:00",
          "row_title": "Плановые работы",
          "row_body": "Работы завершены",
        },
      },
    ],
  },
  {
    "key": "notices.publications_service_broadcast_publication_1_pending",
    "section": "notices",
    "title": "Плановое отключение: восстановление ожидается → жителю",
    "description":
      "Плановое отключение: восстановление ожидается → жителю. Полный текст уведомления на языке получателя.",
    "variables": [
      { "name": "published_at", "description": "Дата публикации по Алматы", "example": "19.12.2026 15:00" },
      { "name": "buildings", "description": "Дома в охвате", "example": "12, 14" },
      {
        "name": "row_title",
        "description": "Заголовок",
        "example": "Плановые работы",
      },
      {
        "name": "row_body",
        "description": "Содержимое публикации",
        "example": "Работы завершены",
      },
      {
        "name": "interval",
        "description": "Интервал работ",
        "example": "18.10 10:00–12:00",
      },
    ],
    "ru":
      "<b>{row_title}</b>\nДома: {buildings}\nПлановый интервал: {interval}\n{row_body}\nВосстановление пока не подтверждено.\n\nДата публикации: {published_at}",
    "kk":
      "<b>{row_title}</b>\nҮйлер: {buildings}\nЖоспарланған уақыт: {interval}\n{row_body}\nҚалпына келтіру әлі расталмады.\n\nЖарияланған күні: {published_at}",
    "scenario": "Уведомления · Публикации",
    "examples": [
      {
        "id": "default",
        "title": "Пример доставки",
        "ru": {
          "published_at": "19.12.2026 15:00",
          "row_title": "Плановые работы",
          "buildings": "12, 14",
          "row_body": "Работы завершены",
          "interval": "18.10 10:00–12:00",
        },
        "kk": {
          "published_at": "19.12.2026 15:00",
          "row_title": "Плановые работы",
          "buildings": "12, 14",
          "row_body": "Работы завершены",
          "interval": "18.10 10:00–12:00",
        },
      },
    ],
  },
  {
    "key": "notices.publications_service_broadcast_publication_1_restored",
    "section": "notices",
    "title": "Плановое отключение: восстановлено → жителю",
    "description":
      "Плановое отключение: восстановлено → жителю. Полный текст уведомления на языке получателя.",
    "variables": [
      { "name": "published_at", "description": "Дата публикации по Алматы", "example": "19.12.2026 15:00" },
      { "name": "buildings", "description": "Дома в охвате", "example": "12, 14" },
      {
        "name": "row_title",
        "description": "Заголовок",
        "example": "Плановые работы",
      },
      {
        "name": "row_body",
        "description": "Содержимое публикации",
        "example": "Работы завершены",
      },
      {
        "name": "interval",
        "description": "Интервал работ",
        "example": "18.10 10:00–12:00",
      },
      {
        "name": "restored_at",
        "description": "Дата восстановления",
        "example": "18.10.2026 12:00",
      },
    ],
    "ru":
      "<b>Восстановление подтверждено</b>\nДома: {buildings}\n{row_title}\nФактическое время: {restored_at}\n{row_body}\n\nДата публикации: {published_at}",
    "kk":
      "<b>Қалпына келтіру расталды</b>\nҮйлер: {buildings}\n{row_title}\nНақты уақыт: {restored_at}\n{row_body}\n\nЖарияланған күні: {published_at}",
    "scenario": "Уведомления · Публикации",
    "examples": [
      {
        "id": "default",
        "title": "Пример доставки",
        "ru": {
          "published_at": "19.12.2026 15:00",
          "row_title": "Плановые работы",
          "buildings": "12, 14",
          "row_body": "Работы завершены",
          "interval": "18.10 10:00–12:00",
          "restored_at": "18.10.2026 12:00",
        },
        "kk": {
          "published_at": "19.12.2026 15:00",
          "row_title": "Плановые работы",
          "buildings": "12, 14",
          "row_body": "Работы завершены",
          "interval": "18.10 10:00–12:00",
          "restored_at": "18.10.2026 12:00",
        },
      },
    ],
  },
  {
    "key": "notices.locales_notifications_author_reminder_1",
    "section": "notices",
    "title": "Напоминание подтвердить результат → автору",
    "description":
      "Напоминание подтвердить результат → автору. Полный текст уведомления на языке получателя.",
    "variables": [
      {
        "name": "number",
        "description": "Номер обращения или работы",
        "example": "З-26-00001",
      },
    ],
    "ru": "{number}: подтвердите результат или верните на доработку.",
    "kk": "{number}: нәтижені растаңыз немесе түзетуге қайтарыңыз.",
    "scenario": "Уведомления · Обращения",
    "examples": [
      {
        "id": "default",
        "title": "Пример доставки",
        "ru": {
          "number": "З-26-00001",
        },
        "kk": {
          "number": "З-26-00001",
        },
        "buttons": [
          [
            {
              "id": "request",
            },
          ],
        ],
      },
    ],
    "buttons": [
      {
        "id": "request",
        "ru": "Открыть обращение",
        "kk": "Өтінішті ашу",
      },
    ],
  },
  {
    "key": "notices.locales_notifications_admin_check_2",
    "section": "notices",
    "title": "Нет ответа на результат → администратору",
    "description":
      "Нет ответа на результат → администратору. Полный текст уведомления на языке получателя.",
    "variables": [
      {
        "name": "number",
        "description": "Номер обращения или работы",
        "example": "З-26-00001",
      },
    ],
    "ru": "{number}: автор не ответил, требуется проверка администратора.",
    "kk": "{number}: автор жауап бермеді, әкімшінің тексеруі қажет.",
    "scenario": "Уведомления · Обращения",
    "examples": [
      {
        "id": "default",
        "title": "Пример доставки",
        "ru": {
          "number": "З-26-00001",
        },
        "kk": {
          "number": "З-26-00001",
        },
        "buttons": [
          [
            {
              "id": "request",
            },
          ],
        ],
      },
    ],
    "buttons": [
      {
        "id": "request",
        "ru": "Открыть обращение",
        "kk": "Өтінішті ашу",
      },
    ],
  },
  {
    "key": "notices.locales_notifications_delivery_failed_3",
    "section": "notices",
    "title": "Уведомление не доставлено → администратору",
    "description":
      "Уведомление не доставлено → администратору. Полный текст уведомления на языке получателя.",
    "variables": [
      {
        "name": "number",
        "description": "Номер обращения или работы",
        "example": "З-26-00001",
      },
    ],
    "ru":
      "{number}: важное уведомление не доставлено. Свяжитесь с жителем по телефону.",
    "kk": "{number}: маңызды хабарлама жеткізілмеді, тұрғынға қоңырау шалыңыз.",
    "scenario": "Уведомления · Обращения",
    "examples": [
      {
        "id": "default",
        "title": "Пример доставки",
        "ru": {
          "number": "З-26-00001",
        },
        "kk": {
          "number": "З-26-00001",
        },
        "buttons": [
          [
            {
              "id": "request",
            },
          ],
        ],
      },
    ],
    "buttons": [
      {
        "id": "request",
        "ru": "Открыть обращение",
        "kk": "Өтінішті ашу",
      },
    ],
  },
  {
    "key": "notices.locales_notifications_first_response_overdue_4",
    "section": "notices",
    "title": "Первый ответ просрочен → ответственному",
    "description":
      "Первый ответ просрочен → ответственному. Полный текст уведомления на языке получателя.",
    "variables": [
      {
        "name": "number",
        "description": "Номер обращения или работы",
        "example": "З-26-00001",
      },
    ],
    "ru": "{number}: истёк срок первого ответа.",
    "kk": "{number}: алғашқы жауап мерзімі өтті.",
    "scenario": "Уведомления · Обращения",
    "examples": [
      {
        "id": "default",
        "title": "Пример доставки",
        "ru": {
          "number": "З-26-00001",
        },
        "kk": {
          "number": "З-26-00001",
        },
        "buttons": [
          [
            {
              "id": "request",
            },
          ],
        ],
      },
    ],
    "buttons": [
      {
        "id": "request",
        "ru": "Открыть обращение",
        "kk": "Өтінішті ашу",
      },
    ],
  },
  {
    "key": "notices.locales_notifications_next_action_reminder_5",
    "section": "notices",
    "title": "Наступило следующее действие → ответственному",
    "description":
      "Наступило следующее действие → ответственному. Полный текст уведомления на языке получателя.",
    "variables": [
      {
        "name": "number",
        "description": "Номер обращения или работы",
        "example": "З-26-00001",
      },
    ],
    "ru": "{number}: наступила дата следующего действия.",
    "kk": "{number}: келесі әрекет күні келді.",
    "scenario": "Уведомления · Обращения",
    "examples": [
      {
        "id": "default",
        "title": "Пример доставки",
        "ru": {
          "number": "З-26-00001",
        },
        "kk": {
          "number": "З-26-00001",
        },
        "buttons": [
          [
            {
              "id": "request",
            },
          ],
        ],
      },
    ],
    "buttons": [
      {
        "id": "request",
        "ru": "Открыть обращение",
        "kk": "Өтінішті ашу",
      },
    ],
  },
  {
    "key": "notices.requests_service_create_request_101",
    "deprecated": true,
    "section": "notices",
    "title": "Новое обращение → администратору",
    "description":
      "Новое обращение → администратору. Полный текст уведомления на языке получателя.",
    "variables": [
      {
        "name": "next_number",
        "description": "Номер обращения или работы",
        "example": "З-26-00001",
      },
    ],
    "ru": "{next_number}: новое обращение",
    "kk": "{next_number}: жаңа өтініш",
    "scenario": "Уведомления · Обращения",
    "examples": [
      {
        "id": "default",
        "title": "Пример доставки",
        "ru": {
          "next_number": "З-26-00001",
        },
        "kk": {
          "next_number": "З-26-00001",
        },
        "buttons": [
          [
            {
              "id": "request",
            },
          ],
        ],
      },
    ],
    "buttons": [
      {
        "id": "request",
        "ru": "Открыть обращение",
        "kk": "Өтінішті ашу",
      },
    ],
  },
  {
    "key": "notices.requests_service_transition_request_102",
    "deprecated": true,
    "section": "notices",
    "title": "Отправлен черновик → администратору",
    "description":
      "Отправлен черновик → администратору. Полный текст уведомления на языке получателя.",
    "variables": [
      {
        "name": "next_number",
        "description": "Номер обращения или работы",
        "example": "З-26-00001",
      },
    ],
    "ru": "{next_number}: новое обращение",
    "kk": "{next_number}: жаңа өтініш",
    "scenario": "Уведомления · Обращения",
    "examples": [
      {
        "id": "default",
        "title": "Пример доставки",
        "ru": {
          "next_number": "З-26-00001",
        },
        "kk": {
          "next_number": "З-26-00001",
        },
        "buttons": [
          [
            {
              "id": "request",
            },
          ],
        ],
      },
    ],
    "buttons": [
      {
        "id": "request",
        "ru": "Открыть обращение",
        "kk": "Өтінішті ашу",
      },
    ],
  },
  {
    "key": "notices.requests_service_transition_request_103",
    "deprecated": true,
    "section": "notices",
    "title": "Состояние обращения → администратору",
    "description":
      "Состояние обращения → администратору. Полный текст уведомления на языке получателя.",
    "variables": [
      {
        "name": "row_number",
        "description": "Номер обращения или работы",
        "example": "З-26-00001",
      },
      {
        "name": "st_ru",
        "description": "Подпись состояния (ru)",
        "example": "В работе",
      },
      {
        "name": "st_kk",
        "description": "Подпись состояния (kk)",
        "example": "Жұмыста",
      },
    ],
    "ru": "{row_number}: {st_ru}",
    "kk": "{row_number}: {st_kk}",
    "scenario": "Уведомления · Обращения",
    "examples": [
      {
        "id": "default",
        "title": "Пример доставки",
        "ru": {
          "row_number": "З-26-00001",
          "st_ru": "В работе",
          "st_kk": "Жұмыста",
        },
        "kk": {
          "row_number": "З-26-00001",
          "st_ru": "В работе",
          "st_kk": "Жұмыста",
        },
        "buttons": [
          [
            {
              "id": "request",
            },
          ],
        ],
      },
    ],
    "buttons": [
      {
        "id": "request",
        "ru": "Открыть обращение",
        "kk": "Өтінішті ашу",
      },
    ],
  },
  {
    "key": "notices.requests_messages_add_message_101",
    "deprecated": true,
    "section": "notices",
    "title": "Сообщение в обращении → администратору",
    "description":
      "Сообщение в обращении → администратору. Полный текст уведомления на языке получателя.",
    "variables": [
      {
        "name": "row_number",
        "description": "Номер обращения или работы",
        "example": "З-26-00001",
      },
    ],
    "ru": "{row_number}: новое сообщение",
    "kk": "{row_number}: жаңа хабарлама",
    "scenario": "Уведомления · Обращения",
    "examples": [
      {
        "id": "default",
        "title": "Пример доставки",
        "ru": {
          "row_number": "З-26-00001",
        },
        "kk": {
          "row_number": "З-26-00001",
        },
        "buttons": [
          [
            {
              "id": "request",
            },
          ],
        ],
      },
    ],
    "buttons": [
      {
        "id": "request",
        "ru": "Открыть обращение",
        "kk": "Өтінішті ашу",
      },
    ],
  },
  {
    "key": "notices.requests_messages_rate_request_102",
    "section": "notices",
    "title": "Низкая оценка → администратору",
    "description":
      "Низкая оценка → администратору. Полный текст уведомления на языке получателя.",
    "variables": [
      {
        "name": "row_number",
        "description": "Номер обращения или работы",
        "example": "З-26-00001",
      },
    ],
    "ru": "{row_number}: низкая оценка",
    "kk": "{row_number}: төмен баға",
    "scenario": "Уведомления · Обращения",
    "examples": [
      {
        "id": "default",
        "title": "Пример доставки",
        "ru": {
          "row_number": "З-26-00001",
        },
        "kk": {
          "row_number": "З-26-00001",
        },
        "buttons": [
          [
            {
              "id": "request",
            },
          ],
        ],
      },
    ],
    "buttons": [
      {
        "id": "request",
        "ru": "Открыть обращение",
        "kk": "Өтінішті ашу",
      },
    ],
  },
  {
    "key": "notices.tasks_timing_sweep_task_timers_101",
    "section": "notices",
    "title": "Задание не принято вовремя → ответственному",
    "description":
      "Задание не принято вовремя → ответственному. Полный текст уведомления на языке получателя.",
    "variables": [
      {
        "name": "detail_a",
        "description": "Данные события",
        "example": "Пример",
      },
    ],
    "ru":
      "Задание {detail_a} не принято исполнителем. Требуется проверить назначение.",
    "kk":
      "{detail_a}: орындаушы тапсырманы қабылдамады. Тағайындауды тексеру қажет.",
    "scenario": "Уведомления · Задания и работы",
    "examples": [
      {
        "id": "default",
        "title": "Пример доставки",
        "ru": {
          "detail_a": "Пример",
        },
        "kk": {
          "detail_a": "Пример",
        },
        "buttons": [
          [
            {
              "id": "task",
            },
          ],
        ],
      },
    ],
    "buttons": [
      {
        "id": "task",
        "ru": "Открыть задание",
        "kk": "Тапсырманы ашу",
      },
    ],
  },
  {
    "key": "notices.tasks_timing_sweep_task_timers_102",
    "section": "notices",
    "title": "Срок задания истёк → ответственному",
    "description":
      "Срок задания истёк → ответственному. Полный текст уведомления на языке получателя.",
    "variables": [
      {
        "name": "task_number",
        "description": "Номер обращения или работы",
        "example": "З-26-00001",
      },
    ],
    "ru": "Задание {task_number}: срок выполнения истёк.",
    "kk": "{task_number}: орындау мерзімі өтті.",
    "scenario": "Уведомления · Задания и работы",
    "examples": [
      {
        "id": "default",
        "title": "Пример доставки",
        "ru": {
          "task_number": "З-26-00001",
        },
        "kk": {
          "task_number": "З-26-00001",
        },
        "buttons": [
          [
            {
              "id": "task",
            },
          ],
        ],
      },
    ],
    "buttons": [
      {
        "id": "task",
        "ru": "Открыть задание",
        "kk": "Тапсырманы ашу",
      },
    ],
  },
  {
    "key": "notices.tasks_timing_sweep_task_timers_103",
    "section": "notices",
    "title": "Следующее действие по заданию → ответственному",
    "description":
      "Следующее действие по заданию → ответственному. Полный текст уведомления на языке получателя.",
    "variables": [
      {
        "name": "task_number",
        "description": "Номер обращения или работы",
        "example": "З-26-00001",
      },
    ],
    "ru": "Задание {task_number}: наступила дата следующего действия.",
    "kk": "{task_number}: келесі әрекет күні келді.",
    "scenario": "Уведомления · Задания и работы",
    "examples": [
      {
        "id": "default",
        "title": "Пример доставки",
        "ru": {
          "task_number": "З-26-00001",
        },
        "kk": {
          "task_number": "З-26-00001",
        },
        "buttons": [
          [
            {
              "id": "task",
            },
          ],
        ],
      },
    ],
    "buttons": [
      {
        "id": "task",
        "ru": "Открыть задание",
        "kk": "Тапсырманы ашу",
      },
    ],
  },
  {
    "key": "notices.tasks_schedule_process_scheduled_jobs_101",
    "section": "notices",
    "title": "Регулярное задание создано → ответственному",
    "description":
      "Регулярное задание создано → ответственному. Полный текст уведомления на языке получателя.",
    "variables": [
      {
        "name": "detail_a",
        "description": "Данные события",
        "example": "Пример",
      },
    ],
    "ru": "Создано регулярное задание {detail_a}.",
    "kk": "{detail_a}: жоспарлы тапсырма жасалды.",
    "scenario": "Уведомления · Задания и работы",
    "examples": [
      {
        "id": "default",
        "title": "Пример доставки",
        "ru": {
          "detail_a": "Пример",
        },
        "kk": {
          "detail_a": "Пример",
        },
        "buttons": [
          [
            {
              "id": "task",
            },
          ],
        ],
      },
    ],
    "buttons": [
      {
        "id": "task",
        "ru": "Открыть задание",
        "kk": "Тапсырманы ашу",
      },
    ],
  },
  {
    "key": "notices.bot_request-files_process_request_uploads_101",
    "section": "notices",
    "title": "Файл сохранён → отправителю",
    "description":
      "Файл сохранён → отправителю. Полный текст уведомления на языке получателя.",
    "variables": [],
    "ru": "Файл сохранён",
    "kk": "Файл сақталды",
    "scenario": "Уведомления · Обращения",
    "examples": [
      {
        "id": "default",
        "title": "Пример доставки",
        "ru": {},
        "kk": {},
      },
    ],
  },
  {
    "key": "notices.bot_request-files_process_request_uploads_102",
    "section": "notices",
    "title": "Файл не сохранён → отправителю",
    "description":
      "Файл не сохранён → отправителю. Полный текст уведомления на языке получателя.",
    "variables": [],
    "ru":
      "Файл не сохранён: повторите загрузку или выберите другой файл. Текст обращения сохранён.",
    "kk":
      "Файл сақталмады: қайта жүктеңіз немесе басқа файлды таңдаңыз. Өтініш мәтіні сақталды.",
    "buttons": [
      {
        "id": "menu",
        "ru": "В главное меню",
        "kk": "Басты мәзірге",
      },
    ],
    "scenario": "Уведомления · Обращения",
    "examples": [
      {
        "id": "default",
        "title": "Пример доставки",
        "ru": {},
        "kk": {},
        "buttons": [[
          {
            "id": "menu",
          },
        ]],
      },
    ],
  },
  {
    "key": "notices.bot_request-files_process_request_uploads_103",
    "section": "notices",
    "title": "Файл принят → отправителю (мастер)",
    "description":
      "Единственное подтверждение принятого файла в мастере нового обращения: реплика приходит из джобы после переноса в Storage, шаг мастера молчит.",
    "variables": [],
    "ru":
      "Ваш файл принят. Можно прикрепить ещё файл или нажать «Сохранить запрос».",
    "kk":
      "Файлыңыз қабылданды. Тағы бір файл жібере аласыз немесе «Өтінішті сақтау» түймесін басыңыз.",
    "buttons": [
      {
        "id": "save",
        "ru": "Сохранить запрос",
        "kk": "Өтінішті сақтау",
      },
      {
        "id": "menu",
        "ru": "В главное меню",
        "kk": "Басты мәзірге",
      },
    ],
    "scenario": "Уведомления · Обращения",
    "examples": [
      {
        "id": "default",
        "title": "Пример доставки",
        "ru": {},
        "kk": {},
        "buttons": [[
          {
            "id": "save",
          },
          {
            "id": "menu",
          },
        ]],
      },
    ],
  },
  {
    "key": "notices.bot_request-files_process_request_uploads_104",
    "section": "notices",
    "title": "Файлы альбома приняты → отправителю (мастер)",
    "description":
      "Сводная реплика альбома в мастере: одна на группу после загрузки всех файлов, count — число сохранённых файлов.",
    "variables": [
      {
        "name": "count",
        "description": "Сколько файлов принято",
        "example": "3",
      },
    ],
    "ru":
      "Принято файлов: {count}. Можно прикрепить ещё файл или нажать «Сохранить запрос».",
    "kk":
      "Қабылданған файлдар: {count}. Тағы бір файл жібере аласыз немесе «Өтінішті сақтау» түймесін басыңыз.",
    "buttons": [
      {
        "id": "save",
        "ru": "Сохранить запрос",
        "kk": "Өтінішті сақтау",
      },
      {
        "id": "menu",
        "ru": "В главное меню",
        "kk": "Басты мәзірге",
      },
    ],
    "scenario": "Уведомления · Обращения",
    "examples": [
      {
        "id": "default",
        "title": "Пример доставки",
        "ru": {
          "count": "3",
        },
        "kk": {
          "count": "3",
        },
        "buttons": [[
          {
            "id": "save",
          },
          {
            "id": "menu",
          },
        ]],
      },
    ],
  },
  {
    "key": "notices.bot_request-files_process_request_uploads_105",
    "section": "notices",
    "title": "Часть файлов альбома не сохранилась → отправителю (мастер)",
    "description":
      "Сводная реплика альбома с частичным сбоем в мастере нового обращения; count из total — перечень несохранённых не раскрывается.",
    "variables": [
      {
        "name": "count",
        "description": "Сколько файлов принято",
        "example": "2",
      },
      {
        "name": "total",
        "description": "Сколько файлов было в альбоме",
        "example": "3",
      },
    ],
    "ru":
      "Принято файлов: {count} из {total}. Не сохранившиеся файлы отправьте ещё раз или нажмите «Сохранить запрос».",
    "kk":
      "Қабылданған файлдар: {count} барлығы {total}-ден. Сақталмаған файлдарды қайта жіберіңіз немесе «Өтінішті сақтау» түймесін басыңыз.",
    "buttons": [
      {
        "id": "save",
        "ru": "Сохранить запрос",
        "kk": "Өтінішті сақтау",
      },
      {
        "id": "menu",
        "ru": "В главное меню",
        "kk": "Басты мәзірге",
      },
    ],
    "scenario": "Уведомления · Обращения",
    "examples": [
      {
        "id": "default",
        "title": "Пример доставки",
        "ru": {
          "count": "2",
          "total": "3",
        },
        "kk": {
          "count": "2",
          "total": "3",
        },
        "buttons": [[
          {
            "id": "save",
          },
          {
            "id": "menu",
          },
        ]],
      },
    ],
  },
  {
    "key": "notices.incidents_duty_notify_signal_101",
    "section": "notices",
    "title": "Новый срочный сигнал → дежурному",
    "description":
      "Новый срочный сигнал → дежурному. Полный текст уведомления на языке получателя.",
    "variables": [
      {
        "name": "s_id",
        "description": "Идентификатор события",
        "example": "00000000-0000-0000-0000-000000000001",
      },
    ],
    "ru":
      "Возможная авария {s_id}. Требуется явное принятие текущим ответственным.",
    "kk": "Ықтимал апат {s_id}. Қазіргі жауапты тұлғаның қабылдауы қажет.",
    "scenario": "Уведомления · Аварии",
    "examples": [
      {
        "id": "default",
        "title": "Пример доставки",
        "ru": {
          "s_id": "00000000-0000-0000-0000-000000000001",
        },
        "kk": {
          "s_id": "00000000-0000-0000-0000-000000000001",
        },
      },
    ],
  },
  {
    "key": "notices.incidents_jobs_sweep_emergencies_101_invalid",
    "section": "notices",
    "title": "Сигнал не принят, назначение недействительно → администратору",
    "description":
      "Сигнал не принят, назначение недействительно → администратору. Полный текст уведомления на языке получателя.",
    "variables": [
      {
        "name": "s_id",
        "description": "Идентификатор события",
        "example": "00000000-0000-0000-0000-000000000001",
      },
    ],
    "ru":
      "Возможная авария {s_id}: нет принятия. Ответственность передана администратору; назначение недействительно, требуется замена.",
    "kk":
      "Ықтимал апат {s_id}: қабылданбады. Жауапкершілік әкімшіге берілді; жаңа жауаптыны тағайындау қажет.",
    "scenario": "Уведомления · Аварии",
    "examples": [
      {
        "id": "default",
        "title": "Пример доставки",
        "ru": {
          "s_id": "00000000-0000-0000-0000-000000000001",
        },
        "kk": {
          "s_id": "00000000-0000-0000-0000-000000000001",
        },
      },
    ],
  },
  {
    "key": "notices.incidents_jobs_sweep_emergencies_101",
    "section": "notices",
    "title": "Сигнал не принят → администратору",
    "description":
      "Сигнал не принят → администратору. Полный текст уведомления на языке получателя.",
    "variables": [
      {
        "name": "s_id",
        "description": "Идентификатор события",
        "example": "00000000-0000-0000-0000-000000000001",
      },
    ],
    "ru":
      "Возможная авария {s_id}: нет принятия. Ответственность передана администратору.",
    "kk": "Ықтимал апат {s_id}: қабылданбады. Жауапкершілік әкімшіге берілді.",
    "scenario": "Уведомления · Аварии",
    "examples": [
      {
        "id": "default",
        "title": "Пример доставки",
        "ru": {
          "s_id": "00000000-0000-0000-0000-000000000001",
        },
        "kk": {
          "s_id": "00000000-0000-0000-0000-000000000001",
        },
      },
    ],
  },
  {
    "key": "notices.incidents_jobs_sweep_emergencies_101_reserve_invalid",
    "section": "notices",
    "title":
      "Сигнал не принят, назначение недействительно → резервному дежурному",
    "description":
      "Сигнал не принят, назначение недействительно → резервному дежурному. Полный текст уведомления на языке получателя.",
    "variables": [
      {
        "name": "s_id",
        "description": "Идентификатор события",
        "example": "00000000-0000-0000-0000-000000000001",
      },
    ],
    "ru":
      "Возможная авария {s_id}: нет принятия. Ответственность передана резервному дежурному; назначение недействительно, требуется замена.",
    "kk":
      "Ықтимал апат {s_id}: қабылданбады. Жауапкершілік резервтік кезекшіге берілді; жаңа жауаптыны тағайындау қажет.",
    "scenario": "Уведомления · Аварии",
    "examples": [
      {
        "id": "default",
        "title": "Пример доставки",
        "ru": {
          "s_id": "00000000-0000-0000-0000-000000000001",
        },
        "kk": {
          "s_id": "00000000-0000-0000-0000-000000000001",
        },
      },
    ],
  },
  {
    "key": "notices.incidents_jobs_sweep_emergencies_101_reserve",
    "section": "notices",
    "title": "Сигнал не принят → резервному дежурному",
    "description":
      "Сигнал не принят → резервному дежурному. Полный текст уведомления на языке получателя.",
    "variables": [
      {
        "name": "s_id",
        "description": "Идентификатор события",
        "example": "00000000-0000-0000-0000-000000000001",
      },
    ],
    "ru":
      "Возможная авария {s_id}: нет принятия. Ответственность передана резервному дежурному.",
    "kk":
      "Ықтимал апат {s_id}: қабылданбады. Жауапкершілік резервтік кезекшіге берілді.",
    "scenario": "Уведомления · Аварии",
    "examples": [
      {
        "id": "default",
        "title": "Пример доставки",
        "ru": {
          "s_id": "00000000-0000-0000-0000-000000000001",
        },
        "kk": {
          "s_id": "00000000-0000-0000-0000-000000000001",
        },
      },
    ],
  },
  {
    "key": "notices.incidents_jobs_sweep_emergencies_102",
    "section": "notices",
    "title": "Пропущено обновление аварии → ответственному",
    "description":
      "Пропущено обновление аварии → ответственному. Полный текст уведомления на языке получателя.",
    "variables": [
      {
        "name": "row_id",
        "description": "Идентификатор события",
        "example": "00000000-0000-0000-0000-000000000001",
      },
    ],
    "ru":
      "Авария {row_id}: пропущено обещанное обновление. Опубликуйте актуальные сведения.",
    "kk":
      "Апат {row_id}: жоспарланған жаңарту кешіктірілді. Өзекті ақпаратты жариялаңыз.",
    "scenario": "Уведомления · Аварии",
    "examples": [
      {
        "id": "default",
        "title": "Пример доставки",
        "ru": {
          "row_id": "00000000-0000-0000-0000-000000000001",
        },
        "kk": {
          "row_id": "00000000-0000-0000-0000-000000000001",
        },
      },
    ],
  },
  {
    "key": "notices.incidents_jobs_sweep_emergencies_103",
    "section": "notices",
    "title": "Повторно пропущено обновление аварии → администратору",
    "description":
      "Повторно пропущено обновление аварии → администратору. Полный текст уведомления на языке получателя.",
    "variables": [
      {
        "name": "row_id",
        "description": "Идентификатор события",
        "example": "00000000-0000-0000-0000-000000000001",
      },
    ],
    "ru":
      "Авария {row_id}: ответственный не обновил сведения. Требуется вмешательство.",
    "kk": "Апат {row_id}: жауапты ақпаратты жаңартпады. Араласу қажет.",
    "scenario": "Уведомления · Аварии",
    "examples": [
      {
        "id": "default",
        "title": "Пример доставки",
        "ru": {
          "row_id": "00000000-0000-0000-0000-000000000001",
        },
        "kk": {
          "row_id": "00000000-0000-0000-0000-000000000001",
        },
      },
    ],
  },
  {
    "key": "notices.incidents_failures_emergency_delivery_failure_101",
    "section": "notices",
    "title": "Аварийное уведомление не доставлено → ответственному",
    "description":
      "Аварийное уведомление не доставлено → ответственному. Полный текст уведомления на языке получателя.",
    "variables": [],
    "ru":
      "Важное аварийное уведомление не доставлено. Проверьте журнал доставки и свяжитесь с ответственным или жителем.",
    "kk":
      "Маңызды апат хабарламасы жеткізілмеді. Жеткізу журналын тексеріп, жауапты тұлғамен немесе тұрғынмен байланысыңыз.",
    "scenario": "Уведомления · Аварии",
    "examples": [
      {
        "id": "default",
        "title": "Пример доставки",
        "ru": {},
        "kk": {},
      },
    ],
  },
  {
    "key": "notices.incidents_service_broadcast_incident_101",
    "section": "notices",
    "title": "Авария → жителю",
    "description":
      "Авария → жителю. Полный текст уведомления на языке получателя.",
    "variables": [
      { "name": "buildings", "description": "Дома в охвате", "example": "12, 14" },
      {
        "name": "row_number",
        "description": "Номер обращения или работы",
        "example": "З-26-00001",
      },
      {
        "name": "row_title",
        "description": "Заголовок",
        "example": "Плановые работы",
      },
      {
        "name": "row_public_text",
        "description": "Опубликованный текст инцидента",
        "example": "Проверяем причину",
      },
      {
        "name": "row_service",
        "description": "Услуга",
        "example": "Вода",
      },
      {
        "name": "row_forecast",
        "description": "Прогноз",
        "example": "До 18:00",
      },
    ],
    "ru":
      "<b>Оповещение {row_number} · {row_title}</b>\nДома: {buildings}\n{row_public_text}\nУслуга: {row_service}\nПрогноз: {row_forecast}",
    "kk":
      "<b>Ескерту {row_number} · {row_title}</b>\nҮйлер: {buildings}\n{row_public_text}\nҚызмет: {row_service}\nБолжам: {row_forecast}",
    "scenario": "Уведомления · Аварии",
    "examples": [
      {
        "id": "default",
        "title": "Пример доставки",
        "ru": {
          "row_number": "З-26-00001",
          "row_title": "Плановые работы",
          "buildings": "12, 14",
          "row_public_text": "Проверяем причину",
          "row_service": "Вода",
          "row_forecast": "До 18:00",
        },
        "kk": {
          "row_number": "З-26-00001",
          "row_title": "Плановые работы",
          "buildings": "12, 14",
          "row_public_text": "Проверяем причину",
          "row_service": "Вода",
          "row_forecast": "До 18:00",
        },
      },
    ],
  },
  {
    "key": "notices.incidents_service_broadcast_incident_101_restrictions",
    "section": "notices",
    "title": "Авария с ограничениями → жителю",
    "description":
      "Авария с ограничениями → жителю. Полный текст уведомления на языке получателя.",
    "variables": [
      { "name": "buildings", "description": "Дома в охвате", "example": "12, 14" },
      {
        "name": "row_number",
        "description": "Номер обращения или работы",
        "example": "З-26-00001",
      },
      {
        "name": "row_title",
        "description": "Заголовок",
        "example": "Плановые работы",
      },
      {
        "name": "row_public_text",
        "description": "Опубликованный текст инцидента",
        "example": "Проверяем причину",
      },
      {
        "name": "row_service",
        "description": "Услуга",
        "example": "Вода",
      },
      {
        "name": "row_forecast",
        "description": "Прогноз",
        "example": "До 18:00",
      },
      {
        "name": "restrictions",
        "description": "Ограничения",
        "example": "Не пользоваться лифтом",
      },
    ],
    "ru":
      "<b>Оповещение {row_number} · {row_title}</b>\nДома: {buildings}\n{row_public_text}\nУслуга: {row_service}\nПрогноз: {row_forecast}\nОграничения: {restrictions}",
    "kk":
      "<b>Ескерту {row_number} · {row_title}</b>\nҮйлер: {buildings}\n{row_public_text}\nҚызмет: {row_service}\nБолжам: {row_forecast}\nШектеулер: {restrictions}",
    "scenario": "Уведомления · Аварии",
    "examples": [
      {
        "id": "default",
        "title": "Пример доставки",
        "ru": {
          "row_number": "З-26-00001",
          "row_title": "Плановые работы",
          "buildings": "12, 14",
          "row_public_text": "Проверяем причину",
          "row_service": "Вода",
          "row_forecast": "До 18:00",
          "restrictions": "Не пользоваться лифтом",
        },
        "kk": {
          "row_number": "З-26-00001",
          "row_title": "Плановые работы",
          "buildings": "12, 14",
          "row_public_text": "Проверяем причину",
          "row_service": "Вода",
          "row_forecast": "До 18:00",
          "restrictions": "Не пользоваться лифтом",
        },
      },
    ],
  },
  {
    "key": "notices.incidents_service_broadcast_incident_101_next",
    "section": "notices",
    "title": "Авария со сроком обновления → жителю",
    "description":
      "Авария со сроком обновления → жителю. Полный текст уведомления на языке получателя.",
    "variables": [
      { "name": "buildings", "description": "Дома в охвате", "example": "12, 14" },
      {
        "name": "row_number",
        "description": "Номер обращения или работы",
        "example": "З-26-00001",
      },
      {
        "name": "row_title",
        "description": "Заголовок",
        "example": "Плановые работы",
      },
      {
        "name": "row_public_text",
        "description": "Опубликованный текст инцидента",
        "example": "Проверяем причину",
      },
      {
        "name": "row_service",
        "description": "Услуга",
        "example": "Вода",
      },
      {
        "name": "row_forecast",
        "description": "Прогноз",
        "example": "До 18:00",
      },
      {
        "name": "next_update",
        "description": "Следующее обновление",
        "example": "18.10.2026 13:00",
      },
    ],
    "ru":
      "<b>Оповещение {row_number} · {row_title}</b>\nДома: {buildings}\n{row_public_text}\nУслуга: {row_service}\nПрогноз: {row_forecast}\nСледующее обновление: {next_update}",
    "kk":
      "<b>Ескерту {row_number} · {row_title}</b>\nҮйлер: {buildings}\n{row_public_text}\nҚызмет: {row_service}\nБолжам: {row_forecast}\nКелесі жаңарту: {next_update}",
    "scenario": "Уведомления · Аварии",
    "examples": [
      {
        "id": "default",
        "title": "Пример доставки",
        "ru": {
          "row_number": "З-26-00001",
          "row_title": "Плановые работы",
          "buildings": "12, 14",
          "row_public_text": "Проверяем причину",
          "row_service": "Вода",
          "row_forecast": "До 18:00",
          "next_update": "18.10.2026 13:00",
        },
        "kk": {
          "row_number": "З-26-00001",
          "row_title": "Плановые работы",
          "buildings": "12, 14",
          "row_public_text": "Проверяем причину",
          "row_service": "Вода",
          "row_forecast": "До 18:00",
          "next_update": "18.10.2026 13:00",
        },
      },
    ],
  },
  {
    "key": "notices.incidents_service_broadcast_incident_101_next_restrictions",
    "section": "notices",
    "title": "Авария с ограничениями и сроком обновления → жителю",
    "description":
      "Авария с ограничениями и сроком обновления → жителю. Полный текст уведомления на языке получателя.",
    "variables": [
      { "name": "buildings", "description": "Дома в охвате", "example": "12, 14" },
      {
        "name": "row_number",
        "description": "Номер обращения или работы",
        "example": "З-26-00001",
      },
      {
        "name": "row_title",
        "description": "Заголовок",
        "example": "Плановые работы",
      },
      {
        "name": "row_public_text",
        "description": "Опубликованный текст инцидента",
        "example": "Проверяем причину",
      },
      {
        "name": "row_service",
        "description": "Услуга",
        "example": "Вода",
      },
      {
        "name": "row_forecast",
        "description": "Прогноз",
        "example": "До 18:00",
      },
      {
        "name": "next_update",
        "description": "Следующее обновление",
        "example": "18.10.2026 13:00",
      },
      {
        "name": "restrictions",
        "description": "Ограничения",
        "example": "Не пользоваться лифтом",
      },
    ],
    "ru":
      "<b>Оповещение {row_number} · {row_title}</b>\nДома: {buildings}\n{row_public_text}\nУслуга: {row_service}\nПрогноз: {row_forecast}\nСледующее обновление: {next_update}\nОграничения: {restrictions}",
    "kk":
      "<b>Ескерту {row_number} · {row_title}</b>\nҮйлер: {buildings}\n{row_public_text}\nҚызмет: {row_service}\nБолжам: {row_forecast}\nКелесі жаңарту: {next_update}\nШектеулер: {restrictions}",
    "scenario": "Уведомления · Аварии",
    "examples": [
      {
        "id": "default",
        "title": "Пример доставки",
        "ru": {
          "row_number": "З-26-00001",
          "row_title": "Плановые работы",
          "buildings": "12, 14",
          "row_public_text": "Проверяем причину",
          "row_service": "Вода",
          "row_forecast": "До 18:00",
          "next_update": "18.10.2026 13:00",
          "restrictions": "Не пользоваться лифтом",
        },
        "kk": {
          "row_number": "З-26-00001",
          "row_title": "Плановые работы",
          "buildings": "12, 14",
          "row_public_text": "Проверяем причину",
          "row_service": "Вода",
          "row_forecast": "До 18:00",
          "next_update": "18.10.2026 13:00",
          "restrictions": "Не пользоваться лифтом",
        },
      },
    ],
  },
  {
    "key": "notices.tasks_delivery_failed",
    "section": "notices",
    "scenario": "Уведомления · Задания и работы",
    "title": "Назначение не доставлено → заместителю и председателю",
    "description":
      "Не удалось доставить назначение исполнителю. Требуется резервный ответственный.",
    "variables": [
      {
        "name": "number",
        "description": "Номер задания",
        "example": "З-26-1",
      },
    ],
    "ru":
      "Назначение задания {number} не доставлено. Требуется резервный ответственный.",
    "kk": "{number}: тапсырма тағайындауы жеткізілмеді. Қосалқы жауапты қажет.",
    "buttons": [
      {
        "id": "task",
        "ru": "Открыть задание",
        "kk": "Тапсырманы ашу",
      },
    ],
    "examples": [
      {
        "id": "default",
        "title": "Неудачная доставка назначения",
        "ru": {
          "number": "З-26-1",
        },
        "kk": {
          "number": "З-26-1",
        },
        "buttons": [
          [
            {
              "id": "task",
            },
          ],
        ],
      },
    ],
  },
];
