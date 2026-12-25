// Guest reviews (stage E). The guest's link and the owner's routes need the site's internal token (the link is
// also signed); the boat's visible reviews are public.
export default {
  routes: [
    { method: "GET", path: "/reviews/invite/:token", handler: "review.invite", config: { auth: false } },
    { method: "POST", path: "/reviews/invite/:token", handler: "review.submit", config: { auth: false } },
    { method: "GET", path: "/reviews/boat/:documentId", handler: "review.boat", config: { auth: false } },
    { method: "GET", path: "/owner/reviews", handler: "review.ownerList", config: { auth: false } },
    { method: "POST", path: "/owner/reviews/:id/reply", handler: "review.ownerReply", config: { auth: false } },
  ],
};
