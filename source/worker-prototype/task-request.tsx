import { MediaGallery, type MediaItem } from "./media-gallery";

export type RequestDetails = {
  number: string;
  description: string;
  source?: string;
  author?: { name: string; relation?: string; premises?: string };
  materials?: MediaItem[];
};

export function TaskRequest({ request }: { request: RequestDetails }) {
  return <>
    <div className="request-description">
      <span className="detail-meta">{[request.number, request.source].filter(Boolean).join(" · ")}</span>
      <p className="preserve">{request.description}</p>
    </div>
    {request.author && <section className="request-author" aria-labelledby="request-author-heading">
      <h3 id="request-author-heading">Заявитель</h3>
      <p>{request.author.name}</p>
      {(request.author.relation || request.author.premises) && <p className="subtle">{[request.author.relation, request.author.premises].filter(Boolean).join(" · ")}</p>}
    </section>}
    <section className="request-materials" aria-labelledby="request-materials-heading">
      <h3 id="request-materials-heading">Материалы обращения</h3>
      {request.materials?.length ? <MediaGallery items={request.materials} /> : <p className="subtle">Вложений нет.</p>}
    </section>
  </>;
}
