/**
 * Подписи реестра (срез UX B): один источник, два языка. Бот и доменные
 * уведомления берут подпись по языку профиля получателя.
 */
export interface Loc {
  ru: string;
  kk: string;
}

export const premiseLabels: Record<string, Loc> = {
  apartment: { ru: "Квартира", kk: "Пәтер" },
  commercial: { ru: "Коммерческое помещение", kk: "Коммерциялық нысан" },
  parking_slot: { ru: "Парковочное место", kk: "Тұрақ орны" },
  storage: { ru: "Кладовка", kk: "Қойма" },
};
/** Здание, в котором находится помещение (kind из building). */
export const buildingLabels: Record<string, Loc> = {
  house: { ru: "Дом", kk: "Үй" },
  parking: { ru: "Парковка", kk: "Тұрақ" },
};
export const roleLabels: Record<string, Loc> = {
  owner: { ru: "Собственник", kk: "Меншік иесі" },
  tenant: { ru: "Арендатор", kk: "Жалға алушы" },
  resident: { ru: "Проживающий", kk: "Тұрғын" },
  other: { ru: "Родственник", kk: "Туыс" },
};
export const stateLabels: Record<string, Loc> = {
  registry_only: { ru: "Внесён в реестр", kk: "Тізілімге енгізілген" },
  pending_review: { ru: "Ожидает проверки", kk: "Тексеруді күтуде" },
  need_clarification: { ru: "Нужны уточнения", kk: "Нақтылау қажет" },
  approved: { ru: "Доступ подтверждён", kk: "Қолжетімділік расталды" },
  rejected: { ru: "Отказано", kk: "Бас тартылды" },
  disputed: { ru: "Спор", kk: "Дау" },
  withdrawn: { ru: "Отозвана", kk: "Кері қайтарылды" },
  active: { ru: "Действует", kk: "Белсенді" },
  pending: { ru: "Не подтверждено", kk: "Расталмаған" },
  revoked: { ru: "Прекращено", kk: "Тоқтатылған" },
};

/** Подпись на одном языке; нет записи — запасной текст (обычно сам ключ). */
export function label(
  map: Record<string, Loc>,
  key: unknown,
  lang: "ru" | "kk",
  fallback?: string,
): string {
  const value = map[String(key)];
  return value ? value[lang] : fallback ?? String(key ?? "");
}

export function formatBuildingAddress(name: unknown): string {
  const address = String(name ?? "").trim();
  return address.replace(/(^|,\s*)(\d+(?:\/\d+)+)\s*(?:к\.|корпус)\s*(\d+)(?=\s*(?:,|$))/iu, "$1$2 корпус $3");
}

const buildingAddressOrder = new Intl.Collator("ru", { numeric: true, sensitivity: "base" });

export function compareBuildingAddresses(left: string, right: string): number {
  return buildingAddressOrder.compare(left, right);
}

/** REG-11: сравниваем части адреса по очереди, сохраняя исходные номера и идентификаторы. */
export function sortAddressRows<T>(rows: readonly T[], ...fields: (keyof T)[]): T[] {
  return [...rows].sort((a, b) => {
    for (const field of fields) {
      const left = a[field];
      const right = b[field];
      if (left === right || (left == null && right == null)) continue;
      if (left == null || right == null) return left == null ? 1 : -1;
      const order = compareBuildingAddresses(String(left), String(right));
      if (order) return order;
    }
    return 0;
  });
}

export function formatPremisesAddress(
  building: unknown, kind: unknown, number: unknown, lang: keyof Loc = "ru",
): string {
  const address = formatBuildingAddress(building);
  const roomNumber = String(number ?? "").trim();
  if (!roomNumber) return address;
  const kindLabel = label(premiseLabels, kind === "parking" ? "parking_slot" : kind, lang, lang === "kk" ? "үй-жай" : "помещение");
  const room = `${address ? kindLabel.toLowerCase() : kindLabel} ${roomNumber}`;
  return address ? `${address}, ${room}` : room;
}
