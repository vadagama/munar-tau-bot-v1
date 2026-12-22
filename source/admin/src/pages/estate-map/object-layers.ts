import { barrierCoordinates, parseBarrierCoordinates } from "../../../../core/src/domains/access-applications/barrier-coordinates";
import { mapBuildings, resolveMapBuilding } from "./buildings";

export type Layer = "buildings" | "barriers" | "parking" | "storage" | "commercial";
type MarkerLayer = Exclude<Layer, "buildings">;
type Point = { x: number; y: number };
export type Premise = { building_id: string; kind: string; number: string };
export type Barrier = { kind?: string; name: string; building_id?: string; location?: string; latitude?: number; longitude?: number };
export type MapMarker = Point & { layer: MarkerLayer; names: string[] };

export function labelPosition(points: string): Point {
  const pairs = points.split(" ").map(pair => pair.split(",").map(Number));
  const center = (axis: number) => {
    const values = pairs.map(pair => pair[axis]!);
    return (Math.min(...values) + Math.max(...values)) / 2;
  };
  return { x: center(0), y: center(1) };
}

// Локальная линейная привязка североориентированной подложки по центрам домов
// Цветочная 164 и Сейдимбека 300/1 (OpenStreetMap ways 310862069, 250299747).
// Пиксели на изображении шириной 1500: (304,129) и (962,12).
function mapPoint(latitude: number, longitude: number): Point {
  const scale = 7672 / 1500;
  return {
    x: -2354 + scale * (304 + (longitude - 76.8499334) * 658 / (76.8557589 - 76.8499334)),
    y: -318 + scale * (129 - (latitude - 43.1930177) * 117 / (43.1937671 - 43.1930177)),
  };
}

export function registryMarkers(buildings: Record<string, unknown>[], premises: Premise[], barriers: Barrier[]) {
  const centers = new Map<string, Point>();
  for (const building of mapBuildings) {
    const id = resolveMapBuilding(building, buildings);
    if (id) centers.set(id, labelPosition(building.points));
  }
  const markers = new Map<string, MapMarker>();
  const unplaced: Partial<Record<MarkerLayer, number>> = {};
  function add(layer: MarkerLayer, name: string, point?: Point) {
    if (!point || point.x < -2354 || point.x > 5318 || point.y < -318 || point.y > 3970) {
      unplaced[layer] = (unplaced[layer] ?? 0) + 1;
      return;
    }
    const key = [layer, point.x, point.y].join(":");
    const marker = markers.get(key);
    if (marker) marker.names.push(name);
    else markers.set(key, { ...point, layer, names: [name] });
  }
  for (const row of premises) {
    const layer = row.kind === "parking_slot" ? "parking" : row.kind;
    if (layer === "parking" || layer === "storage" || layer === "commercial")
      add(layer, String(row.number), centers.get(row.building_id));
  }
  for (const row of barriers) {
    if (row.kind && row.kind !== "barrier" && row.kind !== "parking_gate") continue;
    const gps = barrierCoordinates(row.latitude, row.longitude) ?? parseBarrierCoordinates(row.location ?? "");
    add(row.kind === "parking_gate" ? "parking" : "barriers", row.name,
      gps ? mapPoint(gps.latitude, gps.longitude) : centers.get(row.building_id ?? ""));
  }
  return { markers: [...markers.values()], unplaced };
}
