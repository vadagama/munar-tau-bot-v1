export interface BarrierCoordinates {
  latitude: number;
  longitude: number;
}

export function barrierAllowsCoordinates(kind: unknown): boolean {
  return kind === "barrier" || kind === "wicket";
}

export function barrierCoordinates(latitude: unknown, longitude: unknown): BarrierCoordinates | null {
  if (typeof latitude !== "number" || !Number.isFinite(latitude) || Math.abs(latitude) > 90 ||
      typeof longitude !== "number" || !Number.isFinite(longitude) || Math.abs(longitude) > 180) return null;
  return { latitude, longitude };
}

export function parseBarrierCoordinates(value: string): BarrierCoordinates | null {
  const match = /^\s*([+-]?\d+(?:\.\d+)?)\s*,\s*([+-]?\d+(?:\.\d+)?)\s*$/u.exec(value);
  return match ? barrierCoordinates(Number(match[1]), Number(match[2])) : null;
}
