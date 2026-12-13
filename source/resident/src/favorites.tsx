import { useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronRight, Star } from "lucide-react";
import { Alert, AlertDescription, Button, LoadingPlaceholder } from "@munar/ui";
import { favoriteRoute, type FavoriteItem, type FavoritePage, type FavoriteTemplate, type FavoriteType } from "../../core/src/domains/resident-favorites/model";
import { apiFetch, ApiClientError } from "./api";
import { ResidentBack, ResidentSegments } from "./presentation";
import type { Lang } from "./premises-model";

const translate = (lang: Lang, ru: string, kk: string) => lang === "kk" ? kk : ru;
const itemPath = (type: FavoriteType, id: string) => `${favoriteRoute}/${type}/${id}`;
type FavoriteState = { favorited: boolean };
type AvailableFavorite = FavoriteItem & { kind: string };
type ListMode = "active" | "favorites" | "archive";

export function FavoriteTabs({ lang, value, onChange }: { lang: Lang; value: ListMode; onChange: (value: ListMode) => void }) {
  return <ResidentSegments label={translate(lang, "Список", "Тізім")} value={value}
    options={[["active", translate(lang, "Активные", "Белсенді")], ["favorites", translate(lang, "Избранное", "Таңдаулылар")],
      ["archive", translate(lang, "Архив", "Мұрағат")]]} onChange={onChange} />;
}

