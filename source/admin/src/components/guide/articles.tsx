import { createElement, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { GuidePhoto, type MarkerMap } from "./photo";

export const guideLink = (id?: string) => id ? "/guide#" + id : "/guide";
export const normalize = (value: string) => value.toLocaleLowerCase("ru").replaceAll("ё", "е");

export function readTopics(markup: string) {
  const document = new DOMParser().parseFromString(markup, "text/html");
  return Array.from(document.querySelectorAll("article"), article => {
    const headings = Array.from(article.querySelectorAll<HTMLElement>(":scope > h2, :scope > .walkthrough > h2"));
    headings.forEach((heading, i) => { heading.id ||= article.id + "-step-" + (i + 1); });
    return {
      id: article.id, parent: article.dataset.parent, article, headings,
      title: article.querySelector("h1")?.textContent ?? "",
      text: normalize(article.textContent ?? ""),
      anchors: new Set(Array.from(article.querySelectorAll("[id]"), element => element.id)),
    };
  });
}
export type GuideTopic = ReturnType<typeof readTopics>[number];

type ArticleProps = { markers: MarkerMap; onError: (reason: unknown) => void };
const allowed = new Set(["p", "ol", "li", "h2", "b", "details", "summary", "ul", "section", "small", "strong", "div", "span"]);
function photo(figure: HTMLElement, props: ArticleProps) {
  const shot = figure.dataset.shot ?? "";
  return <GuidePhoto key={shot} shot={shot} caption={figure.querySelector("figcaption")?.textContent ?? ""}
    markers={props.markers[shot] ?? []} onError={props.onError} />;
}

function Walkthrough({ section, ...props }: ArticleProps & { section: HTMLElement }) {
  const [position, setPosition] = useState(0);
  const figures = Array.from(section.querySelectorAll<HTMLElement>(":scope > figure"));
  const current = figures[position];
  return <section className="walkthrough" id={"guide-" + section.id}>
    {Array.from(section.children).filter(node => node.tagName !== "FIGURE").map((node, i) => renderNode(node, i, props))}
    {current && <>
      <div className="walk-controls">
        <button type="button" disabled={!position} onClick={() => setPosition(position - 1)}>Назад</button>
        <select aria-label="Экран процесса" value={position} onChange={event => setPosition(Number(event.target.value))}>
          {figures.map((item, i) => <option key={item.dataset.shot} value={i}>{i + 1}. {item.dataset.screen}</option>)}
        </select>
        <button type="button" disabled={position === figures.length - 1} onClick={() => setPosition(position + 1)}>Далее</button>
      </div>
      <p aria-live="polite" className="walk-meta">Экран {position + 1} из {figures.length} · {current.dataset.role}</p>
      {photo(current, props)}
    </>}
  </section>;
}

// Only render the editorial elements and attributes used in the instructions.
function renderNode(node: Node, key: number, props: ArticleProps): ReactNode {
  if (node.nodeType === Node.TEXT_NODE) return node.textContent;
  if (!(node instanceof HTMLElement)) return null;
  const tag = node.localName;
  if (tag === "figure") return photo(node, props);
  if (node.classList.contains("walkthrough")) return <Walkthrough key={key} section={node} {...props} />;
  const children = Array.from(node.childNodes, (child, i) => renderNode(child, i, props));
  if (tag === "a") {
    const hash = node.getAttribute("href") ?? "";
    return /^#[a-z][a-z0-9-]*$/.test(hash) ? <Link key={key} to={guideLink(hash.slice(1))}>{children}</Link> : children;
  }
  if (!allowed.has(tag)) return null;
  return createElement(tag, {
    key, id: node.id ? "guide-" + node.id : undefined, className: node.className || undefined,
    "aria-label": node.getAttribute("aria-label") ?? undefined,
  }, children);
}

export function ArticleBody({ topic, ...props }: ArticleProps & { topic: GuideTopic }) {
  return <>
    {topic.headings.length > 2 && <details className="on-page">
      <summary>В этой главе</summary>
      <div>{topic.headings.map(heading => <Link key={heading.id} to={guideLink(heading.id)}
        onClick={event => event.currentTarget.closest("details")?.removeAttribute("open")}>{heading.textContent}</Link>)}</div>
    </details>}
    {Array.from(topic.article.childNodes, (node, i) => renderNode(node, i, props))}
  </>;
}
