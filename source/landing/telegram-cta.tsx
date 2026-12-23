import * as React from "react";
import { Button } from "@munar/ui";

const labels = {
  header: "Открыть Telegram",
  hero: "Открыть бота в Telegram",
  registration: "Открыть бота в Telegram",
  support: "Группа в Telegram",
};

type Placement = keyof typeof labels;

export function TelegramCta({ href, placement }: { href: string; placement: Placement }) {
  const header = placement === "header";
  const variant = header ? "link" : placement === "registration" ? "outline" : "default";
  return (
    <Button
      asChild
      variant={variant}
      size={header ? "sm" : "lg"}
      className={header
        ? "h-auto gap-2.5 rounded-none border-b border-primary px-0 py-1.5"
        : "h-auto min-h-14 gap-3 px-[22px] py-3.5 text-[15px] has-[>svg]:px-[22px] motion-reduce:transition-none" +
          (placement === "registration" ? " text-primary" : "")}
    >
      <a href={href} className={header ? "header-link" : "button"}>
        {(placement === "hero" || placement === "support") && (
          <svg className="size-[21px]" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <path d="m21 3-4 18-6-6-4 3v-6L3 9l18-6Z" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
            <path d="m7 12 14-9-10 12" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
          </svg>
        )}
        {labels[placement]} <span aria-hidden="true" className={header ? undefined : "ml-4 text-[22px] font-normal"}>↗</span>
      </a>
    </Button>
  );
}
