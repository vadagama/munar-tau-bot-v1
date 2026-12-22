import { FavoriteForm, FavoriteList, FavoriteTabs } from "./favorites";
import type { RequestTemplate } from "../../core/src/domains/resident-favorites/model";
import { ResidentBack, ResidentHeading, ResidentSelect } from "./presentation";
import { mergeRowBatch, readRowWindow } from "@munar/client/row-window";
import { ScrollBoundary, Button, Alert, AlertDescription, LoadingPlaceholder, Input } from "@munar/ui";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { apiFetch } from "./api";
import { CLOSED_STATES, STATES } from "../../core/src/domains/requests/fsm";
import { requestStateText } from "../../core/src/locales/requests";
import { usePageRefresh } from "@munar/client/use-page-refresh";
import { Search, ListFilter, Plus } from "lucide-react";
import { hasRequiredRequestFields, requestKinds, residentRequestKind, ResidentRequestDetail, ResidentRequestCard, ResidentRequestForm, type ResidentRequest as Item } from "./request-view";
import { submitResidentRequest, type ResidentFileTransfer } from "./file-transfer";
import { LinkedRequest } from "./linked-request";

type Lang = "ru" | "kk";
interface Page { items: Item[]; next_cursor: string | null }

const requestFavorites = "#requests/favorites";

