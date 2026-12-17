// Extra origins (e.g. local dev) come from CORS_EXTRA_ORIGINS="http://localhost:3000,..."
// and are never hard-coded into the production config.
const extraOrigins = String(process.env.CORS_EXTRA_ORIGINS || "")
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);

export default [
  'strapi::logger',
  'strapi::errors',
  'strapi::security',
  {
    name: 'strapi::cors',
    config: {
      origin: [
        'https://www.sharmar.me',
        'https://sharmar.me',
        ...extraOrigins,
      ],
      credentials: true,
    },
  },
  'strapi::poweredBy',
  'strapi::query',
  {
    name: 'strapi::body',
    config: {
      includeUnparsed: true,
    },
  },
  'strapi::session',
  'strapi::favicon',
  'strapi::public',
];
