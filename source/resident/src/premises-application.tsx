import { Alert, AlertDescription, Button, Card, CardContent, Input, Label } from "@munar/ui";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { apiFetch, ApiClientError } from "./api";
import { label, premiseLabels, roleLabels } from "../../core/src/locales/registry";
import { CONNECTION_ROLES, PREMISES_KINDS } from "../../core/src/domains/registry/validation";
import { address, path, type Application, type Lang, type Premises } from "./premises-model";

export interface Terms { version: string; ru: string; kk: string }
interface Building { id: string; code: string; name: string | null; construction_phase: number | null }
interface Options {
  buildings: Building[];
  matches: string[];
  suggestions: Premises[];
  terms: Terms | null;
}
interface Editable extends Application { full_name: string; phone_e164: string; language: Lang }

export function ConsentField({ terms, lang, checked, onChange }: {
  terms: Terms | null; lang: Lang; checked: boolean; onChange: (checked: boolean) => void;
}) {
  const kk = lang === "kk";
  if (!terms) return <p>{kk ? "ОСИ деректерді өңдеу шарттарын әлі жариялаған жоқ." : "ОСИ ещё не опубликовало условия обработки данных."}</p>;
  return <>
    <details key={terms.version} open>
      <summary>{kk ? "Дербес деректерді өңдеу шарттары" : "Условия обработки персональных данных"}</summary>
      <p className="registration-terms" lang={lang}>{terms[lang]}</p>
    </details>
    <label className="registration-checkbox">
      <input type="checkbox" checked={checked} required onChange={e => onChange(e.target.checked)} />
      {kk ? "Деректерімді осы шарттармен өңдеуге келісемін" : "Согласен на обработку моих данных на этих условиях"}
    </label>
  </>;
}

