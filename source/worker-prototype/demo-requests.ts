import type { RequestDetails } from "./task-request";
import leakPhoto from "./media/request-0187-leak.webp";
import leakVideo from "./media/request-0187-overview.mp4";

// Context attached to demo assignments. Persisted task progress is stored separately.
export const taskRequests: Partial<Record<string, RequestDetails>> = {
  "0248": {
    source: "Бот жителей",
    number: "ОБ-0187",
    description: "В подвале секции Б капает с соединения на синей трубе. Под трубой уже собралась лужа. Заметила утром, когда спустилась к кладовке.",
    author: { name: "Айгуль Сейткалиева", relation: "Собственник", premises: "Дом 12 · кв. 18" },
    materials: [
      { id: "photo", title: "Соединение трубы", kind: "photo", src: leakPhoto, description: "Капля под резьбовым соединением синей трубы и мокрый след на полу." },
      { id: "video", title: "Обзор места протечки", kind: "video", src: leakVideo, poster: leakPhoto, detail: "Видео · 0:05", description: "Демонстрационный ролик из фото с приближением к соединению трубы. Без звука." },
    ],
  },
  "0246": {
    source: "Бот жителей",
    number: "ОБ-0185",
    description: "Во втором подъезде на первом этаже не горит светильник над площадкой. Остальные светильники работают.",
    author: { name: "Тимур Асқаров", relation: "Житель", premises: "Дом 7 · кв. 9" },
  },
  "0245": {
    source: "Бот жителей",
    number: "ОБ-0182",
    description: "На кухне слабый напор холодной воды. В ванной напор обычный. Для проверки нужно зайти в квартиру.",
    author: { name: "Мадина Омарова", relation: "Собственник", premises: "Дом 19 · кв. 12" },
  },
  "0242": {
    source: "Бот жителей",
    number: "ОБ-0179",
    description: "После выхода дверь третьего подъезда иногда остаётся приоткрытой. Если открыть её ненамного, она почти всегда не доходит до защёлки.",
    author: { name: "Сергей Ким", relation: "Житель", premises: "Дом 4 · кв. 24" },
  },
};
