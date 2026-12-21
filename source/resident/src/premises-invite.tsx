import { ResidentBack, ResidentSelect } from "./presentation";
import { Alert, AlertDescription, Button, Card, CardContent, Input, Label } from "@munar/ui";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { apiFetch, ApiClientError } from "./api";
import { path, type Lang } from "./premises-model";

const storageKey = "resident-pending-invitation";
const validity = 15 * 60 * 1000;

export function clearPendingInvite() {
  localStorage.removeItem(storageKey);
}
export function pendingInvite(): string {
  try {
    const item = JSON.parse(localStorage.getItem(storageKey) ?? "null");
    if (typeof item?.link === "string" && item.link.length <= 300 &&
        typeof item?.expires === "number" && item.expires > Date.now()) return item.link;
  } catch { /* remove malformed storage */ }
  clearPendingInvite();
  return "";
}

interface Terms { version: string; ru: string; kk: string }

function ConsentField({ terms, lang, checked, onChange }: {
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

interface Preview {
  state: "confirm" | "register" | "accepted" | "review_required";
  terms?: Terms | null;
  source?: "owner" | "cabinet";
}

export function PremisesInvite({ lang, onClose, onAccepted, onLogin, invitationLink }: {
  lang: Lang;
  onClose: () => void;
  onAccepted?: () => void;
  onLogin?: () => Promise<void>;
  invitationLink?: string;
}) {
  const kk = lang === "kk";
  const [link, setLink] = useState(pendingInvite);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [formLang, setFormLang] = useState(lang);
  const [agreed, setAgreed] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { heading.current?.focus(); }, []);
  const registering = preview?.state === "register";

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true); setError("");
    try {
      if (onLogin) {
        localStorage.setItem(storageKey, JSON.stringify({ link: link.trim(), expires: Date.now() + validity }));
        await onLogin();
        return;
      }
      const body = {
        link: invitationLink ?? link.trim(),
        ...(registering ? { full_name: name, phone_e164: phone, language: formLang,
          consent: agreed, terms_version: preview.terms?.version } : {}),
      };
      const send = (action: "preview" | "accept") => apiFetch<Preview>(`${path}/invites/${action}`, {
        method: "POST", redirectOnUnauthorized: false, body,
      });
      let result = await send(preview ? "accept" : "preview");
      if (invitationLink && !preview && result.state === "confirm") {
        result = await send("accept");
      }
      if (result.state === "accepted") {
        clearPendingInvite();
        onAccepted?.();
      }
      setPreview(result);
    } catch (e) {
      if (e instanceof ApiClientError && e.code === "CONCURRENT_MODIFICATION") {
        setAgreed(false); setPreview(null);
        setError(kk ? "Шарттар өзгерді. Қайта көріңіз." : "Условия обновились. Повторите попытку.");
      } else if (e instanceof ApiClientError && e.code === "INVALID_TRANSITION") {
        setError(kk ? "Шақыру қолжетімді емес. Жаңа сілтеме сұраңыз." : "Приглашение недоступно. Запросите новую ссылку.");
      } else if (e instanceof ApiClientError && e.code === "VALIDATION_FAILED") {
        setError(registering ? (kk ? "Аты-жөніңізді және телефонды тексеріңіз." : "Проверьте имя и телефон.")
          : invitationLink ? (kk ? "Шақыруды қайта ашыңыз." : "Откройте приглашение заново.")
            : (kk ? "Тұрғындар ботынан алынған сілтемені қойыңыз." : "Вставьте ссылку из бота жителя."));
      } else {
        setError(kk ? "Әрекет орындалмады. Қайта көріңіз." : "Не удалось выполнить действие. Повторите попытку.");
      }
    } finally { setBusy(false); }
  }

  const complete = preview?.state === "accepted" || preview?.state === "review_required";
  return <main><ResidentBack lang={lang} onClick={onClose} disabled={busy} /><h1 ref={heading} tabIndex={-1}>{kk ? "Шақыруды қабылдау" : "Принять приглашение"}</h1>
    <Card><CardContent><form className="registration-panel" onSubmit={submit} aria-busy={busy}>
      {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
      {preview?.state === "review_required" && <p role="status">{kk
        ? "Сауалнамаңыз бар. Тіркелу бөлімінде күйін тексеріңіз. Шақыру пайдаланылған жоқ."
        : "У вас уже есть анкета. Проверьте её статус в разделе регистрации. Приглашение ещё доступно."}</p>}
      {preview?.state === "accepted" && <p role="status">{preview.source === "cabinet"
        ? (kk ? "Шақыру қабылданды. Сіз МИБ-де тіркелгенсіз." : "Приглашение принято. Вы зарегистрированы в ОСИ.") : kk
        ? "Шақыру қабылданды. Үй-жайға қолжетімділікті оның иесі береді."
        : "Приглашение принято. Собственник сможет привязать вас к помещению."}</p>}
      {!preview && !invitationLink && <div><Label htmlFor="resident-invitation">{kk ? "Telegram шақыру сілтемесі" : "Ссылка-приглашение из Telegram"}</Label>
        <Input id="resident-invitation" type="url" required maxLength={300} value={link} disabled={busy}
          autoComplete="off" onChange={e => { clearPendingInvite(); setLink(e.target.value); }} /></div>}
      {preview?.state === "confirm" && <p>{kk ? "Осы профильмен шақыруды қабылдағыңыз келе ме?" : "Принять приглашение с текущим профилем?"}</p>}
      {registering && <fieldset className="registration-panel" disabled={busy}>
        <div><Label htmlFor="invite-name">{kk ? "Аты-жөні" : "ФИО"}</Label>
          <Input id="invite-name" required autoComplete="name" maxLength={250} value={name} onChange={e => setName(e.target.value)} /></div>
        <div><Label htmlFor="invite-phone">Телефон</Label>
          <Input id="invite-phone" type="tel" required autoComplete="tel" value={phone} onChange={e => setPhone(e.target.value)} /></div>
        <div><Label htmlFor="invite-language">{kk ? "Тіл" : "Язык"}</Label>
          <ResidentSelect id="invite-language" value={formLang} onChange={e => {
            setFormLang(e.target.value === "kk" ? "kk" : "ru"); setAgreed(false);
          }}><option value="ru" lang="ru">Русский</option><option value="kk" lang="kk">Қазақша</option></ResidentSelect></div>
        <ConsentField terms={preview.terms ?? null} lang={formLang} checked={agreed} onChange={setAgreed} />
      </fieldset>}
      <div className="actions">
        {!complete && <Button type="submit" disabled={busy || (registering && (!agreed || !preview.terms))}>
          {onLogin ? (kk ? "Telegram арқылы кіру" : "Войти через Telegram") : preview
            ? (kk ? "Қабылдау" : "Принять") : invitationLink
              ? (kk ? "Шақыруды қабылдау" : "Принять приглашение")
              : (kk ? "Сілтемені тексеру" : "Проверить ссылку")}
        </Button>}
        {(!invitationLink || complete) && <Button type="button" variant="outline" disabled={busy} onClick={() => {
          if (preview && !complete) { setPreview(null); setAgreed(false); } else {
            if (preview?.state !== "review_required") clearPendingInvite();
            onClose();
          }
        }}>{complete ? (kk ? "Дайын" : "Готово") : (kk ? "Артқа" : "Назад")}</Button>}
      </div>
    </form></CardContent></Card>
  </main>;
}
