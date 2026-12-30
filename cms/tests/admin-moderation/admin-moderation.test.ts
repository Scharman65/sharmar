import assert from "node:assert/strict";
import test from "node:test";

import { createAdminModerationService } from "../../dist/src/api/admin-moderation/services/admin-moderation.js";

type JsonObject = Record<string, unknown>;

function fakeCms(params?: {
  boatStatus?: string;
  ownerStatus?: string;
	  locales?: string[];
	  mediaCount?: number;
	  routeMediaCount?: number;
	  documentCount?: number;
	  includeRoutes?: boolean;
	  routeLocales?: string[];
	  routeIncomplete?: boolean;
	  boatMissingMarina?: boolean;
	  publishFailure?: boolean;
	  publishedLocales?: string[];
	  routeLatestStatus?: string;
	  whatsappVerified?: boolean;
	  boatTextRows?: Array<Record<string, unknown>>;
	  routeMaxGuests?: number | null;
	  routeTextRows?: Array<Record<string, unknown>>;
	  whatsappNumber?: string | null;
	  emailVerified?: boolean;
	  staleRoutePublishedRow?: boolean;
	}) {
	  const calls: Array<{ name: string; payload: unknown }> = [];
	  const locales = params?.locales ?? ["ru", "en", "sr-Latn-ME"];
	  const routeLocales = params?.routeLocales ?? ["ru", "en", "sr-Latn-ME"];

  const boatRows = locales.map((locale, index) => ({
	    id: index + 1,
	    documentId: "boat-doc",
	    locale,
	    publishedAt: params?.publishedLocales?.includes(locale) ? "2026-07-01T00:00:00.000Z" : null,
    title: `Boat ${locale}`,
    slug: `boat-${locale}`,
	    moderation_status: params?.publishedLocales?.includes(locale) ? "published" : params?.boatStatus ?? "submitted",
	    owner_user_id: 10,
	    created_by_id: 10,
	    capacity: 10,
	    home_marina: params?.boatMissingMarina
	      ? null
	      : { id: 30, documentId: "marina-doc", name: "Porto Montenegro" },
	  }));

	  const experienceRows = params?.includeRoutes === false
	    ? []
	    : routeLocales.map((locale, index) => ({
	        id: index + 101,
	        documentId: "petrovac-route",
	        locale,
	        publishedAt: null,
	        title: params?.routeIncomplete && locale === "en" ? "" : `Petrovac ${locale}`,
	        slug: `petrovac-${locale}`,
	        duration_hours: 6,
	        max_guests: params?.routeMaxGuests === undefined ? 8 : params.routeMaxGuests,
	        price: 500,
	        currency: "EUR",
	        is_active: false,
	        updatedAt: "2026-07-01T00:00:00.000Z",
	        boat: boatRows[0],
	      }));
	  if (params?.staleRoutePublishedRow) {
	    // Old published copy left by an earlier site version: Russian title, no boat link, no guest limit.
	    experienceRows.push({
	      id: 199,
	      documentId: "petrovac-route",
	      locale: "en",
	      publishedAt: "2026-08-02T12:00:00.000Z",
	      title: "Петровац",
	      slug: "petrovac-old",
	      duration_hours: 6,
	      max_guests: null,
	      price: 500,
	      currency: "EUR",
	      is_active: true,
	      updatedAt: "2026-08-02T12:00:00.000Z",
	      boat: null,
	    } as never);
	  }

  const ownerProfile = {
    id: 20,
    verification_status: params?.ownerStatus ?? "approved",
    // Owner approval needs a verified e-mail and WhatsApp (rule added after these tests were written).
    email_verified: params?.emailVerified ?? true,
    whatsapp_verified: params?.whatsappVerified ?? true,
    whatsapp_number: params?.whatsappNumber === undefined ? "+38267000001" : params.whatsappNumber,
    documents_uploaded_at: "2026-07-01T00:00:00.000Z",
    verified_at: null,
    rejected_at: null,
    rejection_reason: null,
  };

  const cms = {
    db: {
      query(uid: string) {
        return {
	          async findMany() {
	            calls.push({ name: `${uid}.findMany`, payload: null });
	            if (uid === "api::moderation-event.moderation-event" && params?.routeLatestStatus) {
	              return [
	                {
	                  id: 500,
	                  action: params.routeLatestStatus,
	                  previous_status: "under_review",
	                  new_status: params.routeLatestStatus,
	                  occurred_at: "2026-07-02T00:00:00.000Z",
	                  metadata: {
	                    subjectEntityType: "experience",
	                    subjectDocumentId: "petrovac-route",
	                  },
	                },
	              ];
	            }
	            if (uid === "api::boat.boat") return boatRows;
	            if (uid === "api::experience.experience") return experienceRows;
	            return [];
	          },
          async findOne() {
            calls.push({ name: `${uid}.findOne`, payload: null });
            return uid === "api::owner-profile.owner-profile"
              ? ownerProfile
              : null;
          },
          async update(payload: unknown) {
            calls.push({ name: `${uid}.update`, payload });
            return {};
          },
          async create(payload: unknown) {
            calls.push({ name: `${uid}.create`, payload });
            return {};
          },
        };
      },
      connection: {
        async raw(sql: string) {
          if (sql.includes("owner_profiles_user_lnk")) {
            return {
              rows: [
                {
                  id: 20,
                  verification_status:
                    params?.ownerStatus ?? "approved",
                },
              ],
            };
          }

          if (
            sql.includes("api::owner-profile.owner-profile")
          ) {
            return {
              rows: [
                {
                  count: params?.documentCount ?? 1,
                },
              ],
            };
          }

	          if (sql.includes("api::boat.boat")) {
	            return {
	              rows: [
	                {
	                  count: params?.mediaCount ?? 1,
	                },
	              ],
	            };
	          }

	          if (sql.includes("api::experience.experience")) {
	            return {
	              rows: [
	                {
	                  count: params?.routeMediaCount ?? 1,
	                },
	              ],
	            };
	          }

          if (sql.includes("from public.boats where document_id")) {
            return { rows: params?.boatTextRows ?? [] };
          }

          if (sql.includes("from public.experiences where document_id")) {
            return { rows: params?.routeTextRows ?? [] };
          }

          return { rows: [] };
        },
      },
      async transaction<T>(callback: () => Promise<T>) {
        calls.push({ name: "transaction", payload: null });
        return callback();
      },
    },
    documents(uid: string) {
      return {
        async update(payload: unknown) {
          calls.push({ name: `${uid}.documents.update`, payload });
          return {};
        },
	        async publish(payload: unknown) {
	          calls.push({ name: `${uid}.documents.publish`, payload });
	          if (params?.publishFailure && uid === "api::experience.experience") {
	            throw new Error("publish_failed");
	          }
	          return {};
	        },
        async unpublish(payload: unknown) {
          calls.push({ name: `${uid}.documents.unpublish`, payload });
          return {};
        },
      };
    },
  };

  return { cms, calls };
}

