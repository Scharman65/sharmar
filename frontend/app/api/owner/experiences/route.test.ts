import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { registerHooks } from "node:module";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = dirname(dirname(dirname(dirname(dirname(fileURLToPath(import.meta.url))))));

function resolveLocal(path: string): string {
  for (const candidate of [path, `${path}.ts`, `${path}.tsx`, `${path}.js`]) {
    if (existsSync(candidate)) return pathToFileURL(candidate).href;
  }
  return pathToFileURL(path).href;
}

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "next/server") {
      return nextResolve(pathToFileURL(join(root, "node_modules/next/server.js")).href, context);
    }

    if (specifier.startsWith("@/")) {
      return nextResolve(resolveLocal(join(root, specifier.slice(2))), context);
    }

    if (specifier.startsWith(".") && context.parentURL?.startsWith("file:")) {
      const parentPath = fileURLToPath(context.parentURL);
      if (parentPath.includes("/node_modules/")) return nextResolve(specifier, context);
      return nextResolve(resolveLocal(join(dirname(parentPath), specifier)), context);
    }

    return nextResolve(specifier, context);
  },
});

const routeModulePromise = import("./route.ts");
const nextServerPromise = import("next/server");

const ownerId = 7;
const userJwt = "owner.jwt";
const boatDocumentId = "owner-boat-doc";
const experienceDocumentId = "owner-experience-doc";

type FetchCall = {
  method: string;
  path: string;
  authorization: string | null;
  ownerInternalToken: string | null;
  body: unknown;
};

type RunOptions = {
  ownerBoats?: unknown[];
  experience?: unknown;
  experienceCount?: number;
  mediaAllowed?: boolean;
  createStatus?: number;
  createJson?: unknown;
  updateStatus?: number;
  updateJson?: unknown;
  deleteStatus?: number;
  deleteJson?: unknown;
  bookingDependencies?: unknown[];
  // locale -> rows for GET /api/experiences; locales a single route exists in for GET /api/experiences/:id
  experiencesByLocale?: Record<string, unknown[]>;
  experienceLocales?: string[];
};

function response(json: unknown, init: ResponseInit = {}) {
  return new Response(JSON.stringify(json), {
    status: init.status ?? 200,
    headers: { "Content-Type": "application/json" },
  });
}

function jsonBody(init?: RequestInit): unknown {
  if (typeof init?.body !== "string") return null;
  return JSON.parse(init.body);
}

function ownerBoat(overrides: Record<string, unknown> = {}) {
  return {
    id: 123,
    documentId: boatDocumentId,
    title: "Owner Boat",
    slug: "owner-boat",
    locale: "en",
    listing_type: "rent",
    owner_user_id: ownerId,
    capacity: 6,
    ...overrides,
  };
}

function ownerExperience(overrides: Record<string, unknown> = {}) {
  return {
    id: 555,
    documentId: experienceDocumentId,
    title: "Old route",
    boat: {
      id: 123,
      documentId: boatDocumentId,
    },
    ...overrides,
  };
}

function createBody(overrides: Record<string, unknown> = {}) {
  return {
    boatId: 123,
    title: "Bay tour",
    durationHours: 4,
    price: 250,
    shortDescription: "Short route",
    fullDescription: "Full route",
    includedServices: "Skipper",
    meetingPoint: "Marina",
    maxGuests: 5,
    sortOrder: 10,
    coverId: 101,
    galleryIds: [102],
    locale: "en",
    ...overrides,
  };
}

function patchBody(overrides: Record<string, unknown> = {}) {
  return {
    documentId: experienceDocumentId,
    title: "Updated bay tour",
    durationHours: 5,
    price: 300,
    shortDescription: "Updated short route",
    maxGuests: 5,
    coverId: 101,
    ...overrides,
  };
}

async function makeJsonRequest(method: "POST" | "PATCH", body: unknown) {
  const { NextRequest } = await nextServerPromise;
  return new NextRequest("http://localhost/api/owner/experiences", {
    method,
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${userJwt}`,
    },
    body: JSON.stringify(body),
  });
}

async function makeDeleteRequest(documentId: string | null = experienceDocumentId) {
  const { NextRequest } = await nextServerPromise;
  const url = new URL("http://localhost/api/owner/experiences");
  if (documentId !== null) url.searchParams.set("documentId", documentId);
  return new NextRequest(url, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${userJwt}` },
  });
}

