import { Alert, Card, Space, LoadingPlaceholder, Typography } from "../display-ui";
// Панель AI-ассистента на главной (план S1.2): сворачиваемая карточка рядом с
// «Очередью дня» (очередь не заменяет), на мобильном — во всю ширину сетки.
// Тексты и состояния — по прототипу prototypes/dashboard-library
// (home-assistant.tsx): подсказка, чипы примеров (заполняют поле ввода),
// форма («В DeepSeek отправятся…» + «Спросить»), ответы — под формой с временем,
// при сбое — развёрнутый текст и «Повторить» (решение владельца 26.10.2026).
// Ответ — AssistantMarkdown (HTML не рендерится).

import { useEffect, useRef, useState } from "react";
import { Input } from "../forms-ui";
import { Button } from "../components/cabinet-button";
import { Redo2, Send } from "lucide-react";

import { AssistantMarkdown } from "./assistant-markdown";
import { AssistantTable } from "./assistant-table";
import { useAssistantSocket, type AssistantMessageView } from "./use-assistant-socket";
import { formatDateTime } from "../lib/format-date";
import "./assistant.css";

const OPEN_STORAGE_KEY = "assistant.panel.open";

function readOpen(): boolean {
  try {
    const saved = localStorage.getItem(OPEN_STORAGE_KEY);
    // Первый вход (нет сохранённого выбора) — панель развёрнута: поле ввода
    // должно быть видно сразу, пустая карточка выглядит сломанной.
    return saved === null ? true : saved === "1";
  } catch {
    return true;
  }
}

/** Текст сбоя для блока ошибки: причина от сервера либо общий fallback. */
function failureDescription(message: AssistantMessageView): string {
  if (message.error !== undefined && message.error !== "") return message.error;
  if (message.status === "parked") {
    return "Обработка вопроса приостановлена из-за сбоя сервиса ассистента. Нажмите «Повторить» — попытка будет выполнена заново.";
  }
  return "Ассистент не смог подготовить ответ. Нажмите «Повторить» — попытка будет выполнена заново.";
}

const QUESTION_PROMPTS = ["Что требует внимания?", "Как распределить работу по очередям?", "Составь краткую сводку"];

