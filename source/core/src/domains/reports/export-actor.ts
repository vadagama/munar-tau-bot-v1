import type { DbExecutor } from "../../db/client.ts";
import type { Actor,ActorEmulation } from "../../pdp/types.ts";
import { can } from "../../pdp/evaluate.ts";
import { ApiError } from "../../errors/api.ts";
import { SqlAdminRepo } from "../admin/repo.ts";
import { buildActorForProfile } from "../admin/actor-service.ts";
async function profileActor(exec:DbExecutor,id:string){const repo=new SqlAdminRepo(),profile=await repo.getProfile(exec,id);if(!profile||profile.archivedAt)throw new ApiError("FORBIDDEN");const actor=await buildActorForProfile(repo,exec,profile,new Date());if(actor.person.status!=="active"||actor.profile.isTest!==actor.person.isTest)throw new ApiError("FORBIDDEN");return actor;}
export async function resolveExportActor(exec:DbExecutor,profileId:string,emulation:ActorEmulation|null):Promise<Actor>{
 if(emulation) throw new ApiError("FORBIDDEN");
 const actor=await profileActor(exec,profileId);
 if(!can(actor,"report.export").allow)throw new ApiError("FORBIDDEN");return actor;
}
