// Shared by the authenticated Edge route and the local cabinet preview.
// Only these authored files are read. The directory is outside the public web root.
import { readFile } from "node:fs/promises";

export async function staffGuideResource(directory: URL, photo: string | null) {
  if (photo !== null) {
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(photo) || photo.length > 80) return null;
    try {
      const bytes = await readFile(new URL("assets/" + photo + ".webp", directory));
      return { image: "data:image/webp;base64," + bytes.toString("base64") };
    } catch (error) {
      if ((error as { code?: string }).code === "ENOENT") return null;
      throw error;
    }
  }
  const [articles, markers] = await Promise.all([
    readFile(new URL("articles.html", directory), "utf8"),
    readFile(new URL("markers.json", directory), "utf8"),
  ]);
  return { articles, markers: JSON.parse(markers) };
}
