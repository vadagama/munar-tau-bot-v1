import type { DbExecutor } from "../../db/client.ts";
import { can } from "../../pdp/evaluate.ts";
import type { Actor } from "../../pdp/types.ts";
import { publicFinancialHeads } from "./financial-access.ts";

export async function residentFeed(db: DbExecutor, actor: Actor) {
  const resident = { ...actor, assignments: [] };
  // Проверяем адресата сразу для всех домов, без отдельного запроса на каждую карточку.
  const rows = await db.query<{
    id: string; title: string; body: string; kind: string; published_at: string;
    is_test: boolean; building_ids: string[]; member: boolean;
  }>(`select p.id,p.title,p.body,p.kind,p.published_at,p.is_test,
      array_agg(s.building_id) as building_ids, bool_or(m.building_id is not null) as member
    from publication p join publication_scope s on s.publication_id=p.id
    left join (select distinct r.building_id from connection c join premises r on r.id=c.premises_id
      where c.person_id=$1 and c.status='active' and r.is_test=$2) m on m.building_id=s.building_id
    where p.is_test=$2 and (p.state='published' or (p.kind='financial_report' and p.state<>'deleted'))
    group by p.id order by p.id`, [actor.person.id, actor.person.isTest]);
  const ids = rows.filter(row => row.kind === "financial_report").map(row => row.id);
  const heads = new Map((await publicFinancialHeads(db, resident, ids)).map(head => [head.publication_id, head]));
  return rows.flatMap(row => {
    const financial = row.kind === "financial_report";
    const release = financial ? heads.get(row.id) : row;
    if (!release || !can(resident, "publication.read", { publicationAccess: {
      buildingIds: release.building_ids, isTest: row.is_test, financial, published: true,
      owner: financial, member: !financial && row.member,
    } }).allow) return [];
    return [{ id: row.id, title: release.title, body: release.body, date: new Date(release.published_at).getTime() }];
  }).sort((a, b) => b.date - a.date).map(({ id, title, body }) => ({ id, title, body }));
}