test("start review updates every locale and writes an audit event", async () => {
  const { cms, calls } = fakeCms({
    boatStatus: "submitted",
  });

  const service = createAdminModerationService(cms as never);
  const result = await service.moderate({
    entityType: "boat",
    documentId: "boat-doc",
    action: "start_review",
    actor: "runtime-admin",
  });

  assert.equal(result.ok, true);
  assert.equal((result.body as JsonObject).moderationStatus, "under_review");
  assert.equal(
    calls.filter((call) =>
      call.name.endsWith("documents.update")
    ).length,
    3
  );
  assert.equal(
    calls.some(
      (call) =>
        call.name ===
        "api::moderation-event.moderation-event.create"
    ),
    true
  );
});

test("publish requires approved owner, three locales and media", async () => {
  // Publishing one locale of a boat is refused: boats are published only together with all
  // locales and their routes (publish_logical_boat).
  let result = await createAdminModerationService(fakeCms({ boatStatus: "approved" }).cms as never).moderate({
    entityType: "boat",
    documentId: "boat-doc",
    action: "publish",
    actor: "runtime-admin",
  });
  assert.equal(result.ok, false);
  assert.equal(result.body.code, "unified_publication_required");

  const missingLocale = fakeCms({ boatStatus: "approved", locales: ["ru", "en"] });
  result = await createAdminModerationService(missingLocale.cms as never).moderate({
    entityType: "boat",
    documentId: "boat-doc",
    action: "publish_logical_boat",
    actor: "runtime-admin",
  });
  assert.equal(result.ok, false);
  assert.equal(result.body.code, "unified_publication_blocked");
  assert.ok((result.body.blockers as string[]).includes("required_boat_locales_missing"));
  assert.equal(missingLocale.calls.some((call) => call.name.endsWith("documents.publish")), false);

  const missingMedia = fakeCms({ boatStatus: "approved", mediaCount: 0 });
  result = await createAdminModerationService(missingMedia.cms as never).moderate({
    entityType: "boat",
    documentId: "boat-doc",
    action: "publish_logical_boat",
    actor: "runtime-admin",
  });
  assert.equal(result.ok, false);
  assert.ok((result.body.blockers as string[]).includes("boat_media_required"));

  const notApprovedOwner = fakeCms({ boatStatus: "approved", ownerStatus: "under_review" });
  result = await createAdminModerationService(notApprovedOwner.cms as never).moderate({
    entityType: "boat",
    documentId: "boat-doc",
    action: "publish_logical_boat",
    actor: "runtime-admin",
  });
  assert.equal(result.ok, false);
  assert.ok((result.body.blockers as string[]).includes("owner_not_approved"));

  const ready = fakeCms({ boatStatus: "approved" });
  result = await createAdminModerationService(ready.cms as never).moderate({
    entityType: "boat",
    documentId: "boat-doc",
    action: "publish_logical_boat",
    actor: "runtime-admin",
  });
  assert.equal(result.ok, true);
  assert.equal(ready.calls.filter((call) => call.name === "api::boat.boat.documents.publish").length, 3);
});

