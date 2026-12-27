export default {
  routes: [
    {
      method: "GET",
      path: "/admin-dashboard/summary",
      handler: "admin-dashboard.summary",
      config: {
        auth: false,
      },
    },
    {
      method: "GET",
      path: "/admin-dashboard/marketplace-analytics",
      handler: "admin-dashboard.marketplaceAnalytics",
      config: {
        auth: false,
      },
    },
    {
      method: "GET",
      path: "/admin-dashboard/moderation-events",
      handler: "admin-dashboard.moderationEvents",
      config: {
        auth: false,
      },
    },
    {
      method: "PATCH",
      path: "/admin-dashboard/booking-requests/:id/external-refund",
      handler: "admin-dashboard.updateExternalRefund",
      config: {
        auth: false,
      },
    },
    {
      method: "GET",
      path: "/admin-dashboard/bookings",
      handler: "admin-dashboard.bookingsList",
      config: { auth: false },
    },
    {
      method: "GET",
      path: "/admin-dashboard/bookings/:id",
      handler: "admin-dashboard.bookingDetail",
      config: { auth: false },
    },
    {
      method: "POST",
      path: "/admin-dashboard/bookings/:id/actions",
      handler: "admin-dashboard.bookingAction",
      config: { auth: false },
    },
    {
      method: "POST",
      path: "/admin-dashboard/bookings/:id/refund-bank",
      handler: "admin-dashboard.bookingRefundBank",
      config: { auth: false },
    },
    {
      method: "GET",
      path: "/admin-dashboard/boats/:documentId/calendar",
      handler: "admin-dashboard.boatCalendar",
      config: { auth: false },
    },
    {
      method: "GET",
      path: "/admin-dashboard/boats/:documentId/calendar-sync",
      handler: "admin-dashboard.boatCalendarSync",
      config: { auth: false },
    },
    {
      method: "POST",
      path: "/admin-dashboard/boats/:documentId/calendar-sync/feeds",
      handler: "admin-dashboard.boatCalendarFeedAdd",
      config: { auth: false },
    },
    {
      method: "DELETE",
      path: "/admin-dashboard/boats/:documentId/calendar-sync/feeds/:id",
      handler: "admin-dashboard.boatCalendarFeedRemove",
      config: { auth: false },
    },
    {
      method: "POST",
      path: "/admin-dashboard/boats/:documentId/calendar-sync/export-link",
      handler: "admin-dashboard.boatCalendarExportRotate",
      config: { auth: false },
    },
    {
      method: "POST",
      path: "/admin-dashboard/boats/:documentId/closed-time",
      handler: "admin-dashboard.boatCloseTime",
      config: { auth: false },
    },
    {
      method: "POST",
      path: "/admin-dashboard/boats/:documentId/closed-time/:id/open",
      handler: "admin-dashboard.boatOpenTime",
      config: { auth: false },
    },
    {
      method: "GET",
      path: "/admin-dashboard/reviews",
      handler: "admin-dashboard.reviewsList",
      config: { auth: false },
    },
    {
      method: "POST",
      path: "/admin-dashboard/reviews/:id/:action",
      handler: "admin-dashboard.reviewVisibility",
      config: { auth: false },
    },
    {
      method: "GET",
      path: "/admin-dashboard/reports",
      handler: "admin-dashboard.reports",
      config: { auth: false },
    },
    {
      method: "GET",
      path: "/admin-dashboard/owner-documents/:fileId",
      handler: "admin-dashboard.ownerDocument",
      config: { auth: false },
    },
    {
      method: "GET",
      path: "/admin-dashboard/translations",
      handler: "admin-dashboard.translationJobs",
      config: { auth: false },
    },
    {
      method: "POST",
      path: "/admin-dashboard/translations/:documentId/run",
      handler: "admin-dashboard.translationRun",
      config: { auth: false },
    },
  ],
};