async function runWithMockedCms(handler: () => Promise<Response>, options: RunOptions = {}) {
  const previousFetch = globalThis.fetch;
  const previousEnv = {
    STRAPI_URL: process.env.STRAPI_URL,
    NEXT_PUBLIC_STRAPI_URL: process.env.NEXT_PUBLIC_STRAPI_URL,
    STRAPI_WRITE_TOKEN: process.env.STRAPI_WRITE_TOKEN,
    STRAPI_TOKEN: process.env.STRAPI_TOKEN,
    OWNER_API_TOKEN: process.env.OWNER_API_TOKEN,
    NODE_ENV: process.env.NODE_ENV,
  };
  const calls: FetchCall[] = [];

  process.env.STRAPI_URL = "http://strapi.local";
  process.env.NEXT_PUBLIC_STRAPI_URL = "";
  process.env.STRAPI_WRITE_TOKEN = "write-token";
  process.env.STRAPI_TOKEN = "";
  process.env.OWNER_API_TOKEN = "owner-api-token";
  process.env.NODE_ENV = "test";

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    const headers = new Headers(init?.headers);
    const call: FetchCall = {
      method: init?.method ?? "GET",
      path: `${url.pathname}${url.search}`,
      authorization: headers.get("Authorization"),
      ownerInternalToken: headers.get("x-owner-api-token"),
      body: jsonBody(init),
    };
    calls.push(call);

    if (url.pathname === "/api/users/me") {
      return response({
        id: ownerId,
        email: "owner@example.test",
        username: "owner@example.test",
      });
    }

    if (url.pathname === "/api/owner/profile-by-user") {
      assert.equal(url.searchParams.get("user_id"), String(ownerId));
      return response({
        profile: {
          documentId: "owner-profile-doc",
          session_version: 0,
          email_verified: true,
          whatsapp_verified: true,
        },
      });
    }

    if (url.pathname === "/api/owner/media-ownership/verify") {
      return response({ ok: options.mediaAllowed !== false }, {
        status: options.mediaAllowed === false ? 403 : 200,
      });
    }

    if (url.pathname === "/api/owner/boats-by-user") {
      assert.equal(url.searchParams.get("user_id"), String(ownerId));
      return response({ ok: true, boats: options.ownerBoats ?? [ownerBoat()] });
    }

    if (url.pathname === "/api/experiences" && call.method === "GET" && options.experiencesByLocale) {
      return response({ data: options.experiencesByLocale[url.searchParams.get("locale") ?? "en"] ?? [] });
    }

    if (url.pathname === "/api/experiences" && call.method === "GET") {
      const count = options.experienceCount ?? 0;
      return response({
        data: Array.from({ length: count }, (_, index) => ({
          id: index + 1,
          documentId: `experience-${index + 1}`,
        })),
      });
    }

    if (url.pathname === "/api/experiences" && call.method === "POST") {
      return response(
        options.createJson ?? {
          data: {
            id: 556,
            documentId: "new-route-doc",
          },
        },
        { status: options.createStatus ?? 201 }
      );
    }

    if (url.pathname === `/api/experiences/${experienceDocumentId}` && call.method === "GET" && options.experienceLocales) {
      const locale = url.searchParams.get("locale") ?? "en";
      if (!options.experienceLocales.includes(locale)) return response({ data: null, error: { status: 404 } }, { status: 404 });
      return response({ data: { ...(ownerExperience() as Record<string, unknown>), locale } });
    }

    if (url.pathname === `/api/experiences/${experienceDocumentId}` && call.method === "GET") {
      return response({
        data: options.experience ?? ownerExperience(),
      });
    }

    if (url.pathname === `/api/experiences/${experienceDocumentId}` && call.method === "PUT") {
      return response(
        options.updateJson ?? {
          data: {
            id: 555,
            documentId: experienceDocumentId,
          },
        },
        { status: options.updateStatus ?? 200 }
      );
    }

    if (url.pathname === `/api/boats/${boatDocumentId}` && call.method === "PUT") {
      return response({ data: { documentId: boatDocumentId } });
    }

    if (url.pathname === "/api/booking-requests") {
      return response({ data: options.bookingDependencies ?? [] });
    }

    if (url.pathname === `/api/experiences/${experienceDocumentId}` && call.method === "DELETE") {
      return response(options.deleteJson ?? { data: { documentId: experienceDocumentId } }, {
        status: options.deleteStatus ?? 200,
      });
    }

    return response({ error: `Unexpected ${call.method} ${call.path}` }, { status: 500 });
  }) as typeof fetch;

  try {
    const res = await handler();
    const json = await res.json();
    return { res, json, calls };
  } finally {
    globalThis.fetch = previousFetch;
    for (const [key, value] of Object.entries(previousEnv)) {
      if (value === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = value;
      }
    }
  }
}

