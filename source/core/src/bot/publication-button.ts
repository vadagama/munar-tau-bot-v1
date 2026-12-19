import { messageButton } from "../templates/message.ts";
import type { TemplateStore } from "../templates/store.ts";
import type { InlineButton } from "./keyboard.ts";
import type { Lang } from "./text.ts";

export function publicationButton(store: TemplateStore | undefined, lang: Lang, id: string): InlineButton {
  return {
    text: messageButton(store, lang, "notices.resident_card.open", "open"),
    data: `https://osi-resident.pages.dev/?open=publication_${encodeURIComponent(id)}`,
    webApp: true,
  };
}
