export default {
  routes: [
    {
      method: "GET",
      path: "/calendar/:file",
      handler: "calendar-export.feed",
      config: {
        auth: false,
      },
    },
  ],
};