test("POST creates a route only for a boat owned by the authenticated owner", async () => {
  const route = await routeModulePromise;
  const { res, json, calls } = await runWithMockedCms(
    async () => route.POST(await makeJsonRequest("POST", createBody()))
  );

  assert.equal(res.status, 201);
  assert.equal(json.ok, true);
  assert.equal(json.relation.confirmed, true);
  assert.equal(json.boat.id, 123);

  const boatsCall = calls.find((call) => call.path === `/api/owner/boats-by-user?user_id=${ownerId}`);
  // boats-by-user is protected by the owner internal token since the security audit port.
  assert.equal(boatsCall?.authorization, "Bearer owner-api-token");

  const createCall = calls.find((call) => call.path.startsWith("/api/experiences?") && call.method === "POST");
  assert.ok(createCall, "Strapi experience creation was not reached");
  assert.equal(createCall.authorization, "Bearer write-token");
  assert.equal(createCall.body?.data?.boat, 123);
});

test("POST rejects a route for a boat that is not returned as owned by the owner", async () => {
  const route = await routeModulePromise;
  const { res, json, calls } = await runWithMockedCms(
    async () => route.POST(await makeJsonRequest("POST", createBody())),
    { ownerBoats: [ownerBoat({ id: 999, documentId: "other-boat-doc" })] }
  );

  assert.equal(res.status, 403);
  assert.equal(json.ok, false);
  assert.equal(json.error, "Boat does not belong to owner");
  assert.equal(calls.some((call) => call.path.startsWith("/api/experiences?") && call.method === "POST"), false);
});

test("POST rejects route creation for a boat listed for sale", async () => {
  const route = await routeModulePromise;
  const { res, json, calls } = await runWithMockedCms(
    async () => route.POST(await makeJsonRequest("POST", createBody())),
    { ownerBoats: [ownerBoat({ listing_type: "sale" })] }
  );

  assert.equal(res.status, 409);
  assert.equal(json.ok, false);
  assert.equal(json.error, "Experiences are allowed only for rental boats");
  assert.equal(calls.some((call) => call.path.startsWith("/api/experiences?") && call.method === "POST"), false);
});

test("POST enforces no more than three routes for one boat", async () => {
  const route = await routeModulePromise;
  const { res, json, calls } = await runWithMockedCms(
    async () => route.POST(await makeJsonRequest("POST", createBody())),
    { experienceCount: 3 }
  );

  assert.equal(res.status, 409);
  assert.equal(json.ok, false);
  assert.equal(json.error, "Maximum 3 experiences per boat");
  assert.equal(calls.some((call) => call.path.startsWith("/api/experiences?") && call.method === "POST"), false);
});

test("POST rejects maxGuests above the boat capacity", async () => {
  const route = await routeModulePromise;
  const { res, json, calls } = await runWithMockedCms(
    async () => route.POST(await makeJsonRequest("POST", createBody({ maxGuests: 7 }))),
    { ownerBoats: [ownerBoat({ capacity: 6 })] }
  );

  assert.equal(res.status, 409);
  assert.equal(json.ok, false);
  assert.equal(json.error, "maxGuests cannot exceed boat capacity (6)");
  assert.equal(calls.some((call) => call.path.startsWith("/api/experiences?") && call.method === "POST"), false);
});

test("POST without maxGuests (as the owner form sends it) saves the route with the boat capacity", async () => {
  const route = await routeModulePromise;
  const body = createBody();
  delete (body as Record<string, unknown>).maxGuests;
  const { res, json, calls } = await runWithMockedCms(
    async () => route.POST(await makeJsonRequest("POST", body)),
    { ownerBoats: [ownerBoat({ capacity: 6 })] }
  );

  assert.equal(res.status, 201);
  assert.equal(json.ok, true);
  const createCall = calls.find((call) => call.path.startsWith("/api/experiences?") && call.method === "POST");
  assert.ok(createCall, "Strapi experience create was not reached");
  assert.equal(createCall.body?.data?.max_guests, 6);
});

