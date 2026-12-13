export function residentDate(value: string, kk: boolean) {
  return new Intl.DateTimeFormat(kk ? "kk-KZ" : "ru-KZ", {
    timeZone: "Asia/Almaty", dateStyle: "medium", timeStyle: "short",
  }).format(new Date(value));
}