test("owner approval requires at least one uploaded document", async () => {
  const withoutDocument = fakeCms({
    ownerStatus: "under_review",
    documentCount: 0,
  });

  let result = await createAdminModerationService(
    withoutDocument.cms as never
  ).moderate({
    entityType: "owner_profile",
    profileId: 20,
    action: "approve",
    actor: "runtime-admin",
  });

  assert.equal(result.ok, false);
  assert.equal(result.body.code, "owner_document_required");

  const ready = fakeCms({
    ownerStatus: "under_review",
    documentCount: 2,
  });

  result = await createAdminModerationService(
    ready.cms as never
  ).moderate({
    entityType: "owner_profile",
    profileId: 20,
    action: "approve",
    actor: "runtime-admin",
  });

  assert.equal(result.ok, true);
  assert.equal((result.body as JsonObject).verificationStatus, "approved");
});

test("unified boat publication publishes boat and linked routes in one batch", async () => {
  const { cms, calls } = fakeCms({
    boatStatus: "approved",
  });

  const result = await createAdminModerationService(cms as never).moderate({
    entityType: "boat",
    documentId: "boat-doc",
    action: "publish_logical_boat",
    actor: "runtime-admin",
    batchOperationId: "batch-test",
  });

  assert.equal(result.ok, true);
  assert.equal(result.body.code, "unified_publication_completed");
  assert.equal(
    calls.filter((call) => call.name === "api::boat.boat.documents.publish").length,
    3
  );
  assert.equal(
    calls.filter((call) => call.name === "api::experience.experience.documents.publish").length,
    3
  );
  assert.equal(
    calls.some((call) => call.name === "api::moderation-event.moderation-event.create"),
    true
  );
});

