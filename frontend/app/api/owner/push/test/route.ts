// Sends a test push to all devices of the signed-in owner.
import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedOwner } from "@/lib/auth/ownerApi";
import { cmsPush } from "@/lib/ownerPushServer";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const owner = await getAuthenticatedOwner(req);
  if (!owner.ok) {
    return NextResponse.json({ ok: false, error: owner.code }, { status: owner.status, headers: { "Cache-Control": "no-store" } });
  }
  const body = (await req.json().catch(() => null)) as { lang?: unknown } | null;
  const lang = body?.lang === "ru" || body?.lang === "me" ? body.lang : "en";
  return cmsPush("/owner-push/test", { method: "POST", body: JSON.stringify({ user_id: owner.auth.owner.id, lang }) });
}
