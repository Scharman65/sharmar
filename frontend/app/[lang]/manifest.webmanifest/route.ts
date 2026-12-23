// Web app manifest per language. Needed so owners can add Sharmar to the iPhone Home Screen, which is the
// only way iOS allows website push notifications. Opens straight into the owner account.
import { isLang } from "@/i18n";

export const dynamic = "force-static";

export function generateStaticParams() {
  return [{ lang: "en" }, { lang: "ru" }, { lang: "me" }];
}

export async function GET(_req: Request, ctx: { params: Promise<{ lang: string }> }) {
  const { lang: raw } = await ctx.params;
  const lang = isLang(raw) ? raw : "en";
  const manifest = {
    name: "Sharmar",
    short_name: "Sharmar",
    lang,
    start_url: `/${lang}/owner-dashboard`,
    scope: "/",
    display: "standalone",
    background_color: "#0b1220",
    theme_color: "#0b1220",
    icons: [
      { src: "/brand/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/brand/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/brand/icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
  return new Response(JSON.stringify(manifest), {
    headers: { "content-type": "application/manifest+json; charset=utf-8", "cache-control": "public, max-age=3600" },
  });
}
