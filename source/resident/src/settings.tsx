import { Alert, AlertDescription, Button, Card, CardContent, LoadingPlaceholder } from "@munar/ui";
import { useEffect, useState } from "react";
import { apiFetch } from "./api";
import type { Lang } from "./premises-model";

type Mode = "immediate" | "digest" | "off";
type Category = "publication" | "work.report" | "request.status";
interface Preferences { language: Lang; items: { event_type: Category; mode: Mode }[] }
const path = "/v1/notifications/preferences";
const labels = {
  ru: { publication: "Новости", "work.report": "Опубликованные отчёты", "request.status": "Статусы обращений", immediate: "Сразу", digest: "Сводка", off: "Выключено" },
  kk: { publication: "Жаңалықтар", "work.report": "Жарияланған есептер", "request.status": "Өтініш күйлері", immediate: "Бірден", digest: "Шолу", off: "Өшіру" },
};

export function ResidentSettings({ lang, onLanguage }: { lang: Lang; onLanguage: (lang: Lang) => void }) {
  const [preferences, setPreferences] = useState<Preferences>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [revision, retry] = useState(0);
  const kk = lang === "kk";
  useEffect(() => {
    let current = true;
    void apiFetch<Preferences>(path).then(value => { if (current) setPreferences(value); })
      .catch(() => { if (current) setError(kk ? "Баптауларды жүктеу мүмкін болмады." : "Не удалось загрузить настройки."); });
    return () => { current = false; };
  }, [revision, kk]);

  async function save(item: Preferences["items"][number], language?: Lang) {
    setBusy(true);
    setError("");
    try {
      const updated = await apiFetch<Preferences>(path, { method: "POST", body: { ...item, language } });
      setPreferences(updated);
      if (language) onLanguage(updated.language);
    } catch {
      setError(kk ? "Баптауларды сақтау мүмкін болмады." : "Не удалось сохранить настройки.");
    } finally { setBusy(false); }
  }

  const languageItem = preferences?.items.find(item => item.event_type === "publication");
  return <main>
    <a href="#profile">{kk ? "Артқа" : "Назад"}</a><h1>{kk ? "Баптаулар" : "Настройки"}</h1>
    {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
    {!preferences && (error ? <Button variant="outline" onClick={() => { setError(""); retry(value => value + 1); }}>{kk ? "Қайталау" : "Повторить"}</Button>
      : <LoadingPlaceholder label={kk ? "Жүктелуде" : "Загрузка настроек"} />)}
    {preferences && <Card><CardContent className="resident-app-stack">
      <div className="actions" aria-label={kk ? "Тіл" : "Язык"}>
        {(["ru", "kk"] as const).map(language => <Button key={language} variant={preferences.language === language ? "default" : "outline"}
          aria-pressed={preferences.language === language} disabled={busy || !languageItem} onClick={() => languageItem && void save(languageItem, language)}>
          {language === "ru" ? "Русский" : "Қазақша"}
        </Button>)}
      </div>
      {preferences.items.map(item => <label key={item.event_type}>{labels[lang][item.event_type]}
        <select value={item.mode} disabled={busy} onChange={event => void save({ ...item, mode: event.target.value as Mode })}>
          {(["immediate", "digest", "off"] as const).filter(mode => mode !== "digest" || item.event_type !== "request.status")
            .map(mode => <option key={mode} value={mode}>{labels[lang][mode]}</option>)}
        </select>
      </label>)}
    </CardContent></Card>}
  </main>;
}
