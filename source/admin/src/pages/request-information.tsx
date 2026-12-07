import type { ReactNode } from "react";
import { formatBuildingAddress } from "../../../core/src/locales/registry";
import { DetailSection } from "../components/detail-section";
import { Descriptions } from "../display-ui";

export const REQUEST_KINDS: Record<string, string> = {
  request: "Заявка на работу",
  question: "Вопрос",
  complaint: "Жалоба",
  emergency: "Экстренная ситуация",
};

const REQUEST_SOURCES: Record<string, string> = {
  bot: "Telegram",
  web: "Кабинет",
  admin: "Администратор",
  phone: "Телефон",
  personal: "Лично",
  whatsapp: "WhatsApp",
};

export function RequestInformation({ request, children }: {
  request: Record<string, unknown>;
  children?: ReactNode;
}) {
  const description = String(request.description ?? "");
  const kind = String(request.kind ?? "");
  const source = String(request.source ?? "");
  const place = request.building_id && request.place_label
    ? formatBuildingAddress(request.place_label).replace(/, (квартира|коммерческое помещение|парковочное место|кладовка), /iu, ", $1 ")
    : String(request.place_label ?? request.location_text ?? "Общая территория");

  return <DetailSection title="Информация об обращении">
    {description && <section className="request-message min-w-0" aria-label="Текст обращения жителя">
      <blockquote className="process-card-description">«{description}»</blockquote>
    </section>}
    <Descriptions column={{ xs: 1, sm: 2 }} items={[
      { key: "author", label: "Инициатор", children: String(request.author_name ?? "Не указан") },
      { key: "kind", label: "Вид", children: REQUEST_KINDS[kind] ?? kind },
      { key: "place", label: "Место", children: place },
      { key: "source", label: "Источник", children: REQUEST_SOURCES[source] ?? source },
    ]} />
    {children}
  </DetailSection>;
}