test("unified boat publication blocks before writes when boat locale is missing", async () => {
  const { cms, calls } = fakeCms({
    boatStatus: "approved",
    locales: ["ru", "en"],
  });

  const result = await createAdminModerationService(cms as never).moderate({
    entityType: "boat",
    documentId: "boat-doc",
    action: "publish_logical_boat",
    actor: "runtime-admin",
  });

  assert.equal(result.ok, false);
  assert.equal(result.body.code, "unified_publication_blocked");
  assert.equal(calls.some((call) => call.name.endsWith("documents.publish")), false);
});

test("unified boat publication blocks before writes when route locale is missing or incomplete", async () => {
  let setup = fakeCms({
    boatStatus: "approved",
    routeLocales: ["ru", "en"],
  });

  let result = await createAdminModerationService(setup.cms as never).moderate({
    entityType: "boat",
    documentId: "boat-doc",
    action: "publish_logical_boat",
    actor: "runtime-admin",
  });

  assert.equal(result.ok, false);
  assert.equal(
    (result.body.blockers as string[]).some((blocker) => blocker.startsWith("route_required_locales_missing")),
    true
  );
  assert.equal(setup.calls.some((call) => call.name.endsWith("documents.publish")), false);

  setup = fakeCms({
    boatStatus: "approved",
    routeIncomplete: true,
  });

  result = await createAdminModerationService(setup.cms as never).moderate({
    entityType: "boat",
    documentId: "boat-doc",
    action: "publish_logical_boat",
    actor: "runtime-admin",
  });

  assert.equal(result.ok, false);
  assert.equal(
    (result.body.blockers as string[]).some((blocker) => blocker.startsWith("route_required_locales_incomplete")),
    true
  );
  assert.equal(setup.calls.some((call) => call.name.endsWith("documents.publish")), false);
});

test("unified boat publication blocks rejected route moderation state before writes", async () => {
  const setup = fakeCms({
    boatStatus: "approved",
    routeLatestStatus: "rejected",
  });

  const result = await createAdminModerationService(setup.cms as never).moderate({
    entityType: "boat",
    documentId: "boat-doc",
    action: "publish_logical_boat",
    actor: "runtime-admin",
  });

  assert.equal(result.ok, false);
  assert.equal(
    (result.body.blockers as string[]).some((blocker) => blocker.startsWith("route_moderation_state_blocks_publication")),
    true
  );
  assert.equal(setup.calls.some((call) => call.name.endsWith("documents.publish")), false);
});

test("unified boat publication blocks owner documents, boat media, marina, and route media failures", async () => {
  const setup = fakeCms({
    boatStatus: "approved",
    documentCount: 0,
    mediaCount: 0,
    routeMediaCount: 0,
    boatMissingMarina: true,
  });

  const result = await createAdminModerationService(setup.cms as never).moderate({
    entityType: "boat",
    documentId: "boat-doc",
    action: "publish_logical_boat",
    actor: "runtime-admin",
  });

  assert.equal(result.ok, false);
  const blockers = result.body.blockers as string[];
  assert.ok(blockers.includes("owner_document_required"));
  assert.ok(blockers.includes("boat_media_required"));
  assert.ok(blockers.includes("marina_required"));
  assert.equal(blockers.some((blocker) => blocker.startsWith("route_media_required")), true);
  assert.equal(setup.calls.some((call) => call.name.endsWith("documents.publish")), false);
});

test("already published RU plus unpublished EN and ME succeeds idempotently", async () => {
  const setup = fakeCms({
    boatStatus: "approved",
    publishedLocales: ["ru"],
  });

  const result = await createAdminModerationService(setup.cms as never).moderate({
    entityType: "boat",
    documentId: "boat-doc",
    action: "publish_logical_boat",
    actor: "runtime-admin",
  });

  assert.equal(result.ok, true);
});

test("unified boat publication compensates and reports failure on partial publish error", async () => {
  const setup = fakeCms({
    boatStatus: "approved",
    publishFailure: true,
  });

  const result = await createAdminModerationService(setup.cms as never).moderate({
    entityType: "boat",
    documentId: "boat-doc",
    action: "publish_logical_boat",
    actor: "runtime-admin",
  });

  assert.equal(result.ok, false);
  assert.equal(result.body.code, "unified_publication_failed");
  assert.equal(setup.calls.some((call) => call.name.endsWith("documents.unpublish")), true);
});

