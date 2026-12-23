export default {
  routes: [
    { method: "GET", path: "/owner-push/config", handler: "owner-push.config", config: { auth: false } },
    { method: "POST", path: "/owner-push/subscriptions", handler: "owner-push.subscribe", config: { auth: false } },
    { method: "POST", path: "/owner-push/subscriptions/remove", handler: "owner-push.unsubscribe", config: { auth: false } },
    { method: "POST", path: "/owner-push/test", handler: "owner-push.test", config: { auth: false } },
  ],
};
