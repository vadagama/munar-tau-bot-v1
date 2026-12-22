import type { ReactNode } from "react";
import { Card, CardHeader, CardContent } from "@munar/ui";
import "./detail-section.css";

export function DetailSection({ id, title, children }: { id?: string; title: string; children: ReactNode }) {
  return (
    <section id={id} aria-label={title} className="detail-section">
      <Card className="gap-0 overflow-hidden py-0">
        <CardHeader className="border-b bg-muted px-4 py-3">
          <h3 className="detail-section__title">{title}</h3>
        </CardHeader>
        <CardContent className="flex flex-col gap-4 p-4">{children}</CardContent>
      </Card>
    </section>
  );
}