// WhatsApp free stage (decision 23.12.2026): the admin confirms the number when no code service is set up.
test("admin confirms an owner's WhatsApp with a comment; it is journaled and moves the status forward", async () => {
  const setup = fakeCms({ ownerStatus: "email_verified", whatsappVerified: false });
  const service = createAdminModerationService(setup.cms as never);

  let result = await service.moderate({ entityType: "owner_profile", profileId: 20, action: "confirm_whatsapp", actor: "runtime-admin" });
  assert.equal(result.ok, false);
  assert.equal(result.body.code, "comment_required");

  result = await service.moderate({
    entityType: "owner_profile",
    profileId: 20,
    action: "confirm_whatsapp",
    comment: "Переписка в WhatsApp 23.12, номер его",
    actor: "runtime-admin",
  });
  assert.equal(result.ok, true);
  assert.equal((result.body as JsonObject).verificationStatus, "whatsapp_verified");
  const update = setup.calls.find((c) => c.name === "api::owner-profile.owner-profile.update");
  assert.deepEqual((update!.payload as JsonObject).data, { whatsapp_verified: true, verification_status: "whatsapp_verified" });
  const audit = setup.calls.find((c) => c.name === "api::moderation-event.moderation-event.create");
  assert.ok(audit, "journaled");
});

test("admin WhatsApp confirmation keeps later statuses and refuses verified, missing or blocked", async () => {
  let setup = fakeCms({ ownerStatus: "documents_uploaded", whatsappVerified: false });
  let result = await createAdminModerationService(setup.cms as never).moderate({
    entityType: "owner_profile", profileId: 20, action: "confirm_whatsapp", comment: "Позвонил", actor: "a",
  });
  assert.equal(result.ok, true);
  assert.equal((result.body as JsonObject).verificationStatus, "documents_uploaded");

  for (const [params, code] of [
    [{ ownerStatus: "email_verified", whatsappVerified: true }, "whatsapp_already_verified"],
    [{ ownerStatus: "email_verified", whatsappVerified: false, whatsappNumber: null }, "owner_whatsapp_missing"],
    [{ ownerStatus: "blocked", whatsappVerified: false }, "transition_not_allowed"],
  ] as const) {
    setup = fakeCms(params as never);
    result = await createAdminModerationService(setup.cms as never).moderate({
      entityType: "owner_profile", profileId: 20, action: "confirm_whatsapp", comment: "Позвонил", actor: "a",
    });
    assert.equal(result.ok, false);
    assert.equal(result.body.code, code);
    assert.equal(setup.calls.some((c) => c.name.endsWith(".update")), false);
  }
});

test("owner approval still needs a confirmed WhatsApp", async () => {
  const setup = fakeCms({ ownerStatus: "under_review", whatsappVerified: false });
  const result = await createAdminModerationService(setup.cms as never).moderate({
    entityType: "owner_profile", profileId: 20, action: "approve", actor: "a",
  });
  assert.equal(result.ok, false);
  assert.equal(result.body.code, "owner_whatsapp_not_verified");
});

// Translation guard (audit 23.12.2026): untranslated EN/ME text blocks publication with a readable code.
test("unified publication is blocked while a translation is missing", async () => {
  const setup = fakeCms({
    boatTextRows: [
      { locale: "ru", title: "Яхта", description: "Описание лодки." },
      { locale: "en", title: "Yacht", description: "Описание лодки." },
      { locale: "sr-Latn-ME", title: "Jahta", description: "Opis broda." },
    ],
    routeTextRows: [
      { locale: "ru", title: "Будва", short_description: null },
      { locale: "en", title: "Будва", short_description: null },
      { locale: "sr-Latn-ME", title: "Budva", short_description: null },
    ],
  });
  const result = await createAdminModerationService(setup.cms as never).moderate({
    entityType: "boat", documentId: "boat-doc", action: "publish_logical_boat", actor: "a",
  });
  assert.equal(result.ok, false);
  const blockers = (result.body as JsonObject).blockers as string[];
  assert.ok(blockers.includes("boat_translation_needed:en"), JSON.stringify(blockers));
  assert.ok(blockers.some((b) => b.startsWith("route_translation_needed:") && b.endsWith(":en")), JSON.stringify(blockers));
  assert.equal(setup.calls.some((c) => c.name.includes(".publish")), false);
});