export function AssistantPanel() {
  const { status, messages, send, retry, reconnect, access } = useAssistantSocket();
  const [open, setOpen] = useState(readOpen);
  const [question, setQuestion] = useState("");
  const threadRef = useRef<HTMLDivElement | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  const dailyLimit = access?.daily_token_limit ?? null;
  const dayUsed = access?.day_used ?? 0;
  // Остаток дневного лимита в шапке (S3.2, решение владельца 26.10.2026):
  // заменяет мини-индикатор-прогрессбар.
  const remaining = dailyLimit !== null ? Math.max(0, dailyLimit - dayUsed) : null;

  useEffect(() => {
    try {
      localStorage.setItem(OPEN_STORAGE_KEY, open ? "1" : "0");
    } catch {
      // Хранилище недоступно — состояние держится до перезагрузки.
    }
  }, [open]);

  const visible = status.kind !== "disabled" && status.kind !== "loading";
  useEffect(() => {
    const thread = threadRef.current;
    if (thread !== null) thread.scrollTop = thread.scrollHeight;
  }, [messages, visible, open]);

  if (status.kind === "disabled" || status.kind === "loading") return null;

  if (status.kind === "limit") {
    return <Alert type="info" showIcon message="Дневной лимит AI-ассистента исчерпан. Все доступные виджеты продолжают работать." />;
  }

  const toggle = (
    <Button
      type="text"
      size="small"
      aria-expanded={open}
      onClick={() => setOpen(value => !value)}
    >
      {open ? "Свернуть" : "Развернуть"}
    </Button>
  );

  const busy = messages.some((m) => m.status === "queued" || m.status === "running");
  const formEnabled = status.kind === "open";

  return (
    <section className="assistant-panel" aria-label="AI-ассистент">
      <Card
        title="AI-ассистент"
        extra={
          <Space size={8}>
            {remaining !== null && (
              <Typography.Text
                type="secondary"
                title="Остаток дневного лимита токенов (05:00→05:00 Алматы)"
              >
                {`Осталось ${remaining.toLocaleString("ru-RU")} из ${dailyLimit!.toLocaleString("ru-RU")}`}
              </Typography.Text>
            )}
            {toggle}
          </Space>
        }
        // Свёрнутая панель без содержимого — только шапка: пустое тело карточки
        // выглядит как сломанный рендер (сообщения статусов остаются видимыми).
        styles={!open && status.kind === "open" ? { body: { display: "none" } } : undefined}
      >
        {status.kind === "unconfigured" && (
          <Typography.Paragraph type="secondary">
            Ассистент включён, но адрес сервиса не настроен в этой сборке кабинета.
          </Typography.Paragraph>
        )}
        {status.kind === "error" && (
          <Alert
            type="error"
            showIcon
            message={status.message}
            action={<Button size="small" onClick={reconnect}>Обновить</Button>}
          />
        )}
        {status.kind === "connecting" && (
          <LoadingPlaceholder label="Подключение к ассистенту" compact />
        )}
        {open && (status.kind === "open" || status.kind === "connecting") && (
          <>
            <Typography.Paragraph className="assistant-hint">
              Помогу оценить текущую нагрузку и выбрать, с чего начать.
            </Typography.Paragraph>
            <Space wrap className="assistant-prompts">
              {QUESTION_PROMPTS.map((text) => (
                <Button
                  key={text}
                  size="small"
                  disabled={busy || !formEnabled}
                  onClick={() => setQuestion(text)}
                >
                  {text}
                </Button>
              ))}
            </Space>
            <form
              className="assistant-form"
              onSubmit={event => {
                event.preventDefault();
                if (!question.trim() || busy) return;
                if (send(question)) setQuestion("");
              }}
            >
              <Input.TextArea
                aria-label="Вопрос ассистенту"
                placeholder="Задайте вопрос по обращениям, заданиям и авариям"
                value={question}
                onChange={e => setQuestion(e.target.value)}
                maxLength={2000}
                autoSize={{ minRows: 1, maxRows: 4 }}
                disabled={busy || !formEnabled}
              />
              <div className="assistant-form-footer">
                <Typography.Text type="secondary" className="assistant-privacy">
                  В DeepSeek отправятся ваш вопрос, количества записей и номера доступных карточек.
                </Typography.Text>
                <Button
                  htmlType="submit"
                  type="primary"
                  icon={<Send aria-hidden="true" />}
                  loading={busy}
                  disabled={!question.trim() || !formEnabled}
                >
                  Спросить
                </Button>
              </div>
            </form>
            {/* Ответы — под формой ввода (решение владельца 26.10.2026). */}
            <div className="assistant-thread" ref={threadRef} aria-live="polite" aria-busy={busy}>
              {messages.map((message) => (
                message.role === "user" ? (
                  <div key={message.messageId} className="assistant-question">
                    <span className="assistant-question-label">Вопрос</span>
                    <div className="assistant-question-text">{message.text}</div>
                    {(message.status === "unanswered" || message.status === "failed" || message.status === "parked") && (
                      <Alert
                        className="assistant-failure"
                        type="error"
                        showIcon
                        message="Не удалось получить ответ"
                        description={
                          <>
                            <Typography.Paragraph className="assistant-failure-text">{failureDescription(message)}</Typography.Paragraph>
                            <Button
                              size="small"
                              icon={<Redo2 aria-hidden="true" />}
                              onClick={() => retry(message)}
                            >
                              Повторить
                            </Button>
                          </>
                        }
                      />
                    )}
                  </div>
                ) : (
                  <div key={message.messageId} className="assistant-answer">
                    <div className="assistant-answer-heading">
                      <h3>Ответ ассистента</h3>
                      {message.at !== undefined && (
                        <Typography.Text type="secondary">{formatDateTime(message.at)}</Typography.Text>
                      )}
                    </div>
                    <AssistantMarkdown text={message.text} sources={message.sources} />
                    {(message.tables ?? []).map((table) => <AssistantTable key={table.id} table={table} />)}
                  </div>
                )
              ))}
              {busy && !messages.some(message => message.role === "assistant" && message.status === "running" && message.text) &&
                <LoadingPlaceholder label="Ассистент готовит ответ" />}
              <div ref={messagesEndRef} />
            </div>
            <Typography.Paragraph type="secondary" className="assistant-note">
              Выводы AI — подсказка. Проверяйте детали в исходных записях.
            </Typography.Paragraph>
          </>
        )}
      </Card>
    </section>
  );
}