export function PremisesApplication({ lang, id, onClose }: { lang: Lang; id?: string; onClose: () => void }) {
  const kk = lang === "kk";
  const heading = useRef<HTMLHeadingElement>(null);
  const [options, setOptions] = useState<Options | null>(null);
  const [row, setRow] = useState<Editable | null>(null);
  const [suggestion, setSuggestion] = useState("");
  const [houseSearch, setHouseSearch] = useState("");
  const [house, setHouse] = useState("");
  const [kind, setKind] = useState("apartment");
  const [number, setNumber] = useState("");
  const [numbers, setNumbers] = useState<string[]>([]);
  const [numberError, setNumberError] = useState(false);
  const [numberLoading, setNumberLoading] = useState(false);
  const [role, setRole] = useState("owner");
  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [formLang, setFormLang] = useState<Lang>(lang);
  const [checked, setChecked] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const key = useRef(crypto.randomUUID());
  const editing = Boolean(id);
  const applicationPath = `${path}/applications${id ? `/${id}` : ""}`;
  const generic = kk ? "Әрекет орындалмады. Қайта көріңіз." : "Не удалось выполнить действие. Повторите попытку.";

  async function load(preserve = false, isCurrent = () => true) {
    try {
      const [available, existing] = await Promise.all([
        apiFetch<Options>(path + "/options"),
        id ? apiFetch<Editable>(applicationPath) : null,
      ]);
      if (!isCurrent()) return;
      setOptions(available); setRow(existing);
      if (!preserve && existing) {
        setFullName(existing.full_name ?? ""); setPhone(existing.phone_e164 ?? ""); setFormLang(existing.language || lang);
      }
    } catch {
      if (isCurrent()) setError(generic);
    }
  }

  useEffect(() => {
    let current = true;
    heading.current?.focus();
    void load(false, () => current);
    return () => { current = false; };
  }, []);

  const picked = options?.suggestions.find(item => item.id === suggestion);
  function chooseHouse(value: string) {
    setHouse(value);
    setNumber("");
    setNumbers([]);
  }

  useEffect(() => {
    if (!house || editing || picked) return;
    let current = true;
    setNumberError(false);
    setNumberLoading(true);
    void apiFetch<{ items: string[] }>(path + "/numbers", { query: { building_id: house, kind } })
      .then(result => { if (current) setNumbers(result.items); })
      .catch(() => { if (current) setNumberError(true); })
      .finally(() => { if (current) setNumberLoading(false); });
    return () => { current = false; };
  }, [house, kind, editing, picked]);

  const building = options?.buildings.find(item => item.id === house);
  const phases = [...new Set(options?.buildings.map(item => item.construction_phase))];
  const shownTerms = options?.terms ?? null;

  async function findHouse() {
    setBusy(true); setError("");
    try {
      const result = await apiFetch<Options>(path + "/options", { query: { building: houseSearch } });
      if (result.matches.length === 1 && result.matches[0]) chooseHouse(result.matches[0]);
      else {
        chooseHouse("");
        setError(kk ? "Тізімнен үйді таңдаңыз." : "Выберите дом из списка ниже.");
      }
    } catch { setError(generic); }
    finally { setBusy(false); }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    if (!confirm) { key.current = crypto.randomUUID(); setChecked(false); setConfirm(true); return; }
    setBusy(true);
    try {
      await apiFetch(applicationPath, {
        method: editing ? "PATCH" : "POST",
        idempotencyKey: editing ? undefined : key.current,
        body: {
          ...(editing ? { full_name: fullName, phone_e164: phone, language: formLang, expected_version: row?.version }
            : picked ? { suggestion_id: picked.id } : { building_id: house, kind, number, role }),
          consent: checked, terms_version: shownTerms?.version,
        },
      });
      onClose();
    } catch (e) {
      if (e instanceof ApiClientError && ["CONCURRENT_MODIFICATION", "INVALID_TRANSITION"].includes(e.code)) {
        setChecked(false);
        await load(true);
        setError(kk ? "Сауалнама күйін немесе жаңарған шарттарды тексеріңіз." : "Проверьте актуальный статус анкеты или обновлённые условия.");
      } else if (e instanceof ApiClientError && e.code === "NOT_FOUND" && !editing) {
        setConfirm(false);
        setError(kk ? "Үйді, үй-жай түрі мен нөмірін тексеріңіз." : "Проверьте дом, тип и номер помещения.");
      } else setError(generic);
    } finally { setBusy(false); }
  }

  return <main><h1 ref={heading} tabIndex={-1}>
    {editing ? (kk ? "Сауалнаманы түзету" : "Исправить анкету") : (kk ? "Үй-жай қосу" : "Добавить помещение")}
  </h1>
    {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
    {!options && !error && <p role="status">{kk ? "Жүктелуде…" : "Загрузка…"}</p>}
    <Card><CardContent><form className="registration-panel" onSubmit={submit} aria-busy={busy}>
      {options && <fieldset className="registration-panel" disabled={busy}>
        {editing && row && <>
          <strong>{address(row, lang)} · {label(roleLabels, row.role, lang)}</strong>
          {!row.can_edit && <p>{kk ? "Қазір түзетуге болмайды." : "Анкету пока нельзя исправить."}</p>}
          {!confirm && row.can_edit && <>
            <div><Label htmlFor="premises-name">{kk ? "Аты-жөні" : "ФИО"}</Label>
              <Input id="premises-name" autoComplete="name" required maxLength={250} value={fullName} onChange={e => setFullName(e.target.value)} /></div>
            <div><Label htmlFor="premises-phone">{kk ? "Телефон" : "Телефон"}</Label>
              <Input id="premises-phone" autoComplete="tel" type="tel" required value={phone} onChange={e => setPhone(e.target.value)} /></div>
            <div><Label htmlFor="premises-language">{kk ? "Тіл" : "Язык"}</Label>
              <select id="premises-language" value={formLang} onChange={e => setFormLang(e.target.value === "kk" ? "kk" : "ru")}>
                <option value="ru" lang="ru">Русский</option><option value="kk" lang="kk">Қазақша</option>
              </select></div>
          </>}
          {confirm && <p>{fullName} · {phone}</p>}
        </>}
        {!editing && !confirm && <>
          {options.suggestions.length > 0 && <div><Label htmlFor="premises-suggestion">{kk ? "Тізілімдегі үй-жай" : "Помещение из реестра"}</Label>
            <select id="premises-suggestion" value={suggestion} onChange={e => setSuggestion(e.target.value)}>
              <option value="">{kk ? "Қолмен енгізу" : "Указать вручную"}</option>
              {options.suggestions.map(item => <option key={item.id} value={item.id}>{address(item, lang)} · {label(roleLabels, item.role, lang)}</option>)}
            </select></div>}
          {!picked && <>
            <div><Label htmlFor="premises-search">{kk ? "Үйдің нөмірі" : "Номер дома"}</Label>
              <div className="actions"><Input id="premises-search" maxLength={100} value={houseSearch} onChange={e => setHouseSearch(e.target.value)} />
                <Button type="button" variant="outline" disabled={!houseSearch.trim()} onClick={() => void findHouse()}>{kk ? "Табу" : "Найти"}</Button></div></div>
            <div><Label htmlFor="premises-house">{kk ? "Үй" : "Дом"}</Label>
              <select id="premises-house" value={house} required onChange={e => chooseHouse(e.target.value)}>
                <option value="">{kk ? "Үйді таңдаңыз" : "Выберите дом"}</option>
                {phases.map(phase => <optgroup key={phase ?? "other"} label={phase === null ? (kk ? "Басқа үйлер" : "Другие дома") : (kk ? `${phase}-кезек` : `Очередь ${phase}`)}>
                  {options.buildings.filter(b => b.construction_phase === phase).map(b => <option key={b.id} value={b.id}>{b.name ? `${b.code} · ${b.name}` : b.code}</option>)}
                </optgroup>)}
              </select></div>
            <div><Label htmlFor="premises-kind">{kk ? "Үй-жай түрі" : "Тип помещения"}</Label>
              <select id="premises-kind" value={kind} onChange={e => {
                setKind(e.target.value); setNumber(""); setNumbers([]); if (e.target.value !== "apartment" && role === "resident") setRole("owner");
              }}>{PREMISES_KINDS.map(value => <option key={value} value={value}>{label(premiseLabels, value, lang)}</option>)}</select></div>
            <div><Label htmlFor="premises-number">{kk ? "Үй-жай нөмірі" : "Номер помещения"}</Label>
              <select id="premises-number" required value={number} disabled={!house || numberLoading || numberError} onChange={e => setNumber(e.target.value)}>
                <option value="">{numberLoading ? (kk ? "Жүктелуде" : "Загрузка") : (kk ? "Нөмірді таңдаңыз" : "Выберите номер")}</option>
                {numbers.map(value => <option key={value} value={value}>{value}</option>)}
              </select>
              {house && !numberLoading && (numberError || numbers.length === 0) && <p role="status">{numberError
                ? (kk ? "Нөмірлерді жүктеу мүмкін болмады." : "Не удалось загрузить номера помещений.")
                : (kk ? "Қолжетімді нөмірлер жоқ." : "Нет доступных номеров.")}</p>}
            </div>
            <div><Label htmlFor="premises-role">{kk ? "Рөл" : "Роль"}</Label>
              <select id="premises-role" value={role} onChange={e => setRole(e.target.value)}>
                {CONNECTION_ROLES.filter(r => kind === "apartment" || r !== "resident").map(value => <option key={value} value={value}>{label(roleLabels, value, lang)}</option>)}
              </select></div>
          </>}
        </>}
        {!editing && confirm && <strong>{picked
          ? `${address(picked, lang)} · ${label(roleLabels, picked.role, lang)}`
          : `${building?.code} · ${label(premiseLabels, kind, lang)} ${number} · ${label(roleLabels, role, lang)}`}</strong>}
        {confirm && <ConsentField terms={shownTerms} lang={editing ? formLang : lang} checked={checked} onChange={setChecked} />}
      </fieldset>}
      <div className="actions">
        {options && (!editing || row?.can_edit) && <Button type="submit" disabled={busy || (!editing && !picked && !number) || (confirm && (!checked || !shownTerms))}>
          {confirm ? (kk ? "Тексеруге жіберу" : "Отправить на проверку") : (kk ? "Сауалнаманы тексеру" : "Проверить анкету")}
        </Button>}
        <Button type="button" variant="outline" disabled={busy} onClick={() => {
          if (confirm) { setConfirm(false); setChecked(false); } else onClose();
        }}>{kk ? "Артқа" : "Назад"}</Button>
        {!options && error && <Button type="button" onClick={() => { setError(""); void load(); }}>{kk ? "Қайталау" : "Повторить"}</Button>}
      </div>
    </form></CardContent></Card>
  </main>;
}
