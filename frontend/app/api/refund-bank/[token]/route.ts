// Fee refund to a bank account (27.12.2026): the guest's secure form posts here; only the holder's name and
// the IBAN go on to the CMS, which checks the signed link, stores them encrypted and never sends them back.
import { NextRequest, NextResponse } from "next/server";
import { ownerInternalHeader } from "@/lib/auth/ownerInternalAuth";
import { sameOriginRequest } from "@/lib/adminSession";
import { REFUND_BANK_TOKEN, normalizeIban } from "@/lib/refundBank";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function json(status: number, body: unknown) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "no-store", "X-Robots-Tag": "noindex" } });
}

export async function POST(req: NextRequest, ctx: { params: Promise<{ token: string }> }) {
  const { token } = await ctx.params;
  if (!REFUND_BANK_TOKEN.test(String(token || ""))) return json(404, { ok: false, code: "refund_link_invalid" });
  if (!sameOriginRequest(req)) return json(403, { ok: false, code: "csrf_check_failed" });

  const body = (await req.json().catch(() => null)) as { holder?: unknown; iban?: unknown; confirm?: unknown } | null;
  if (body?.confirm !== true) return json(400, { ok: false, code: "confirm_required" });
  const holder = typeof body?.holder === "string" ? body.holder.slice(0, 160) : "";
  const iban = typeof body?.iban === "string" ? normalizeIban(body.iban) : null;
  if (!iban) return json(400, { ok: false, code: "invalid_iban" });

  const base = (process.env.STRAPI_URL || process.env.NEXT_PUBLIC_STRAPI_URL || "").trim().replace(/\/+$/, "");
  const auth = ownerInternalHeader();
  if (!base || !auth) return json(503, { ok: false, code: "refund_service_unavailable" });
  try {
    const res = await fetch(`${base}/api/refund-bank/${encodeURIComponent(token)}`, {
      method: "POST",
      headers: { "content-type": "application/json", ...auth },
      body: JSON.stringify({ holder, iban }),
      cache: "no-store",
    });
    const data = await res.json().catch(() => null);
    if (!data || typeof data !== "object") return json(502, { ok: false, code: "refund_service_unavailable" });
    // Only the answer's known fields go back to the browser.
    const d = data as Record<string, unknown>;
    return json(res.status, d.ok ? { ok: true, ibanLast4: String(d.ibanLast4 || "") } : { ok: false, code: String(d.code || "") });
  } catch {
    return json(502, { ok: false, code: "refund_service_unavailable" });
  }
}
