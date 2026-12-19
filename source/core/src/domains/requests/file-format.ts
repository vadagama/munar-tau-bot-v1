import { ApiError } from "../../errors/api.ts";
import { invalid } from "../registry/validation.ts";

export const MAX_FILE_BYTES = 20 * 1024 * 1024;
export const FILE_TYPES: Record<string, string[]> = {
  jpg: ["image/jpeg"],
  jpeg: ["image/jpeg"],
  png: ["image/png"],
  webp: ["image/webp"],
  heic: ["image/heic", "image/heif"],
  mp4: ["video/mp4"],
  mov: ["video/quicktime"],
  webm: ["video/webm"],
  pdf: ["application/pdf"],
  zip: ["application/zip", "application/x-zip-compressed"],
  "7z": ["application/x-7z-compressed"],
  rar: ["application/vnd.rar", "application/x-rar-compressed"],
  doc: ["application/msword"],
  xls: ["application/vnd.ms-excel"],
  ppt: ["application/vnd.ms-powerpoint"],
  docx: [
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ],
  xlsx: ["application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"],
  pptx: [
    "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  ],
  odt: ["application/vnd.oasis.opendocument.text"],
  ods: ["application/vnd.oasis.opendocument.spreadsheet"],
  odp: ["application/vnd.oasis.opendocument.presentation"],
};

export function validateFile(
  filename: unknown,
  size: unknown,
  mime: unknown,
): { filename: string; size: number; mime: string } {
  if (
    typeof filename !== "string" || filename.length > 200 ||
    /[\\/\x00-\x1f]/.test(filename)
  ) invalid("Некорректное имя файла");
  const ext = filename.split(".").pop()?.toLowerCase() ?? "";
  if (
    !Number.isSafeInteger(size) || Number(size) < 1 ||
    Number(size) > MAX_FILE_BYTES || typeof mime !== "string" ||
    !FILE_TYPES[ext]?.includes(mime)
  ) {
    throw new ApiError(
      "FILE_LIMIT",
      "Допустим файл согласованного формата до 20 МиБ",
    );
  }
  return { filename, size: Number(size), mime };
}
