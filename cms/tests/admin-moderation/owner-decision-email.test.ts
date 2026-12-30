// Owner is told about admin decisions on the account and on boats (gap found 28.12.2026).
import assert from "node:assert/strict";
import test from "node:test";

import {
  buildOwnerDecisionEmail,
  ownerNotifierFromEnv,
} from "../../dist/src/api/admin-moderation/services/owner-decision-email.js";
import { ownerDecisionFor, createAdminModerationService } from "../../dist/src/api/admin-moderation/services/admin-moderation.js";

const base = { siteUrl: "https://sharmar.me", supportEmail: "support@sharmar.me", comment: null, boatTitle: null, firstName: null };

test("texts in the owner's language with a link to the owner dashboard", () => {
  const ru = buildOwnerDecisionEmail({ ...base, kind: "owner_approved", lang: "ru", firstName: "Дэн" });
  assert.equal(ru.subject, "Ваш аккаунт владельца одобрен — Sharmar");
  assert.match(ru.text, /^Здравствуйте, Дэн!/);
  assert.match(ru.text, /https:\/\/sharmar\.me\/ru\/owner-dashboard/);

  const me = buildOwnerDecisionEmail({ ...base, kind: "boat_published", lang: "me", boatTitle: "Beneteau oceanis 46." });
  assert.equal(me.subject, "Plovilo „Beneteau oceanis 46.“ je objavljeno — Sharmar");
  assert.match(me.text, /https:\/\/sharmar\.me\/me\/owner-dashboard/);

  const en = buildOwnerDecisionEmail({ ...base, kind: "boat_changes_requested", lang: "en", boatTitle: "RIB", comment: "Add a photo of the deck" });
  assert.match(en.text, /Add a photo of the deck/);
  assert.match(en.subject, /“RIB”/);
});

test("rejection names the reason and the support address", () => {
  const msg = buildOwnerDecisionEmail({ ...base, kind: "owner_rejected", lang: "ru", comment: "Документ нечитаем" });
  assert.match(msg.text, /Причина: Документ нечитаем/);
  assert.match(msg.text, /support@sharmar\.me/);
});

test("which decision sends which e-mail", () => {
  assert.equal(ownerDecisionFor({ entityType: "owner_profile", action: "approve" } as never, { profileId: 7, reviewedAt: "t" })?.kind, "owner_approved");
  assert.equal(ownerDecisionFor({ entityType: "owner_profile", action: "verify" } as never, { profileId: 7 })?.kind, "owner_approved");
  assert.equal(ownerDecisionFor({ entityType: "owner_profile", action: "request_changes" } as never, { profileId: 7 })?.kind, "owner_changes_requested");
  assert.equal(ownerDecisionFor({ entityType: "owner_profile", action: "reject" } as never, { profileId: 7 })?.kind, "owner_rejected");
  assert.equal(ownerDecisionFor({ entityType: "owner_profile", action: "start_review" } as never, { profileId: 7 }), null);
  assert.equal(ownerDecisionFor({ entityType: "owner_profile", action: "block" } as never, { profileId: 7 }), null);
  assert.equal(ownerDecisionFor({ entityType: "boat", action: "publish_logical_boat" } as never, { boatDocumentId: "b" })?.kind, "boat_published");
  assert.equal(ownerDecisionFor({ entityType: "boat", action: "reject" } as never, { documentId: "b" })?.kind, "boat_rejected");
  assert.equal(ownerDecisionFor({ entityType: "boat", action: "start_review" } as never, { documentId: "b" }), null);
  assert.equal(ownerDecisionFor({ entityType: "experience", action: "reject" } as never, { documentId: "r" }), null);
});

function rawCms(rows: Record<string, Array<Record<string, unknown>>>) {
  const sqls: string[] = [];
  return {
    sqls,
    cms: {
      db: {
        connection: {
          async raw(sql: string) {
            sqls.push(sql);
            if (sql.includes("up_users")) return { rows: rows.contact ?? [] };
            if (sql.includes("coalesce(owner_user_id")) return { rows: rows.owner ?? [] };
            if (sql.includes("select locale, title from public.boats")) return { rows: rows.titles ?? [] };
            return { rows: [] };
          },
        },
      },
    },
  };
}

const env = { RESEND_API_KEY: "re_test", TRIP_EMAIL_FROM: "Sharmar <no-reply@send.sharmar.me>", PUBLIC_SITE_URL: "https://sharmar.me" };

test("sends one Resend e-mail to the owner with an idempotency key; boat title in the owner's language", async () => {
  const sent: Array<{ url: string; init: RequestInit }> = [];
  const fakeFetch = (async (url: string, init: RequestInit) => {
    sent.push({ url, init });
    return { ok: true } as Response;
  }) as unknown as typeof fetch;
  const { cms } = rawCms({
    owner: [{ user_id: 5 }],
    contact: [{ email: "owner@example.com", first_name: "Дима", preferred_language: "ru" }],
    titles: [{ locale: "en", title: "Swift Trawler 44" }, { locale: "ru", title: "Свифт Траулер 44." }],
  });
  const notify = ownerNotifierFromEnv(cms as never, env as never, fakeFetch);
  const result = await notify({ kind: "boat_published", target: { boatDocumentId: "b1" }, comment: null, eventKey: "boat:b1:t" });
  assert.equal(result, "sent");
  assert.equal(sent.length, 1);
  assert.equal(sent[0].url, "https://api.resend.com/emails");
  const headers = sent[0].init.headers as Record<string, string>;
  assert.equal(headers["idempotency-key"], "owner-decision:boat_published:boat:b1:t");
  const body = JSON.parse(String(sent[0].init.body));
  assert.deepEqual(body.to, ["owner@example.com"]);
  assert.equal(body.subject, "Лодка «Свифт Траулер 44» опубликована — Sharmar");
});

test("without Resend settings or without an owner e-mail nothing is sent", async () => {
  const fakeFetch = (async () => {
    throw new Error("must not be called");
  }) as unknown as typeof fetch;
  const empty = rawCms({});
  assert.equal(await ownerNotifierFromEnv(empty.cms as never, {} as never, fakeFetch)({ kind: "owner_approved", target: { profileId: 1 }, comment: null, eventKey: "k" }), "skipped:not_configured");
  assert.equal(await ownerNotifierFromEnv(empty.cms as never, env as never, fakeFetch)({ kind: "owner_approved", target: { profileId: 1 }, comment: null, eventKey: "k" }), "skipped:no_owner_email");
});

test("a failed e-mail does not undo the decision; the response reports it", async () => {
  const decisions: string[] = [];
  const cms = {
    db: {
      query() {
        return {
          async findOne() {
            return { id: 9, verification_status: "under_review", email_verified: true, whatsapp_verified: true, whatsapp_number: "+38267000001" };
          },
          async findMany() { return []; },
          async update() { decisions.push("updated"); return {}; },
          async create() { return {}; },
        };
      },
      connection: { async raw() { return { rows: [{ count: 1 }] }; } },
      async transaction<T>(callback: () => Promise<T>) { return callback(); },
    },
    documents() { return {}; },
  };
  const service = createAdminModerationService(cms as never, { notifyOwner: async () => "failed" });
  const result = await service.moderate({ entityType: "owner_profile", profileId: 9, action: "approve", actor: "admin" } as never);
  assert.equal(result.ok, true, JSON.stringify(result.body));
  assert.equal(result.body.ownerNotification, "failed");
  assert.deepEqual(decisions, ["updated"]);
});
