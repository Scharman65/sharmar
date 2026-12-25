// Marina list for client components. The header marina filter used to call the CMS from the browser, which the
// CMS CORS list allows only for sharmar.me (Preview pages showed a CORS error, 25.12.2026). Same-origin here.
import { NextRequest, NextResponse } from "next/server";
import { fetchLocations } from "@/lib/strapi";

export const runtime = "nodejs";
export const revalidate = 300;

const LANGS = new Set(["en", "ru", "me"]);

export async function GET(req: NextRequest) {
  const raw = req.nextUrl.searchParams.get("lang") || "en";
  const lang = LANGS.has(raw) ? raw : "en";
  try {
    const rows = await fetchLocations(lang);
    const data = rows
      .filter((row) => typeof row.slug === "string" && row.slug)
      .map((row) => ({ id: row.id, slug: row.slug, name: row.name ?? null }));
    return NextResponse.json({ ok: true, data }, { headers: { "Cache-Control": "public, max-age=60, s-maxage=300" } });
  } catch {
    return NextResponse.json({ ok: false, code: "locations_unavailable", data: [] }, { status: 502 });
  }
}
