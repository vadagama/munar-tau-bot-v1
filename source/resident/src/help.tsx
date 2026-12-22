import { Input, SavedMediaGallery } from "@munar/ui";
import { ChevronDown, Search, TriangleAlert } from "lucide-react";
import { useState } from "react";
import { articles } from "./help-articles";
import type { Lang } from "./premises-model";
import { ResidentBack, ResidentHeading } from "./presentation";

const screenshotUrl = async (src: string) => new URL(src, window.location.href).href;

const normalize = (text: string) => text.toLowerCase().replaceAll("ё", "е");

export function ResidentHelp({ lang, fromProfile }: { lang: Lang; fromProfile: boolean }) {
  const kk = lang === "kk";
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<string>();
  const words = normalize(query).trim().split(/\s+/);
  const results = articles.filter(article => {
    const text = normalize(article[lang].join(" "));
    return words.every(word => text.includes(word));
  });
  return <main>
    <ResidentBack lang={lang} href={fromProfile ? "#profile" : "#/"} />
    <ResidentHeading title={kk ? "Анықтама" : "Справка"} />
    <div className="resident-search">
      <label><Search size={18} aria-hidden="true" />
        <Input type="search" aria-label={kk ? "Анықтамадан іздеу" : "Поиск по справке"}
          placeholder={kk ? "Анықтамадан іздеу" : "Поиск по справке"}
          value={query} onChange={event => { setQuery(event.target.value); setOpen(undefined); }} />
      </label>
    </div>
    <div className="resident-help">
      <p role="status" className={results.length ? "sr-only" : undefined}>
        {results.length ? [kk ? "Мақала саны" : "Найдено статей", results.length].join(" · ")
          : kk ? "Мақала табылмады. Басқа сөз енгізіңіз." : "Статей не найдено. Попробуйте другое слово."}
      </p>
      {results.map(article => {
        const [title, summary, ...steps] = article[lang];
        const expanded = open === article.id;
        const panel = "help-" + article.id;
        const src = `/help/${article.id}-${lang}.png`;
        return <section key={article.id}>
          <h2><button type="button" aria-expanded={expanded} aria-controls={panel}
            onClick={() => setOpen(expanded ? undefined : article.id)}>
            <span>{title}<small>{summary}</small></span><ChevronDown size={20} aria-hidden="true" />
          </button></h2>
          <div id={panel} hidden={!expanded} className="resident-help-body">
            {expanded && <>
              <ol>{steps.map(step => <li key={step}>{step}</li>)}</ol>
              <SavedMediaGallery fullscreen kk={kk} resolveUrl={screenshotUrl}
                files={[{ id: src, filename: title, mime: "image/png" }]} />
            </>}
          </div>
        </section>;
      })}
    </div>
    <aside className="resident-emergency"><TriangleAlert size={20} aria-hidden="true" /><div>
      <p>{kk ? "Өмірге тікелей қауіп төнсе, " : "При непосредственной угрозе жизни звоните "}<a href="tel:112">112</a>.</p>
    </div></aside>
  </main>;
}
