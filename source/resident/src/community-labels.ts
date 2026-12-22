export const communityLabels = {
  publications: ["Публикация", "Жарияланым"],
  documents: ["Документ", "Құжат"],
  polls: ["Опрос", "Сауалнама"],
  initiatives: ["Инициатива", "Бастама"],
  incidents: ["Инцидент", "Оқиға"],
} as const;
export type CommunityKind = keyof typeof communityLabels;
