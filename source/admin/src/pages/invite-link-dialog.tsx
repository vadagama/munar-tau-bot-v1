import { Button, Input, Label } from "@munar/ui";
import { useRef, useState } from "react";
import { Alert, Space } from "../display-ui";
import { Modal } from "../interactive-ui";
import { apiFetch } from "@munar/client/api";
import { formatDateTime } from "../lib/format-date";

export interface InviteLink {
  id: string;
  link: string;
  expires_at: string;
}

export function InviteLinkDialog({ invite, onClose, onRevoked }: {
  invite: InviteLink;
  onClose: () => void;
  onRevoked: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const key = useRef(crypto.randomUUID());

  async function copy() {
    try {
      await navigator.clipboard.writeText(invite.link);
      setNotice("Ссылка скопирована.");
    } catch {
      input.current?.focus();
      input.current?.select();
      setNotice("Скопируйте выделенную ссылку вручную.");
    }
  }

  async function revoke() {
    setBusy(true);
    setError("");
    try {
      await apiFetch(`/v1/registry/invites/${invite.id}/revoke`, {
        method: "POST", body: {}, idempotencyKey: key.current,
      });
      onRevoked();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Не удалось отозвать приглашение");
    } finally { setBusy(false); }
  }

  return <Modal open title="Ссылка-приглашение" onCancel={() => { if (!busy) onClose(); }}
    footer={<Space wrap>
      <Button variant="outline" disabled={busy} onClick={() => void revoke()}>Отозвать приглашение</Button>
      <Button disabled={busy} onClick={() => void copy()}>Скопировать ссылку</Button>
    </Space>}>
    <div className="grid gap-3">
      <Label htmlFor="invite-link">Одноразовая ссылка для регистрации жильца</Label>
      <Input id="invite-link" ref={input} readOnly value={invite.link} onFocus={e => e.target.select()} />
      <p>Действует до <time dateTime={invite.expires_at}>{formatDateTime(invite.expires_at)}</time> по Алматы.</p>
      <a className="underline" href={invite.link} target="_blank" rel="noopener noreferrer">Открыть в Telegram</a>
      {notice && <p role="status">{notice}</p>}
      {error && <Alert showIcon type="error" message={error} />}
    </div>
  </Modal>;
}