test("PATCH without maxGuests (as the owner form sends it) keeps the route at the boat capacity", async () => {
  const route = await routeModulePromise;
  const body = patchBody();
  delete (body as Record<string, unknown>).maxGuests;
  const { res, json, calls } = await runWithMockedCms(
    async () => route.PATCH(await makeJsonRequest("PATCH", body)),
    { ownerBoats: [ownerBoat({ capacity: 6 })] }
  );

  assert.equal(res.status, 200);
  assert.equal(json.ok, true);
  const updateCall = calls.find((call) => call.path.startsWith(`/api/experiences/${experienceDocumentId}?status=draft`) && call.method === "PUT");
  assert.ok(updateCall, "Strapi experience update was not reached");
  assert.equal(updateCall.body?.data?.max_guests, 6);
});

test("POST rejects missing required route fields before ownership and CMS writes", async () => {
  const route = await routeModulePromise;
  const body = createBody({ title: "" });
  const { res, json, calls } = await runWithMockedCms(
    async () => route.POST(await makeJsonRequest("POST", body))
  );

  assert.equal(res.status, 400);
  assert.equal(json.ok, false);
  assert.equal(json.error, "title is required");
  assert.equal(calls.some((call) => call.path === "/api/owner/boats-by-user"), false);
  assert.equal(calls.some((call) => call.path.startsWith("/api/experiences?") && call.method === "POST"), false);
});

test("POST verifies cover and gallery media ownership before route creation", async () => {
  const route = await routeModulePromise;
  const { res, json, calls } = await runWithMockedCms(
    async () => route.POST(await makeJsonRequest("POST", createBody({ coverId: 101, galleryIds: [102, 103] })))
  );

  assert.equal(res.status, 201);
  assert.equal(json.ok, true);
  assert.deepEqual(calls.find((call) => call.path === "/api/owner/media-ownership/verify")?.body, {
    user_id: ownerId,
    file_ids: [101, 102, 103],
  });
});

test("POST rejects cover media that does not belong to the owner", async () => {
  const route = await routeModulePromise;
  const { res, json, calls } = await runWithMockedCms(
    async () => route.POST(await makeJsonRequest("POST", createBody({ coverId: 101, galleryIds: [] }))),
    { mediaAllowed: false }
  );

  assert.equal(res.status, 403);
  assert.equal(json.ok, false);
  assert.equal(json.error, "Media files are not available for this owner");
  assert.deepEqual(calls.find((call) => call.path === "/api/owner/media-ownership/verify")?.body, {
    user_id: ownerId,
    file_ids: [101],
  });
  assert.equal(calls.some((call) => call.path.startsWith("/api/experiences?") && call.method === "POST"), false);
});

test("PATCH updates only a route whose boat belongs to the authenticated owner", async () => {
  const route = await routeModulePromise;
  const { res, json, calls } = await runWithMockedCms(
    async () => route.PATCH(await makeJsonRequest("PATCH", patchBody()))
  );

  assert.equal(res.status, 200);
  assert.equal(json.ok, true);
  const updateCall = calls.find((call) => call.path.startsWith(`/api/experiences/${experienceDocumentId}?status=draft`) && call.method === "PUT");
  assert.ok(updateCall, "Strapi experience update was not reached");
  assert.equal(updateCall.method, "PUT");
  assert.equal(updateCall.authorization, "Bearer write-token");
  assert.match(updateCall.body?.data?.slug, /^updated-bay-tour-\d+$/);
  assert.deepEqual(updateCall.body, {
    data: {
      title: "Updated bay tour",
      slug: updateCall.body?.data?.slug,
      duration_hours: 5,
      price: 300,
      short_description: "Updated short route",
      max_guests: 5,
      is_active: false,
      publishedAt: null,
      cover: 101,
    },
  });
});

test("PATCH rejects updates for a route connected to a non-owned boat", async () => {
  const route = await routeModulePromise;
  const { res, json, calls } = await runWithMockedCms(
    async () => route.PATCH(await makeJsonRequest("PATCH", patchBody())),
    {
      ownerBoats: [ownerBoat({ id: 999, documentId: "other-boat-doc" })],
      experience: ownerExperience({ boat: { id: 123, documentId: boatDocumentId } }),
    }
  );

  assert.equal(res.status, 403);
  assert.equal(json.ok, false);
  assert.equal(json.error, "Boat does not belong to owner");
  assert.equal(calls.some((call) => call.path.startsWith(`/api/experiences/${experienceDocumentId}?status=draft`) && call.method === "PUT"), false);
});

