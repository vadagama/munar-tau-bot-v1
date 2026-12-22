import { Buffer } from "node:buffer";
import { ApiError } from "../../core/src/errors/api.ts";
import { articles } from "./staff-guide/articles.ts";
import markers from "./staff-guide/markers.json" with { type: "json" };

export async function staffGuideResource(photo: string | null, readPhoto?: (name: string) => Promise<Response>) {
  if (photo === null) return { articles, markers };
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(photo) || !Object.hasOwn(markers, photo)) return null;
  if (!readPhoto) throw new ApiError("INTERNAL", "Хранилище снимков недоступно");
  const response = await readPhoto(photo);
  if (!response.ok) {
    await response.body?.cancel();
    if (response.status === 404) return null;
    throw new ApiError("INTERNAL", "Не удалось загрузить снимок");
  }
  return { image: "data:image/webp;base64," + Buffer.from(await response.arrayBuffer()).toString("base64") };
}
