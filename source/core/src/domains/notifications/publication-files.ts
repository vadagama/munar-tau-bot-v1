import { esc } from "../../bot/text.ts";
import type { DbExecutor } from "../../db/client.ts";
import { ApiError } from "../../errors/api.ts";
import type { Actor } from "../../pdp/types.ts";
import type { RegistryDeps } from "../registry/service.ts";
import { fileUrl, type FileStorage } from "../requests/files.ts";
import type { EventType } from "./policy.ts";
import type { NoticeOptions } from "./service.ts";

interface FileSource {
  id: string;
  filename: string;
  mime: string;
  bucket: string;
  storage_path: string;
  source: "publication" | "document";
}

export interface PublicationDeliveryFile {
  filename: string;
  mime: string;
  url: string;
}

export function isPublicationImage(mime: string) {
  return mime.toLowerCase().startsWith("image/");
}

async function publicationFiles(exec: DbExecutor, publicationId: string, financialVersionId?: string, fileId?: string) {
  const rows = await exec.query<FileSource>(
    `with selected as (
      select attachment_id, 'publication' as source from publication_attachment
      where publication_id=$1 and $2::uuid is null
      union all
      select file.id, 'document' from document_version v
      cross join lateral (values (v.attachment_id), (v.signed_attachment_id)) file(id)
      where v.id in (
        select document_version_id from publication_document
        where publication_id=$1 and $2::uuid is null
        union
        select p.document_version_id from financial_package_document p
        join financial_publication_version f on f.id=p.financial_version_id
        where f.publication_id=$1 and f.id=$2 and f.published_at is not null and p.disclosed
      )
    )
    select distinct on(a.id) a.id,a.filename,a.mime,a.bucket,a.storage_path,s.source
    from selected s join attachment a on a.id=s.attachment_id
    where a.status='complete' and a.discarded_at is null and ($3::uuid is null or a.id=$3)
    order by a.id,s.source`,
    [publicationId, financialVersionId ?? null, fileId ?? null],
  );
  return rows.filter(file => !isPublicationImage(file.mime));
}

/** Each attachment has an independent lease and retries without resending the text. */
export async function enqueuePublicationFiles(
  exec: DbExecutor,
  profileId: string,
  key: string,
  type: EventType,
  ref: NoticeOptions,
  priority: number,
) {
  if (!ref.publicationId || (type !== "publication" && type !== "work.report")) return;
  const rows = await publicationFiles(exec, ref.publicationId, ref.financialVersionId);
  if (!rows.length) return;
  const files = rows.map(file => ({
    key: `${key}:file:${file.id}`,
    text: esc(file.filename),
    ref: { ...ref, publicationAttachmentId: file.id, buildingIds: ref.buildingIds ?? [] },
  }));
  await exec.query(
    `insert into notification(telegram_user_id,text,dedup_key,recipient_person_id,channel,event_type,event_ref,priority,audience,is_test,bot,created_at)
     select p.telegram_user_id,f->>'text',f->>'key',p.person_id,case when p.is_test then 'simulator' else 'telegram' end,
        $3,f->'ref',$4,'publication',p.is_test,'resident',clock_timestamp()
     from profile p cross join jsonb_array_elements($2::text::jsonb) f
     where p.id=$1 on conflict(dedup_key) do nothing`,
    [profileId, JSON.stringify(files), type, priority],
  );
}

/** Call only after noticeAllowed has rechecked the recipient and exact release. */
export async function resolvePublicationFile(
  deps: RegistryDeps,
  storage: FileStorage,
  actor: Actor,
  ref: NoticeOptions,
): Promise<PublicationDeliveryFile | null> {
  if (!ref.publicationId || !ref.publicationAttachmentId) return null;
  const [file] = await publicationFiles(deps.db, ref.publicationId, ref.financialVersionId, ref.publicationAttachmentId);
  if (!file) return null;
  try {
    const url = file.source === "document"
      ? String((await fileUrl(deps, storage, actor, file.id)).url)
      : await storage.sign(file.bucket, file.storage_path, 300);
    return { filename: file.filename, mime: file.mime, url };
  } catch (error) {
    if (error instanceof ApiError && ["NOT_FOUND", "FORBIDDEN"].includes(error.code)) return null;
    throw error;
  }
}