test("DELETE removes only a route whose boat belongs to the authenticated owner", async () => {
  const route = await routeModulePromise;
  const { res, json, calls } = await runWithMockedCms(
    async () => route.DELETE(await makeDeleteRequest())
  );

  assert.equal(res.status, 200);
  assert.equal(json.ok, true);
  assert.equal(json.deleted, experienceDocumentId);
  const deleteCall = calls.find((call) => call.path === `/api/experiences/${experienceDocumentId}?locale=*`);
  assert.ok(deleteCall, "Strapi experience delete was not reached");
  assert.equal(deleteCall.method, "DELETE");
  assert.equal(deleteCall.authorization, "Bearer write-token");
});

test("DELETE rejects routes connected to a non-owned boat before CMS deletion", async () => {
  const route = await routeModulePromise;
  const { res, json, calls } = await runWithMockedCms(
    async () => route.DELETE(await makeDeleteRequest()),
    {
      ownerBoats: [ownerBoat({ id: 999, documentId: "other-boat-doc" })],
      experience: ownerExperience({ boat: { id: 123, documentId: boatDocumentId } }),
    }
  );

  assert.equal(res.status, 403);
  assert.equal(json.ok, false);
  assert.equal(json.error, "Boat does not belong to owner");
  assert.equal(calls.some((call) => call.path.startsWith(`/api/experiences/${experienceDocumentId}`) && call.method === "DELETE"), false);
});

test("POST surfaces CMS errors during route creation", async () => {
  const route = await routeModulePromise;
  const upstreamError = { error: { message: "create failed" } };
  const { res, json } = await runWithMockedCms(
    async () => route.POST(await makeJsonRequest("POST", createBody())),
    { createStatus: 500, createJson: upstreamError }
  );

  assert.equal(res.status, 502);
  assert.equal(json.ok, false);
  assert.equal(json.error, "Strapi create experience failed");
  assert.equal(json.status, 500);
  assert.deepEqual(json.details, upstreamError);
});

test("PATCH surfaces CMS errors during route update", async () => {
  const route = await routeModulePromise;
  const upstreamError = { error: { message: "update failed" } };
  const { res, json } = await runWithMockedCms(
    async () => route.PATCH(await makeJsonRequest("PATCH", patchBody())),
    { updateStatus: 500, updateJson: upstreamError }
  );

  assert.equal(res.status, 502);
  assert.equal(json.ok, false);
  assert.equal(json.error, "Strapi update experience failed");
  assert.equal(json.status, 500);
  assert.deepEqual(json.details, upstreamError);
});

test("DELETE surfaces CMS errors during route deletion", async () => {
  const route = await routeModulePromise;
  const upstreamError = { error: { message: "delete failed" } };
  const { res, json } = await runWithMockedCms(
    async () => route.DELETE(await makeDeleteRequest()),
    { deleteStatus: 500, deleteJson: upstreamError }
  );

  assert.equal(res.status, 502);
  assert.equal(json.ok, false);
  assert.equal(json.error, "Strapi delete experience failed");
  assert.equal(json.status, 500);
  assert.deepEqual(json.details, upstreamError);
});

test("POST creates new routes inactive and unpublished", async () => {
  const route = await routeModulePromise;
  const { res, json, calls } = await runWithMockedCms(
    async () => route.POST(await makeJsonRequest("POST", createBody()))
  );

  assert.equal(res.status, 201);
  assert.equal(json.publicationState, "draft");
  assert.equal(json.is_active, false);
  const createCall = calls.find((call) => call.path.startsWith("/api/experiences?") && call.method === "POST");
  assert.equal(createCall?.body?.data?.is_active, false);
  assert.equal(createCall?.body?.data?.publishedAt, null);
});

// A new or changed route of a live boat sends the boat to review; a boat not yet published is left alone
// (24.12.2026). The route may point to another row of the same boat than the owner's list.
test("a new route of a live boat sends the boat to review", async () => {
  const route = await routeModulePromise;
  const { res, json, calls } = await runWithMockedCms(
    async () => route.POST(await makeJsonRequest("POST", createBody())),
    { ownerBoats: [ownerBoat({ is_live: true, moderation_status: "published" })] }
  );
  assert.equal(res.status, 201);
  assert.equal(json.boat_sent_for_review, true);
  const resubmit = calls.find((call) => call.path.startsWith(`/api/boats/${boatDocumentId}?`) && call.method === "PUT");
  assert.ok(resubmit, "the live boat was not sent to review");
  assert.match(resubmit.path, /status=draft/);
  assert.equal((resubmit.body as any)?.data?.moderation_status, "submitted");
});

