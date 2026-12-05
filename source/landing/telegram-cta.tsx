import * as React from "react";
import { Button } from "@munar/ui";

type Placement = "header" | "hero" | "registration";

export function TelegramCta({ href, placement }: { href: string; placement: Placement }) {
  const header = placement === "header";
  const variant = header ? "link" : placement === "registration" ? "outline" : "default";
  return (
    <Button asChild variant={variant} size={header ? "sm" : "lg"}>
      <a href={href} className={header ? "header-link" : "button"}>
        {placement === "hero" && (
          <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <path d="m21 3-4 18-6-6-4 3v-6L3 9l18-6Z" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
            <path d="m7 12 14-9-10 12" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
          </svg>
        )}
        {header ? "Открыть Telegram" : "Открыть бота в Telegram"} <span aria-hidden="true">↗</span>
      </a>
    </Button>
  );
}
