import { Button } from "@munar/ui";
import { InviteLinkDialog, type InviteLink } from "./invite-link-dialog";
import { formatDateTime } from "../lib/format-date";
import { formatPremisesAddress } from "../../../core/src/locales/registry";
import { Alert, Space } from "../display-ui";
import { PageSearch } from "../components/page-controls";
import { ConfigurableTable } from "../components/configurable-table";
import { PageLayout } from "../components/page-layout";
import { TelegramHandle } from "../components/telegram-handle";
import { usePageRefresh } from "@munar/client/use-page-refresh";
import { useEffect, useRef, useState } from "react";

import { ApiClientError, apiFetch } from "@munar/client/api";
import { displayKind, displayRole } from "./registry";
type Row = Record<string, unknown> & Pick<InviteLink, "id" | "expires_at"> & { link?: string | null };
export function InvitesPage() {
  const [items, setItems] = useState<Row[] | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState<string | null>(null),
    [search, setSearch] = useState("");
  const rows = items ?? [];
  const loadVersion = useRef(0);
  const [creating, setCreating] = useState(false);
  const [selected, setSelected] = useState<InviteLink | null>(null);
  const [notice, setNotice] = useState("");
  const createKey = useRef(crypto.randomUUID());

  const load = async () => {
    const version = ++loadVersion.current;
    setBusy(true);
    setError(null);
    try {
      const result = await apiFetch<{ items: Row[] }>("/v1/registrations/invites");
      if (version === loadVersion.current) setItems(result.items);
    } catch (e) {
      if (version !== loadVersion.current) return;
      setItems(null);
      setError(e instanceof Error ? e.message : "Ошибка");
    } finally {
      if (version === loadVersion.current) setBusy(false);
    }
  };
  async function create() {
    setCreating(true);
    setError(null);
    setNotice("");
    try {
      const result = await apiFetch<InviteLink>("/v1/registry/invites", {
        method: "POST", body: {}, idempotencyKey: createKey.current,
      });
      createKey.current = crypto.randomUUID();
      setSelected(result);
      await load();
    } catch (e) {
      // Сервер мог уже создать ссылку по этому ключу, а получатель успел её использовать.
      if (e instanceof ApiClientError && e.code === "INVALID_TRANSITION") createKey.current = crypto.randomUUID();
      setError(e instanceof Error ? e.message : "Не удалось создать приглашение");
    } finally { setCreating(false); }
  }

  usePageRefresh(load, !busy && !creating && !selected);
  useEffect(() => {
    void load();
  }, []);
  const visible = rows.filter((r) => {
    const trim = search.trim().toLocaleLowerCase("ru-RU");
    if (!trim) return true;
    const searchable = [
      r.created_by_name,
      r.created_by_telegram ? `@${String(r.created_by_telegram)}` : "",
      r.building_code,
      displayKind(r.kind),
      r.number,
      displayRole(r.role),
    ].join(" ").toLocaleLowerCase("ru-RU");
    return searchable.includes(trim);
  });
  return (
    <PageLayout title="Приглашения"
      actions={<Button disabled={items === null || creating || busy} onClick={() => void create()}>
        {creating ? "Создаём приглашение…" : "Создать приглашение"}
      </Button>}
      filters={<Space wrap>
        <PageSearch aria-label="Поиск приглашений" placeholder="Кто пригласил, Telegram или помещение"
          value={search} onChange={e => setSearch(e.target.value)} />
      </Space>}>

      {selected && <InviteLinkDialog key={selected.id} invite={selected}
        onClose={() => setSelected(null)} onRevoked={() => {
          setSelected(null);
          setNotice("Приглашение отозвано.");
          void load();
        }} />}
      {notice && <p role="status">{notice}</p>}
      {error && <Alert showIcon type="error" message={error} />}
      <ConfigurableTable storageKey="columns.invites" settingsPlacement="page"
        rowKey="id"
        loading={busy}
        dataSource={visible}
        scroll={{ x: 800 }}
        locale={{ emptyText: rows.length ? "По выбранным условиям ничего не найдено" : "Записей пока нет" }}
        columns={[
          { title: "Пригласил", dataIndex: "created_by_name" },
          {
            title: "Telegram",
            dataIndex: "created_by_telegram",
            render: (v) => <TelegramHandle username={v} />,
          },
          {
            title: "Помещение",
            render: (_, r) =>
              r.kind
                ? formatPremisesAddress(r.building_name ?? r.building_code, r.kind, r.number)
                : "—",
          },
          { title: "Отношение", dataIndex: "role", render: displayRole },
          {
            title: "Состояние",
            dataIndex: "status",
            render: (v) =>
              ({
                active: "Действует",
                used: "Использовано",
                expired: "Истекло",
                revoked: "Отозвано",
              })[String(v)] ?? String(v),
          },
          {
            title: "Действует до",
            dataIndex: "expires_at",
            render: formatDateTime,
          },
          {
            title: "Ссылка",
            dataIndex: "link",
            render: (_, { id, link, expires_at }) => link ? <Button size="sm" variant="outline"
              onClick={() => setSelected({ id, link, expires_at })}>Показать ссылку</Button> : null,
          },
        ]}
      />
    </PageLayout>
  );
}
