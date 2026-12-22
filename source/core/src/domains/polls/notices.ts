import type { DbExecutor } from "../../db/client.ts";
import type { Actor } from "../../pdp/types.ts";
import { pollRow,pollResource,serverClock,type PollRow } from "./access.ts";
import { ApiError } from "../../errors/api.ts";
import { audienceEligible, loadAudienceBatch } from "../registry/audience-history.ts";

/** Кандидаты по реестру, право участия — по истории на момент отправки. */
export async function pollRecipientsAt(exec:DbExecutor,poll:PollRow,at:number):Promise<string[]> {
  const candidates=await exec.query<{id:string}>(`select p.id from person p
    join profile f on f.person_id=p.id and f.archived_at is null and f.is_test=p.is_test
    where p.status='active' and p.is_test=$2 and exists (
      select 1 from connection c join premises m on m.id=c.premises_id
      where c.person_id=p.id and c.status='active' and m.status='active'
        and m.is_test=p.is_test and m.building_id=any($1::uuid[])
    )`,[poll.building_ids,poll.is_test]);
  const ids=candidates.map(({id})=>id);
  const intervals=await loadAudienceBatch(exec,{buildingIds:poll.building_ids,isTest:poll.is_test},ids);
  return ids.filter(id=>audienceEligible(intervals.get(id)??[],at));
}

export type PollNoticeEvent = "opened" | "reminder" | "closed" | "canceled";

/** Повторная проверка перед outbox/digest/delivery, без чтения распределения. */
export async function pollNoticeAllowed(exec:DbExecutor,actor:Actor,id:string,event:PollNoticeEvent):Promise<boolean> {
  try{
    if(actor.person.status!=="active")return false;
    const row=await pollRow(exec,id),clock=await serverClock(exec),resource=await pollResource(exec,actor,row,clock.us);
    const r=resource.pollAccess!;
    if(event==="closed")return row.state==="closed" && r.finalParticipant;
    if(event==="canceled")return row.state==="canceled" && r.participant;
    return row.state==="open" && r.member && r.answerOpen &&
      (event==="opened" || (event==="reminder" && !r.participant));
  }catch(error){if(error instanceof ApiError && error.code==="NOT_FOUND")return false;throw error;}
}
