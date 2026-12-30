import type { NextConfig } from "next";

const isDev = process.env.NODE_ENV !== "production";

type RemotePattern = NonNullable<NonNullable<NextConfig["images"]>["remotePatterns"]>[number];

// CMS media host for this build, taken from the build env (Preview -> staging CMS).
// Only https hosts other than api.sharmar.me are added, and only for /uploads.
function cmsMediaPattern(): RemotePattern | null {
  const raw = (process.env.NEXT_PUBLIC_STRAPI_URL || process.env.STRAPI_URL || "").trim();
  if (!raw) return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:" || url.hostname === "api.sharmar.me") return null;
    return { protocol: "https", hostname: url.hostname, pathname: "/uploads/**" };
  } catch {
    return null;
  }
}

const cmsPattern = cmsMediaPattern();

const nextConfig: NextConfig = {
  // Do not advertise the framework in an X-Powered-By header.
  poweredByHeader: false,
  ...(process.env.VERCEL ? {} : { turbopack: { root: __dirname } }),

  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          {
            key: "X-Content-Type-Options",
            value: "nosniff",
          },
          {
            key: "Strict-Transport-Security",
            value: "max-age=31536000",
          },
          {
            key: "X-Frame-Options",
            value: "DENY",
          },
          {
            // Minimal CSP that cannot break scripts/styles: no framing, no <base> hijack, no plugins.
            key: "Content-Security-Policy",
            value: "frame-ancestors 'none'; base-uri 'self'; object-src 'none'",
          },
          {
            // Booking / owner / payment URLs contain secret tokens: never send full URLs to other sites.
            key: "Referrer-Policy",
            value: "strict-origin-when-cross-origin",
          },
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(), geolocation=()",
          },
        ],
      },
      {
        // Pages addressed by secret tokens must never be indexed.
        source: "/:lang(en|ru|me)/:section(owner|payments|owner-reset-password|owner-verify-email)/:path*",
        headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }],
      },
    ];
  },

  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "api.sharmar.me",
        pathname: "/**",
      },
      {
        protocol: "http",
        hostname: "localhost",
        port: "1337",
        pathname: "/**",
      },
      ...(cmsPattern ? [cmsPattern] : []),
    ],
    ...(isDev ? { unoptimized: true } : {}),
  },
};

export default nextConfig;