export function FavoriteStar({ lang, type, id }: { lang: Lang; type: FavoriteType; id: string }) {
  const [selected, setSelected] = useState<boolean>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const current = useRef<{ favorited: boolean; key: string }>();
  const pending = useRef(false);
  const unavailable = useRef(false);
  const path = itemPath(type, id);
  useEffect(() => {
    let mounted = true;
    void apiFetch<FavoriteState>(path, { redirectOnUnauthorized: false }).then(value => {
      if (mounted) { setSelected(value.favorited); setError(""); }
    }).catch(error => {
      if (!mounted) return;
      if (error instanceof ApiClientError && error.status === 404) unavailable.current = true;
      else setError(translate(lang, "Не удалось проверить избранное.", "Таңдаулыларды тексеру мүмкін болмады."));
    });
    return () => { mounted = false; };
  }, [path, lang, attempt]);

  async function toggle() {
    if (pending.current || unavailable.current) return;
    if (selected === undefined) { setAttempt(value => value + 1); return; }
    pending.current = true;
    setBusy(true);
    const favorited = !selected;
    const key = current.current?.favorited === favorited ? current.current.key : crypto.randomUUID();
    current.current = { favorited, key };
    try {
      const state = await apiFetch<FavoriteState>(path, {
        method: favorited ? "PUT" : "DELETE", body: favorited ? {} : undefined, idempotencyKey: key,
      });
      current.current = undefined;
      setSelected(state.favorited);
      setError("");
    } catch {
      setError(translate(lang, "Не удалось обновить избранное. Повторите попытку.", "Таңдаулыларды жаңарту мүмкін болмады. Қайта көріңіз."));
      // Повторное чтение уточняет результат, если сервер выполнил запись, а ответ потерялся.
      await apiFetch<FavoriteState>(path, { redirectOnUnauthorized: false }).then(state => {
        setSelected(state.favorited);
        if (state.favorited === favorited) { current.current = undefined; setError(""); }
      }).catch(() => {});
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  if (unavailable.current || selected === undefined && !error) return null;
  const label = selected ? translate(lang, "Убрать из избранного", "Таңдаулылардан алып тастау")
    : translate(lang, "Добавить в избранное", "Таңдаулыларға қосу");
  return <div className="resident-favorite-action">
    <Button type="button" variant="outline" size="icon" aria-pressed={selected ?? false}
      aria-label={label} title={label} disabled={busy} onClick={() => void toggle()}>
      <Star aria-hidden="true" fill={selected ? "currentColor" : "none"} />
    </Button>
    {error && <small role="status">{error}</small>}
  </div>;
}

export function FavoriteList({ lang, type, href, kindLabel, renderSummary }: {
  lang: Lang; type: FavoriteType; href: string; kindLabel: (kind: string) => string;
  renderSummary?: (item: AvailableFavorite, kindLabel: string) => ReactNode;
}) {
  const [page, setPage] = useState<FavoritePage>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const generation = useRef(0);
  const removeKeys = useRef(new Map<string, string>());
  async function load(cursor?: string) {
    const sequence = ++generation.current;
    setBusy(true);
    setError("");
    try {
      const result = await apiFetch<FavoritePage>(favoriteRoute, { query: { type, cursor } });
      if (generation.current === sequence) setPage(previous => ({
        items: cursor ? [...(previous?.items ?? []), ...result.items] : result.items,
        next_cursor: result.next_cursor,
      }));
    } catch (cause) {
      if (generation.current === sequence) setError((cause as Error).message);
    } finally {
      if (generation.current === sequence) setBusy(false);
    }
  }
  useEffect(() => { void load(); return () => { generation.current++; }; }, [type]);
  async function remove(id: string) {
    const key = removeKeys.current.get(id) ?? crypto.randomUUID();
    removeKeys.current.set(id, key);
    setBusy(true);
    setError("");
    try {
      await apiFetch(itemPath(type, id), { method: "DELETE", idempotencyKey: key });
      removeKeys.current.delete(id);
      await load();
    } catch (cause) { setError((cause as Error).message); setBusy(false); }
  }
  return <>
    {error && <Alert variant="destructive"><AlertDescription>{error}{" "}
      <Button type="button" variant="outline" onClick={() => void load()}>{translate(lang, "Повторить", "Қайталау")}</Button>
    </AlertDescription></Alert>}
    {!page && !error && <LoadingPlaceholder label={translate(lang, "Загрузка избранного", "Таңдаулылар жүктелуде")} />}
    {page && !page.items.length && <p>{translate(lang, "В избранном пока нет шаблонов.", "Таңдаулыларда әзірге үлгілер жоқ.")}</p>}
    {!!page?.items.length && <ul>{page.items.map(item => <li key={item.source_id}>
      {item.kind ? <a className="resident-record" href={`${href}/${item.source_id}`}>
        {renderSummary ? renderSummary({ ...item, kind: item.kind }, kindLabel(item.kind)) : <>
          <p>{kindLabel(item.kind)}</p>
          {item.title && <h2>{item.title}</h2>}
          {item.detail && <p>{item.detail}</p>}
        </>}
        <ChevronRight className="resident-record-arrow" size={19} aria-hidden="true" />
      </a> : <div className="resident-record">
        <p>{translate(lang, "Этот шаблон больше недоступен.", "Бұл үлгі енді қолжетімсіз.")}</p>
        <Button type="button" variant="outline" disabled={busy} onClick={() => void remove(item.source_id)}>
          {translate(lang, "Убрать из избранного", "Таңдаулылардан алып тастау")}
        </Button>
      </div>}
    </li>)}</ul>}
    {page?.next_cursor && <Button type="button" variant="outline" disabled={busy} onClick={() => void load(page.next_cursor!)}>
      {translate(lang, "Показать ещё", "Тағы көрсету")}
    </Button>}
  </>;
}

export function FavoriteForm({ lang, type, id, back, children }: {
  lang: Lang; type: FavoriteType; id: string; back: string; children: (template: FavoriteTemplate) => ReactNode;
}) {
  const [template, setTemplate] = useState<FavoriteTemplate>();
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let mounted = true;
    void apiFetch<{ template: FavoriteTemplate }>(itemPath(type, id), { query: { view: "form" } })
      .then(result => { if (mounted) setTemplate(result.template); })
      .catch(cause => { if (mounted) setError((cause as Error).message); });
    return () => { mounted = false; };
  }, [type, id, attempt]);
  if (template) return children(template);
  return <main>
    <ResidentBack lang={lang} href={back} />
    {error ? <Alert variant="destructive"><AlertDescription>{error}{" "}
      <Button type="button" variant="outline" onClick={() => { setError(""); setAttempt(value => value + 1); }}>
        {translate(lang, "Повторить", "Қайталау")}
      </Button>
    </AlertDescription></Alert> : <LoadingPlaceholder label={translate(lang, "Загрузка шаблона", "Үлгі жүктелуде")} />}
  </main>;
}