test("a route of a boat that is not published does not touch the boat", async () => {
  const route = await routeModulePromise;
  const { json, calls } = await runWithMockedCms(async () => route.POST(await makeJsonRequest("POST", createBody())));
  assert.equal(json.boat_sent_for_review, false);
  assert.equal(calls.some((call) => call.path.startsWith(`/api/boats/${boatDocumentId}`) && call.method === "PUT"), false);
});

test("a changed route of a live boat already under review is not sent twice; another boat row still matches", async () => {
  const route = await routeModulePromise;
  const { res, json, calls } = await runWithMockedCms(
    async () => route.PATCH(await makeJsonRequest("PATCH", patchBody())),
    {
      // The owner's list has the draft row 77; the route points to row 123 of the same boat.
      ownerBoats: [ownerBoat({ id: 77, is_live: true, moderation_status: "submitted" })],
    }
  );
  assert.equal(res.status, 200);
  assert.equal(json.boat_sent_for_review, true);
  assert.equal(calls.some((call) => call.path.startsWith(`/api/boats/${boatDocumentId}`) && call.method === "PUT"), false);
});

test("POST creates the route in the owner's language through the query, not data.locale", async () => {
  const route = await routeModulePromise;
  const { res, calls } = await runWithMockedCms(
    async () => route.POST(await makeJsonRequest("POST", createBody({ locale: "ru" })))
  );
  assert.equal(res.status, 201);
  const createCall = calls.find((call) => call.path.startsWith("/api/experiences?") && call.method === "POST");
  assert.ok(createCall);
  assert.equal(createCall.path, "/api/experiences?status=draft&locale=ru");
  assert.equal("locale" in (createCall.body?.data ?? {}), false);
});

test("GET lists routes of every locale once, the owner's language first", async () => {
  const route = await routeModulePromise;
  const { NextRequest } = await nextServerPromise;
  const { res, json, calls } = await runWithMockedCms(
    async () => route.GET(new NextRequest("http://localhost/api/owner/experiences?locale=ru", {
      headers: { Authorization: `Bearer ${userJwt}` },
    })),
    {
      experiencesByLocale: {
        en: [{ id: 1, documentId: "route-a", locale: "en", title: "Bay (en)" }],
        ru: [{ id: 2, documentId: "route-a", locale: "ru", title: "Бухта" }, { id: 3, documentId: "route-b", locale: "ru", title: "Остров" }],
      },
    }
  );
  assert.equal(res.status, 200);
  assert.deepEqual(json.experiences.map((row: { title: string }) => row.title), ["Бухта", "Остров"]);
  const locales = calls.filter((call) => call.path.startsWith("/api/experiences?")).map((call) => new URL(`http://x${call.path}`).searchParams.get("locale"));
  assert.deepEqual(locales, ["ru", "en", "sr-Latn-ME"]);
});

test("the three-routes limit counts routes written in any locale", async () => {
  const route = await routeModulePromise;
  const ruRoutes = [1, 2, 3].map((n) => ({ id: n, documentId: `ru-route-${n}`, locale: "ru" }));
  const { res, json } = await runWithMockedCms(
    async () => route.POST(await makeJsonRequest("POST", createBody({ locale: "ru" }))),
    { experiencesByLocale: { ru: ruRoutes } }
  );
  assert.equal(res.status, 409);
  assert.equal(json.error, "Maximum 3 experiences per boat");
});

test("PATCH of a route that exists only in ru updates ru (no empty en copy)", async () => {
  const route = await routeModulePromise;
  const body = patchBody();
  delete (body as Record<string, unknown>).locale;
  const { res, calls } = await runWithMockedCms(
    async () => route.PATCH(await makeJsonRequest("PATCH", body)),
    { experienceLocales: ["ru"] }
  );
  assert.equal(res.status, 200);
  const updateCall = calls.find((call) => call.method === "PUT" && call.path.startsWith(`/api/experiences/${experienceDocumentId}`));
  assert.ok(updateCall);
  assert.equal(updateCall.path, `/api/experiences/${experienceDocumentId}?status=draft&locale=ru`);
});

test("DELETE finds a ru-only route and removes the whole document", async () => {
  const route = await routeModulePromise;
  const { res, calls } = await runWithMockedCms(
    async () => route.DELETE(await makeDeleteRequest()),
    { experienceLocales: ["ru"] }
  );
  assert.equal(res.status, 200);
  assert.ok(calls.some((call) => call.method === "DELETE" && call.path === `/api/experiences/${experienceDocumentId}?locale=*`));
});
