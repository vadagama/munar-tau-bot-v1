import "@munar/ui/theme.css";
import "./src/styles.css";
import { createRoot } from "react-dom/client";
import { TimeRulesPage } from "./src/pages/time-rules";
const root = document.getElementById("root")!;
const examples: Record<string, string> = {
  first_response: "Первый ответ", task_accept: "Ожидание принятия задания", invite_expiry: "Срок приглашения",
};
const title = examples[new URLSearchParams(location.search).get("rule") ?? ""] ?? "Рабочий график";
if (!import.meta.env.LOCAL_RULE_PREVIEW) {
  root.textContent = "Для предпросмотра запустите Vite с конфигурацией vite.review.ts.";
} else {
  const observer = new MutationObserver(() => {
    const trigger = [...root.querySelectorAll("button")].find(b => b.textContent === title);
    if (trigger) { observer.disconnect(); trigger.click(); }
  });
  observer.observe(root, {childList: true, subtree: true});
  createRoot(root).render(<main className="cabinet-content"><TimeRulesPage /></main>);
}
