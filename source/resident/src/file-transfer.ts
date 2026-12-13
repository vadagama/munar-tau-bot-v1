import { apiFetch } from "./api";

export interface ResidentFileTransfer {
  file: File;
  id?: string;
  uploaded?: boolean;
  completed?: boolean;
}

export async function uploadResidentFile(
  ownerType: "request" | "access_application",
  ownerId: string,
  transfer: ResidentFileTransfer,
) {
  const existing = transfer.id;
  const id = existing ?? (await apiFetch<{ attachment_id: string }>("/v1/files/upload-url", {
    method: "POST",
    body: {
      owner_type: ownerType, owner_id: ownerId, ...(ownerType === "request" && { channel: "resident" }),
      filename: transfer.file.name, size: transfer.file.size, mime: transfer.file.type,
    },
  })).attachment_id;
  transfer.id = id;
  if (!transfer.uploaded) {
    if (existing) await apiFetch(`/v1/files/${id}/retry`, { method: "POST" });
    await apiFetch(`/v1/files/${id}/upload`, { method: "POST", file: transfer.file });
    transfer.uploaded = true;
  }
  if (!transfer.completed) {
    await apiFetch(`/v1/files/${id}/complete`, { method: "POST" });
    transfer.completed = true;
  }
  return id;
}

export async function submitResidentRequest(
  request: { id: string; version: number },
  files: ResidentFileTransfer[],
  key: string,
) {
  for (const file of files) await uploadResidentFile("request", request.id, file);
  return apiFetch<{ id: string; number: string }>(`/v1/requests/${request.id}/transitions`, {
    method: "POST", idempotencyKey: key, body: { action: "submit", expected_version: request.version },
  });
}

export async function getResidentMediaUrl(id: string) {
  const { url } = await apiFetch<{ url: string }>(`/v1/files/${id}/url`);
  return url;
}
