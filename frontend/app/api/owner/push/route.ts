// Owner push subscriptions: the owner's session is checked here, the CMS stores the subscription.
import { NextRequest } from "next/server";
import { getAuthenticatedOwner } from "@/lib/auth/ownerApi";
import { cmsPush, langOf, pushJson as json } from "@/lib/ownerPushServer";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const owner = await getAuthenticatedOwner(req);
  if (!owner.ok) return json(owner.status, { ok: false, error: owner.code });
  return cmsPush(`/owner-push/config?user_id=${owner.auth.owner.id}`, { method: "GET" });
}

export async function POST(req: NextRequest) {
  const owner = await getAuthenticatedOwner(req);
  if (!owner.ok) return json(owner.status, { ok: false, error: owner.code });
  const body = (await req.json().catch(() => null)) as { subscription?: unknown; lang?: unknown } | null;
  return cmsPush("/owner-push/subscriptions", {
    method: "POST",
    body: JSON.stringify({
      user_id: owner.auth.owner.id,
      subscription: body?.subscription ?? null,
      lang: langOf(body?.lang),
      user_agent: (req.headers.get("user-agent") || "").slice(0, 300),
    }),
  });
}

export async function DELETE(req: NextRequest) {
  const owner = await getAuthenticatedOwner(req);
  if (!owner.ok) return json(owner.status, { ok: false, error: owner.code });
  const body = (await req.json().catch(() => null)) as { endpoint?: unknown } | null;
  return cmsPush("/owner-push/subscriptions/remove", {
    method: "POST",
    body: JSON.stringify({ user_id: owner.auth.owner.id, endpoint: typeof body?.endpoint === "string" ? body.endpoint : "" }),
  });
}
