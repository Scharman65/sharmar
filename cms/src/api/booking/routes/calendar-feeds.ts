export default {
  routes: [
    { method: "GET", path: "/owner/calendar-feeds", handler: "calendar-feeds.list", config: { auth: false } },
    { method: "POST", path: "/owner/calendar-feeds", handler: "calendar-feeds.add", config: { auth: false } },
    { method: "DELETE", path: "/owner/calendar-feeds/:id", handler: "calendar-feeds.remove", config: { auth: false } },
    { method: "POST", path: "/owner/calendar-feeds/export-link", handler: "calendar-feeds.rotateExport", config: { auth: false } },
  ],
};
