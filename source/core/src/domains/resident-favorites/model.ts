import type { ApplicationKind } from "../access-applications/settings-catalog.ts";

export const favoriteTypes = ["request", "application"] as const;
export type FavoriteType = typeof favoriteTypes[number];
export const favoriteRoute = "/v1/resident/favorites";

export interface RequestTemplate {
  type: "request";
  kind: string;
  description: string;
  location_text: string;
  premises_id: string | null;
  building_id: string | null;
}

export interface ApplicationTemplate {
  type: "application";
  kind: ApplicationKind;
  variant_id: string | null;
  variant_name: string | null;
  barrier_id: string | null;
  premises_id: string | null;
  target_building_id: string | null;
  entrance: string | null;
  recipient_person_id: string | null;
  plate_number: string | null;
  arrival_mode: "scheduled" | "on_arrival" | null;
  expected_arrival_at: string | null;
  applicant_comment: string | null;
}

export type FavoriteTemplate = RequestTemplate | ApplicationTemplate;

export interface FavoriteItem {
  source_id: string;
  kind: string | null;
  title: string | null;
  object_name: string | null;
  detail: string | null;
}

export interface FavoritePage {
  items: FavoriteItem[];
  next_cursor: string | null;
}
