export default {
  routes: [
    {
      method: "GET",
      path: "/trip-confirmations/:token",
      handler: "trip-confirmation.view",
      config: { auth: false },
    },
    {
      method: "POST",
      path: "/trip-confirmations/:token/respond",
      handler: "trip-confirmation.respond",
      config: { auth: false },
    },
  ],
};
