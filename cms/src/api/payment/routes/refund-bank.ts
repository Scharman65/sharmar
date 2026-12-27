// Fee refund to a bank account (27.12.2026): the guest's personal link. Opened and submitted through the
// site's server only (internal token), never straight from the browser; the link itself is also signed.
export default {
  routes: [
    { method: "GET", path: "/refund-bank/:token", handler: "refund-bank.view", config: { auth: false } },
    { method: "POST", path: "/refund-bank/:token", handler: "refund-bank.submit", config: { auth: false } },
  ],
};
