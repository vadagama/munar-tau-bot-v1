import { useLayoutEffect, useRef, useState } from "react";
import { Alert, List, Space, Tag, Typography } from "../display-ui";
import { Button } from "../components/cabinet-button";
import { DetailSection } from "../components/detail-section";
import { Input, Upload } from "../forms-ui";
import { Tabs } from "../interactive-ui";
import { apiFetch } from "@munar/client/api";
import { formatDateTime } from "../lib/format-date";
import { ActionPanel } from "./action-panel";

type Row = Record<string, unknown>;
type Operation = "send" | "upload" | "visibility";

export function useRequestConversation(
  card: Row | null,
  refresh: () => Promise<void>,
  disabled: boolean,
  personId: string | undefined,
) {
  const id = card?.id;
  const manage = card?.can_manage === true;
  const [channel, setChannel] = useState("resident");
  const [message, setMessage] = useState("");
  const [attachments, setAttachments] = useState<string[]>([]);
  const [visibilityTarget, setVisibilityTarget] = useState<Row | null>(null);
  const [busy, setBusy] = useState<Operation | null>(null);
  const [error, setError] = useState<string | null>(null);
  const operation = useRef<Operation | null>(null);
  const messageKey = useRef(crypto.randomUUID());
  const draftMessages = useRef<Record<string, string>>({});
  const generation = useRef(0);
  const reportError = (e: unknown) => setError(e instanceof Error ? e.message : "Ошибка запроса");

  function reset() {
    generation.current++;
    operation.current = null;
    draftMessages.current = {};
    messageKey.current = crypto.randomUUID();
    setChannel("resident");
    setMessage("");
    setAttachments([]);
    setVisibilityTarget(null);
    setBusy(null);
    setError(null);
  }

  useLayoutEffect(() => {
    reset();
    return () => { generation.current++; };
  }, [id, personId, manage]);

  async function run(kind: Operation, work: (current: () => boolean) => Promise<void>) {
    if (!id || disabled || operation.current) return;
    const epoch = generation.current;
    const current = () => epoch === generation.current;
    operation.current = kind;
    setBusy(kind);
    setError(null);
    try {
      await work(current);
    } catch (e) {
      if (current()) reportError(e);
    } finally {
      if (current()) {
        operation.current = null;
        setBusy(null);
      }
    }
  }

  function send() {
    if (card?.can_comment === false || (!message.trim() && !attachments.length)) return;
    void run("send", async current => {
      await apiFetch(`/v1/requests/${id}/messages`, {
        method: "POST",
        body: { text: message, channel, attachments },
        idempotencyKey: messageKey.current,
      });
      if (!current()) return;
      messageKey.current = crypto.randomUUID();
      delete draftMessages.current[channel];
      setMessage("");
      setAttachments([]);
      await refresh();
    });
  }

  async function upload(file: File, retryId?: string) {
    if (card?.can_comment === false || (!retryId && attachments.length >= 10)) return false;
    await run("upload", async current => {
      try {
        const result = retryId
          ? await apiFetch<{ attachment_id: string }>(`/v1/files/${retryId}/retry`, { method: "POST" })
          : await apiFetch<{ attachment_id: string }>("/v1/files/upload-url", {
            method: "POST",
            body: { owner_type: "request", owner_id: id, bucket: channel, filename: file.name, size: file.size, mime: file.type },
          });
        if (!current()) return;
        // FIL-02: оставляем привязку, чтобы сообщение можно было отправить с неполным вложением.
        if (!retryId) {
          setAttachments(old => [...old, result.attachment_id]);
          messageKey.current = crypto.randomUUID();
        }
        await apiFetch(`/v1/files/${result.attachment_id}/upload`, { method: "POST", file });
        await apiFetch(`/v1/files/${result.attachment_id}/complete`, { method: "POST" });
      } finally {
        if (current()) await refresh();
      }
    });
    return false;
  }

  const channelAttachments = ((card?.attachments as Row[] | undefined) ?? []).filter((file) =>
    file.bucket === channel
  );
  const section = card && <DetailSection title="Переписка">
    {error && !visibilityTarget && <Alert role="alert" type="error" showIcon message={error} />}
    <Tabs
      activeKey={channel}
      onChange={(value) => {
        if (disabled || busy) return;
        if (attachments.length) {
          setError(
            "Сначала отправьте принятые вложения в выбранный канал",
          );
          return;
        }
        draftMessages.current[channel] = message;
        setMessage(draftMessages.current[value] ?? "");
        messageKey.current = crypto.randomUUID();
        setChannel(value);
      }}
      items={[
        { key: "resident", label: "Жителю" },
        ...(manage ? [{ key: "internal", label: "Внутреннее" }] : []),
      ]}
    />
    {channel === "internal" && (
      <Alert
        type="warning"
        showIcon
        message="Внутреннее сообщение: житель его не увидит"
      />
    )}
    <List
      locale={{ emptyText: "В этом канале пока нет сообщений" }}
      dataSource={((card.messages as Row[] | undefined) ?? []).filter((m) =>
        m.channel === channel
      ).reverse()}
      renderItem={(m) => (
        <List.Item
          key={String(m.id)}
          className="request-message-row"
          actions={manage
            ? [
              <Button
                key="visibility"
                disabled={disabled || !!busy}
                size="small"
                onClick={() => { setError(null); setVisibilityTarget(m); }}
              >
                {m.restricted_at ? "Показать" : "Скрыть"}
              </Button>,
            ]
            : []}
        >
          <List.Item.Meta
            title={<span className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span>{formatDateTime(m.created_at)}</span>
              {!!m.restricted_at && <Tag color="red">Скрыто</Tag>}
            </span>}
            description={
              <Typography.Paragraph style={{ whiteSpace: "pre-wrap" }}>
                <em>{String(m.author_name ?? "Автор не указан")}</em>{": "}
                <span>{String(m.text)}</span>
              </Typography.Paragraph>
            }
          />
        </List.Item>
      )}
    />
    {channelAttachments.length > 0 && <List
      size="small"
      dataSource={channelAttachments}
      renderItem={(a) => (
        <List.Item>
          <Space>
            <Typography.Text>{String(a.filename)}</Typography.Text>
            {a.status === "complete"
              ? (
                <Button disabled={disabled || !!busy}
                  size="small"
                  onClick={async () => {
                    try {
                      const r = await apiFetch<{ url: string }>(
                        `/v1/files/${a.id}/url`,
                      );
                      window.open(
                        r.url,
                        "_blank",
                        "noopener,noreferrer",
                      );
                    } catch (e) {
                      reportError(e);
                    }
                  }}
                >
                  Скачать
                </Button>
              )
              : (
                <Space>
                  <Tag color="orange">Не сохранено</Tag>
                  <Upload
                    beforeUpload={(file) => upload(file, String(a.id))}
                    showUploadList={false}
                    disabled={disabled || !!busy || card.can_comment === false}
                  >
                    <Button size="small">Загрузить повторно</Button>
                  </Upload>
                </Space>
              )}
          </Space>
        </List.Item>
      )}
    />}
    <Input.TextArea
      disabled={disabled || !!busy || card.can_comment === false}
      aria-label="Текст сообщения"
      value={message}
      onChange={(e) => {
        setMessage(e.target.value);
        messageKey.current = crypto.randomUUID();
      }}
      maxLength={10000}
      rows={3}
      placeholder={channel === "internal"
        ? "Служебное обсуждение"
        : "Сообщение жителю"}
    />
    <Space wrap>
      <Button
        type="primary"
        loading={busy === "send"}
        disabled={disabled || card.can_comment === false || !!busy ||
          (!message.trim() && !attachments.length)}
        onClick={() => void send()}
      >
        Отправить
      </Button>
      <Upload
        beforeUpload={(file) => upload(file)}
        showUploadList={false}
        disabled={disabled || !!busy || card.can_comment === false || attachments.length >= 10}
      >
        <Button loading={busy === "upload"}>Добавить файл</Button>
      </Upload>
      <Typography.Text type="secondary">
        До 10 файлов по 20 МиБ. Антивирусная проверка не выполняется.
      </Typography.Text>
    </Space>
  </DetailSection>;
  const restoring = !!visibilityTarget?.restricted_at;
  const restriction = <ActionPanel open={manage && !!visibilityTarget} title={restoring ? "Показать сообщение" : "Скрыть сообщение"}
    busy={busy === "visibility"} error={error} onCancel={() => { setVisibilityTarget(null); setError(null); }}
    okText={restoring ? "Показать" : "Скрыть"} onOk={() => {
      if (!manage || !visibilityTarget) return;
      void run("visibility", async current => {
        const action = restoring ? "restore" : "restrict";
        await apiFetch(`/v1/requests/${id}/messages/${visibilityTarget.id}/${action}`, {
          method: "POST",
          body: restoring ? {} : { reason: "Ограничение ошибочно раскрытого сообщения администратором" },
        });
        if (!current()) return;
        await refresh();
        if (current()) setVisibilityTarget(null);
      });
    }}>
    <Typography.Paragraph className="whitespace-pre-wrap [overflow-wrap:anywhere]">{String(visibilityTarget?.text ?? "")}</Typography.Paragraph>
    {restoring
      ? <Typography.Paragraph>Сообщение и его вложения снова будут доступны в исходном канале.</Typography.Paragraph>
      : <Alert type="warning" showIcon message="Уже доставленные копии отозвать нельзя." />}
  </ActionPanel>;
  return {
    busy: !!busy, reset, section, restriction,
    hasUnsavedChanges: () => !!message.trim() || attachments.length > 0 || Object.values(draftMessages.current).some(text => text.trim()),
  };
}