export function Requests({ lang, route }: { lang: Lang; route: string }) {
  const actionId = route.match(/^#requests\/([a-f0-9-]{36})\/action$/i)?.[1];
  if (actionId) return <LinkedRequest key={actionId} lang={lang} id={actionId} onBack={() => { window.location.hash = "#requests"; }} />;
  const favoriteId = route.match(/^#requests\/favorites\/([a-f0-9-]{36})$/i)?.[1];
  if (!favoriteId) return <RequestWorkspace lang={lang} route={route} />;
  return <FavoriteForm key={favoriteId} lang={lang} type="request" id={favoriteId} back={requestFavorites}>
    {template => template.type === "request" && <RequestWorkspace lang={lang} route="#requests/new" template={template} />}
  </FavoriteForm>;
}

function RequestWorkspace({ lang, route, template }: { lang: Lang; route: string; template?: RequestTemplate }) {
  const kk = lang === "kk";
  const [page, setPage] = useState<Page | null>(null);
  const generation = useRef(0);
  const retryCursor = useRef("");
  const form = route === "#requests/new";
  const favorites = route === requestFavorites;
  const formBack = template ? requestFavorites : "#requests";
  const detailId = route.match(/^#requests\/([a-f0-9-]{36})$/i)?.[1];
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [sent, setSent] = useState("");
  const [key, setKey] = useState(() => crypto.randomUUID());
  const [location, setLocation] = useState("");
  const [description, setDescription] = useState(template?.description ?? "");
  const [premisesId, setPremisesId] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const interrupted = useRef<{ id: string; files: ResidentFileTransfer[]; error: string }>();
  const submitting = useRef(false);
  const [kind, setKind] = useState(template && Object.hasOwn(requestKinds, template.kind) ? template.kind : "");
  const [archive, setArchive] = useState(false);
  const [showFilters, setShowFilters] = useState(false);
  const [filterKind, setFilterKind] = useState("");
  const [filterState, setFilterState] = useState("");
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  useEffect(() => {
    const timer = window.setTimeout(() => setQuery(search.trim()), 250);
    return () => window.clearTimeout(timer);
  }, [search]);
  async function load(cursor = "", count = 1) {
    const request = ++generation.current;
    retryCursor.current = cursor;
    setBusy(true);
    setError("");
    try {
      const result = await readRowWindow(cursor, count,
        start => apiFetch<Page>("/v1/resident/requests", { query: { cursor: start, archive: String(archive), search: query, kind: filterKind, state: filterState } }),
        page => page.items, page => page.next_cursor, () => generation.current === request);
      if (generation.current === request) {
        setPage(previous => ({ items: mergeRowBatch(cursor ? previous?.items ?? [] : [], result.rows), next_cursor: result.next }));
      }
    } catch (e) {
      if (generation.current === request) setError((e as Error).message);
    } finally {
      if (generation.current === request) setBusy(false);
    }
  }
  useEffect(() => {
    if (!form && !detailId && !favorites) { setPage(null); void load(); }
    return () => { generation.current++; };
  }, [archive, query, filterKind, filterState, form, detailId, favorites]);
  usePageRefresh(() => load("", page?.items.length), !form && !detailId && !favorites && !busy);
  async function submit() {
    if (submitting.current || busy || !hasRequiredRequestFields({ kind, location, description })) return;
    submitting.current = true;
    setBusy(true);
    setError("");
    const body = { text: description.trim(), location_text: location.trim(), kind, source: "web", ...(premisesId && { premises_id: premisesId }) };
    const transfers = files.map(file => ({ file }));
    let prepared: { id: string; version: number } | undefined;
    try {
      let result: { id: string; number: string | null };
      if (transfers.length) {
        prepared = await apiFetch<{ id: string; version: number }>("/v1/requests", {
          method: "POST", idempotencyKey: `${key}:prepare`, body: { ...body, as_draft: true },
        });
        result = await submitResidentRequest(prepared, transfers, `${key}:submit`);
      } else {
        result = await apiFetch("/v1/requests", { method: "POST", idempotencyKey: key, body });
      }
      setSent((kk ? "Өтініш тіркелді " : "Обращение зарегистрировано ") + (result.number ?? ""));
      window.location.hash = `#requests/${result.id}`;
    } catch (cause) {
      const message = (cause as Error).message;
      if (!prepared) {
        setError(message);
        return;
      }
      interrupted.current = { id: prepared.id, files: transfers, error: message };
      window.location.hash = `#requests/${prepared.id}`;
    } finally {
      submitting.current = false;
      setBusy(false);
      if (window.location.hash !== "#requests/new") {
        setDescription(""); setLocation(""); setPremisesId(""); setKey(crypto.randomUUID()); setKind(""); setFiles([]);
      }
    }
  }
  if (detailId) {
    const recovery = interrupted.current?.id === detailId ? interrupted.current : undefined;
    return <ResidentRequestDetail key={detailId} id={detailId} lang={lang} recovery={recovery}
      onRecoveryClaimed={() => { if (interrupted.current?.id === detailId) interrupted.current = undefined; }} />;
  }
  return <main>
    {form ? <>
      <ResidentBack lang={lang} href={formBack} />
      <ResidentHeading title={kk ? "Жаңа өтініш" : "Новое обращение"} />
    </> : <ResidentHeading title={kk ? "Менің өтініштерім" : "Мои обращения"}
      description={kk ? "Күйлер, хат алмасу және жұмыс нәтижелері" : "Статусы, переписка и результаты работ"}
      action={<Button asChild><a href="#requests/new" onClick={() => { setError(""); setSent(""); }}><Plus size={17} aria-hidden="true" />{kk ? "Жаңа өтініш" : "Новое обращение"}</a></Button>} />}
    {!favorites && error && <Alert variant="destructive"><AlertDescription>{error} {!form && <Button variant="outline" onClick={() => void load(retryCursor.current, retryCursor.current ? 1 : page?.items.length)}>{kk ? "Қайталау" : "Повторить"}</Button>}</AlertDescription></Alert>}
    {sent && <p role="status">{sent}</p>}
    {form ? <ResidentRequestForm kk={kk} busy={busy} location={location} description={description}
      setLocation={setLocation} setDescription={setDescription} kind={kind} setKind={setKind}
      creating template={template} setPremisesId={setPremisesId} files={files} setFiles={setFiles} onSubmit={(event: FormEvent) => { event.preventDefault(); void submit(); }}
      onChange={() => { setError(""); setKey(crypto.randomUUID()); }} onCancel={() => { setFiles([]); window.location.hash = formBack; }} /> : <>
      <FavoriteTabs lang={lang} value={favorites ? "favorites" : archive ? "archive" : "active"} onChange={value => {
        setError("");
        if (value === "favorites") window.location.hash = requestFavorites;
        else {
          setArchive(value === "archive");
          setFilterState("");
          if (favorites) window.location.hash = "#requests";
        }
      }} />
      {favorites ? <FavoriteList lang={lang} type="request" href={requestFavorites} kindLabel={kind => residentRequestKind(kind, kk)} /> : <>
      <div className="resident-search">
        <label><Search size={18} aria-hidden="true" /><Input type="search" value={search} onChange={event => setSearch(event.target.value)} maxLength={150}
          placeholder={kk ? "Нөмір, мекенжай немесе атау" : "Номер, адрес или название"} aria-label={kk ? "Өтініштерді іздеу" : "Поиск обращений"} /></label>
        <Button variant="outline" size="icon" aria-label={kk ? "Сүзгілер" : "Фильтры"} aria-expanded={showFilters}
          aria-controls={showFilters ? "request-filters" : undefined} onClick={() => setShowFilters(!showFilters)}><ListFilter size={19} aria-hidden="true" />
          {(filterKind || filterState) && <span className="resident-filter-count" aria-hidden="true">{Number(!!filterKind) + Number(!!filterState)}</span>}
        </Button>
      </div>
      {showFilters && <div id="request-filters" className="resident-filter"><label>{kk ? "Өтініш түрі" : "Вид обращения"}
        <ResidentSelect value={filterKind} onChange={event => setFilterKind(event.target.value)}>
          <option value="">{kk ? "Барлық түрлер" : "Все виды"}</option>
          {Object.keys(requestKinds).map(value => <option key={value} value={value}>{residentRequestKind(value, kk)}</option>)}
        </ResidentSelect>
      </label><label>{kk ? "Күйі" : "Статус"}
        <ResidentSelect value={filterState} onChange={event => setFilterState(event.target.value)}>
          <option value="">{kk ? "Барлық күйлер" : "Все статусы"}</option>
          {STATES.filter(state => state !== "draft" && CLOSED_STATES.includes(state) === archive).map(state =>
            <option value={state} key={state}>{requestStateText(state, lang)}</option>)}
        </ResidentSelect>
      </label></div>}
      {!page && !error && <LoadingPlaceholder label={kk ? "Жүктелуде" : "Загрузка обращений"} />}
      {page?.items.length === 0 && <p>{query || filterKind || filterState ? (kk ? "Ештеңе табылмады." : "Ничего не найдено.") : (kk ? "Өтініштер әзірге жоқ." : "Обращений пока нет.")}</p>}
      <ul>{page?.items.map(item => <li key={item.id}><ResidentRequestCard item={item} kk={kk} /></li>)}</ul>
      {busy && page && <LoadingPlaceholder label={kk ? "Жүктелуде" : "Обновление обращений"} compact />}
      {page?.next_cursor && !busy && !error && <ScrollBoundary key={page.next_cursor} onReach={() => void load(page.next_cursor!)} />}
      </>}
    </>}
  </main>;
}
