import assert from "node:assert/strict";
import test from "node:test";
import {
  REVIEW_TOKEN,
  adminReviewErrorText,
  filterAdminReviews,
  inviteStateText,
  ownerReplyErrorText,
  ratingBadge,
  reviewErrorText,
  reviewsCountText,
  stars,
  tripMonthText,
} from "./reviews.ts";

test("catalogue badge only for boats with visible reviews", () => {
  assert.equal(ratingBadge(4.666, 12), "★ 4.7 (12)");
  assert.equal(ratingBadge(5, 1), "★ 5.0 (1)");
  assert.equal(ratingBadge(null, 0), null);
  assert.equal(ratingBadge(4, 0), null);
  assert.equal(ratingBadge(7, 3), null);
  assert.equal(ratingBadge(undefined, undefined), null);
});

test("stars and counts read naturally in every language", () => {
  assert.equal(stars(4), "★★★★☆");
  assert.equal(stars(0), "☆☆☆☆☆");
  assert.equal(reviewsCountText(1, "ru"), "1 отзыв");
  assert.equal(reviewsCountText(3, "ru"), "3 отзыва");
  assert.equal(reviewsCountText(11, "ru"), "11 отзывов");
  assert.equal(reviewsCountText(21, "ru"), "21 отзыв");
  assert.equal(reviewsCountText(2, "en"), "2 reviews");
  assert.equal(reviewsCountText(1, "en"), "1 review");
  assert.equal(reviewsCountText(5, "me"), "5 recenzija");
  assert.equal(reviewsCountText(2, "me"), "2 recenzije");
  assert.match(String(tripMonthText("2026-07", "ru")), /июль 2026/i);
  assert.match(String(tripMonthText("2026-07", "en")), /July 2026/);
  assert.equal(tripMonthText("bad", "en"), null);
});

test("review link shape and messages", () => {
  assert.ok(REVIEW_TOKEN.test("123.abcdefghijABCDEFGHIJ0123456789-_"));
  assert.ok(!REVIEW_TOKEN.test("123"));
  assert.ok(!REVIEW_TOKEN.test("123.short"));
  assert.ok(!REVIEW_TOKEN.test("../x.abcdefghijABCDEFGHIJ0123456789-_"));
  assert.equal(inviteStateText("open", "ru"), null);
  assert.match(String(inviteStateText("too_late", "ru")), /60 дней/);
  assert.match(reviewErrorText("already_reviewed", "en"), /already/);
  assert.match(reviewErrorText("something_else", "me"), /ponovo/);
  assert.match(ownerReplyErrorText("already_replied", "ru"), /уже ответили/);
  assert.match(ownerReplyErrorText(undefined, "en"), /try again/);
  assert.match(adminReviewErrorText("reason_required", "ru"), /причину/);
});

test("admin filter", () => {
  const list = [
    { id: 1, hidden: false },
    { id: 2, hidden: true },
  ];
  assert.deepEqual(filterAdminReviews(list, "all").map((r) => r.id), [1, 2]);
  assert.deepEqual(filterAdminReviews(list, "visible").map((r) => r.id), [1]);
  assert.deepEqual(filterAdminReviews(list, "hidden").map((r) => r.id), [2]);
});
