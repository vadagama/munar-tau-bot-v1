// deno test --allow-env --allow-net functions/api/resident-premises.integration.ts
// MUNAR_ISOLATED_DB_URL must point to a disposable loopback database with project migrations applied.
import { assert, assertEquals } from "@std/assert";
import { buildJwtKeys } from "../../core/src/auth/jwt.ts";
import { createDbClient } from "../../core/src/db/client.ts";
import { SqlAdminRepo } from "../../core/src/domains/admin/repo.ts";
import { SqlAssistantRepo } from "../../core/src/domains/assistant/repo.ts";
import { SqlAuditRepo } from "../../core/src/domains/audit/repo.ts";
import { SqlEmulationRepo } from "../../core/src/domains/emulation/repo.ts";
import {
  buildActorForProfile,
  findProfileForAuth,
} from "../../core/src/domains/admin/actor-service.ts";
import {
  acceptInvite,
  createInvite,
} from "../../core/src/domains/registrations/service.ts";
import { ScenarioRegistry } from "../../core/src/bot/registry.ts";
import { createTestJwtKeyPair } from "../../core/src/testing/sign-jwt.ts";
import { type ApiDeps, handleWithDeps } from "./index.ts";

Deno.test("APK и бот используют общие помещения, анкеты и приглашения", async () => {
  const url = new URL(
    Deno.env.get("MUNAR_ISOLATED_DB_URL") ?? "postgresql://missing",
  );
  assert(
    ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname),
    "Use a disposable loopback database",
  );
  const db = createDbClient(url.toString(), { max: 4 });
  try {
    const signer = await createTestJwtKeyPair("resident-premises-test");
    const admin = new SqlAdminRepo();
    const terms = {
      version: "local-test",
      ru: "Условия локального теста",
      kk: "Жергілікті сынақ шарттары",
    };
    const deps: ApiDeps = {
      db,
      admin,
      audit: new SqlAuditRepo(),
      assistant: new SqlAssistantRepo(),
      emulation: new SqlEmulationRepo(),
      scenarios: new ScenarioRegistry(),
      jwtKeys: await buildJwtKeys(signer.jwksJson()),
      cabinetOrigin: undefined,
      residentRegistrationTerms: terms,
    };
    const nonce = Date.now() % 10_000_000;
    let account = 0;
    const identity = async (registered: boolean) => {
      const userId = crypto.randomUUID();
      const session = crypto.randomUUID();
      const telegramId = String(300_000_000 + nonce * 10 + ++account);
      await db.query("insert into auth.users(id) values ($1)", [userId]);
      await db.query("insert into auth.sessions(id,user_id) values ($1,$2)", [
        session,
        userId,
      ]);
      await db.query(
        "insert into auth.identities(user_id,provider,provider_id,identity_data) values ($1,'custom:telegram',$2,$3::text::jsonb)",
        [
          userId,
          "subject-" + telegramId,
          JSON.stringify({
            iss: "https://oauth.telegram.org",
            sub: "subject-" + telegramId,
            custom_claims: { id: telegramId },
          }),
        ],
      );
      let personId: string | null = null;
      if (registered) {
        personId = crypto.randomUUID();
        await db.query(
          "insert into person(id,full_name,phone_e164) values ($1,'Local fixture',$2)",
          [personId, "+7" + telegramId],
        );
        await db.query(
          "insert into profile(person_id,telegram_user_id,language,supabase_user_id) values ($1,$2,'ru',$3)",
          [personId, telegramId, userId],
        );
      }
      const token = await signer.sign({
        sub: userId,
        session_id: session,
        exp: Math.floor(Date.now() / 1000) + 600,
      });
      return { userId, personId, token, telegramId };
    };
    type Identity = Awaited<ReturnType<typeof identity>>;
    const path = "/v1/resident/premises";
    const request = (
      who: Identity,
      segment: string,
      body?: object,
      method = "POST",
      key = crypto.randomUUID(),
    ) => {
      return handleWithDeps(
        new Request("http://127.0.0.1/api" + path + segment, {
          method: body ? method : "GET",
          headers: {
            authorization: "Bearer " + who.token,
            "content-type": "application/json",
            "idempotency-key": key,
          },
          ...(body ? { body: JSON.stringify(body) } : {}),
        }),
        deps,
      );
    };
    const json = async <T = Record<string, unknown>>(
      response: Response,
      status = 200,
    ): Promise<T> => {
      const body = await response.json();
      assertEquals(response.status, status, JSON.stringify(body));
      return body as T;
    };
    const [owner, otherOwner, current, fresh, outsider, pending] = await Promise
      .all([
        identity(true),
        identity(true),
        identity(true),
        identity(false),
        identity(true),
        identity(false),
      ]);
    const [house] = await db.query<{ id: string }>(
      "select id from building where code='1' limit 1",
    );
    assert(house);
    const ownerStatus = await json<{ rooms: unknown[] }>(
      await request(outsider, "/accesses"),
    );
    assertEquals(ownerStatus.rooms, []);
    assertEquals((await request(outsider, "/invites", {})).status, 403);
    const room = crypto.randomUUID();
    const number = "Local " + room;
    await db.query(
      "insert into premises(id,building_id,kind,number) values ($1,$2,'apartment',$3)",
      [room, house.id, number],
    );
    await db.query(
      "insert into connection(person_id,premises_id,role,basis,status,confirmed_at) values ($1,$3,'owner','ownership','active',now()),($2,$3,'owner','ownership','active',now())",
      [owner.personId, otherOwner.personId, room],
    );

    const initial = await json<{ premises: { premises_id: string }[] }>(
      await request(owner, ""),
    );
    assert(initial.premises.some((item) => item.premises_id === room));
    const options = await json<{ matches: string[] }>(
      await request(current, "/options?building=%D0%B4%D0%BE%D0%BC-1"),
    );
    assert(options.matches.includes(house.id));

    const input = {
      building_id: house.id,
      kind: "apartment",
      role: "tenant",
      number,
      consent: true,
      terms_version: terms.version,
    };
    const duplicate = await Promise.all([
      request(current, "/applications", input),
      request(current, "/applications", input),
    ]);
    assertEquals(duplicate.map((r) => r.status).sort(), [201, 409]);
    const success = duplicate.find((r) => r.status === 201);
    assert(success);
    const row = await json<{ id: string; version: number }>(success, 201);
    assertEquals(
      (await request(outsider, "/applications/" + row.id)).status,
      404,
    );
    const edited = await json<{ version: number }>(
      await request(current, "/applications/" + row.id, {
        full_name: "Local edited",
        phone_e164: "+7" + current.telegramId,
        language: "kk",
        consent: true,
        terms_version: terms.version,
        expected_version: row.version,
      }, "PATCH"),
    );
    assert(edited.version > row.version);
    const review = await json<{ can_review: boolean; version: number }>(
      await request(owner, "/reviews/" + row.id),
    );
    assert(review.can_review);
    await json(
      await request(owner, "/reviews/" + row.id + "/decision", {
        decision: "approve",
        expected_version: review.version,
      }),
    );
    const dispute = await json<{ can_dispute: boolean; version: number }>(
      await request(otherOwner, "/reviews/" + row.id),
    );
    assert(dispute.can_dispute);
    await json(
      await request(otherOwner, "/reviews/" + row.id + "/decision", {
        decision: "dispute",
        reason: "Local dispute",
        expected_version: dispute.version,
      }),
    );
    const afterDispute = await json<{ premises: { premises_id: string }[] }>(
      await request(current, ""),
    );
    assert(afterDispute.premises.some((item) => item.premises_id === room));

    const revoked = await json<{ id: string; link: string }>(
      await request(owner, "/invites", {}),
      201,
    );
    const revokeKey = crypto.randomUUID();
    await json(
      await request(
        owner,
        "/invites/" + revoked.id + "/revoke",
        {},
        "POST",
        revokeKey,
      ),
    );
    await json(
      await request(
        owner,
        "/invites/" + revoked.id + "/revoke",
        {},
        "POST",
        revokeKey,
      ),
    );
    assertEquals(
      (await request(current, "/invites/preview", { link: revoked.link }))
        .status,
      409,
    );

    const invite = await json<{ id: string; link: string }>(
      await request(owner, "/invites", {}),
      201,
    );
    assertEquals(
      (await request(otherOwner, "/invites/" + invite.id + "/revoke", {}))
        .status,
      404,
    );
    const token = new URL(invite.link).searchParams.get("start")!.slice(7);
    const outsiderActor = await buildActorForProfile(
      admin,
      db,
      await findProfileForAuth(admin, db, outsider.userId),
      new Date(),
    );
    await acceptInvite(deps, outsiderActor, token);
    assertEquals(
      await json(
        await request(outsider, "/invites/accept", { link: invite.link }),
      ),
      { state: "accepted" },
    );
    assertEquals(
      (await request(current, "/invites/accept", { link: invite.link })).status,
      409,
    );

    const ownerActor = await buildActorForProfile(
      admin,
      db,
      await findProfileForAuth(admin, db, owner.userId),
      new Date(),
    );
    const created = await createInvite(deps, ownerActor);
    const link = "https://t.me/munar_tau_user_bot?start=invite_" +
      created.token;
    await db.query(
      "insert into registration(draft,source,telegram_user_id) values ('{}','bot',$1)",
      [pending.telegramId],
    );
    assertEquals(
      await json(await request(pending, "/invites/accept", { link })),
      { state: "review_required" },
    );
    assertEquals(
      (await json(await request(fresh, "/invites/preview", { link }))).state,
      "register",
    );
    const responses = await Promise.all([
      request(fresh, "/invites/accept", {
        link,
        full_name: "Local accepted",
        phone_e164: "+7" + fresh.telegramId,
        language: "ru",
        consent: true,
        terms_version: terms.version,
      }),
      request(fresh, "/invites/accept", {
        link,
        full_name: "Local accepted",
        phone_e164: "+7" + fresh.telegramId,
        language: "ru",
        consent: true,
        terms_version: terms.version,
      }),
    ]);
    for (const response of responses) {
      assertEquals(await json(response), { state: "accepted" });
    }
    const profile = await findProfileForAuth(admin, db, fresh.userId);
    const [approved] = await db.query(
      "select draft->>'terms_version' as version,state,premises_id from registration where person_id=$1",
      [profile.personId],
    );
    assertEquals(approved, {
      version: terms.version,
      state: "approved",
      premises_id: null,
    });
    const [notification] = await db.query(
      "select count(*)::int as count from notification where dedup_key=$1",
      [String(created.id) + ":registered"],
    );
    assertEquals(notification, { count: 1 });
    const accesses = await json<{ candidates: { id: string }[] }>(
      await request(owner, "/accesses"),
    );
    assert(
      accesses.candidates.some((candidate) =>
        candidate.id === profile.personId
      ),
    );
    assertEquals(
      (await request(outsider, "/" + room + "/bindings", {
        person_id: profile.personId,
        role: "tenant",
      })).status,
      404,
    );
    const bound = await json<{ id: string }>(
      await request(owner, "/" + room + "/bindings", {
        person_id: profile.personId,
        role: "tenant",
      }),
      201,
    );
    assertEquals(
      (await request(
        otherOwner,
        "/" + room + "/accesses/" + bound.id + "/revoke",
        { reason: "Local" },
      )).status,
      403,
    );
    const boundDispute = await json(
      await request(otherOwner, "/accesses/" + bound.id + "/dispute", {
        reason: "Local",
      }),
    );
    assertEquals(boundDispute.state, "disputed");
    const [boundLink] = await db.query(
      "select status from connection where id=$1",
      [bound.id],
    );
    assertEquals(boundLink, { status: "active" });
    await json(
      await request(owner, "/" + room + "/accesses/" + bound.id + "/revoke", {
        reason: "Local",
      }),
    );
    const final = await json<{ premises: unknown[] }>(await request(fresh, ""));
    assertEquals(final.premises, []);
  } finally {
    await db.close();
  }
});