// A route without its own guest limit uses the boat's capacity (decision 23.12.2026); a wrong limit still blocks.
test("route without a guest limit publishes; a zero limit still blocks", async () => {
  let setup = fakeCms({ routeMaxGuests: null });
  let result = await createAdminModerationService(setup.cms as never).moderate({
    entityType: "boat", documentId: "boat-doc", action: "publish_logical_boat", actor: "a",
  });
  assert.equal(result.ok, true, JSON.stringify(result.body));

  setup = fakeCms({ routeMaxGuests: 0 });
  result = await createAdminModerationService(setup.cms as never).moderate({
    entityType: "boat", documentId: "boat-doc", action: "publish_logical_boat", actor: "a",
  });
  assert.equal(result.ok, false);
  assert.ok(((result.body as JsonObject).blockers as string[]).some((b) => b.startsWith("route_max_guests_required:")));
});

test("an old published route copy without a boat link does not block publishing the boat (28.12.2026)", async () => {
  const { cms, calls } = fakeCms({ boatStatus: "submitted", staleRoutePublishedRow: true });
  const result = await createAdminModerationService(cms as never).moderate({
    entityType: "boat",
    documentId: "boat-doc",
    action: "publish_logical_boat",
    actor: "runtime-admin",
  });
  assert.equal(result.ok, true, JSON.stringify(result.body));
  // every locale of the route is published from its draft, which replaces the old copy
  const routePublishes = calls.filter((call) => call.name === "api::experience.experience.documents.publish");
  assert.equal(routePublishes.length, 3);
});

test("the draft rules still apply when an old published copy exists", async () => {
  const { cms } = fakeCms({ boatStatus: "submitted", staleRoutePublishedRow: true, routeMaxGuests: 0 });
  const result = await createAdminModerationService(cms as never).moderate({
    entityType: "boat",
    documentId: "boat-doc",
    action: "publish_logical_boat",
    actor: "runtime-admin",
  });
  assert.equal(result.ok, false);
  assert.ok((result.body.blockers as string[]).some((code) => code.startsWith("route_max_guests_required")));
});

test("archiving a rejected route takes down every locale that is really published", async () => {
  const { cms, calls } = fakeCms({ staleRoutePublishedRow: true, routeLatestStatus: "rejected" });
  const result = await createAdminModerationService(cms as never).moderate({
    entityType: "experience",
    documentId: "petrovac-route",
    action: "archive",
    actor: "runtime-admin",
    comment: "test listing",
  });
  assert.equal(result.ok, true, JSON.stringify(result.body));
  const unpublished = calls
    .filter((call) => call.name === "api::experience.experience.documents.unpublish")
    .map((call) => (call.payload as { locale: string }).locale);
  assert.deepEqual(unpublished, ["en"]);
});

test("a route whose only published copy lost its boat link can be rejected; the orphan copy is taken down", async () => {
  const { cms, calls } = fakeCms({ staleRoutePublishedRow: true, routeLatestStatus: "submitted" });
  const result = await createAdminModerationService(cms as never).moderate({
    entityType: "experience",
    documentId: "petrovac-route",
    action: "reject",
    actor: "runtime-admin",
    comment: "test listing",
  });
  assert.equal(result.ok, true, JSON.stringify(result.body));
  assert.equal(result.body.moderationStatus, "rejected");
  const unpublished = calls
    .filter((call) => call.name === "api::experience.experience.documents.unpublish")
    .map((call) => (call.payload as { locale: string }).locale);
  assert.deepEqual(unpublished, ["en"]);
});
