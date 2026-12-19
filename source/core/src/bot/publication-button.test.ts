import { expect, it } from "vitest";
import { publicationButton } from "./publication-button.ts";
import { residentCardRoute } from "./resident-card-route.ts";
import { inlineMarkup } from "./keyboard.ts";

it.each([["ru", "Открыть в приложении"], ["kk", "Қолданбада ашу"]] as const)(
  "кнопка %s открывает карточку указанной публикации",
  (lang, text) => {
    const id = "58d6f044-af6c-47e4-ab92-8a35e40728da";
    const button = publicationButton(undefined, lang, id);
    expect(inlineMarkup([[button]])).toEqual({
      inline_keyboard: [[{ text, web_app: { url: button.data } }]],
    });
    expect(residentCardRoute(new URL(button.data).searchParams.get("open"))).toBe("#publications/" + id);
    expect(residentCardRoute("publication_bad-id")).toBe("");
  },
);
