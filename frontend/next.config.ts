import type { NextConfig } from "next";

const isDev = process.env.NODE_ENV !== "production";

const nextConfig: NextConfig = {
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
    ],
    ...(isDev ? { unoptimized: true } : {}),
  },
};

export default nextConfig;
