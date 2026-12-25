import assert from "node:assert/strict";
import test from "node:test";

import { boatChanges, draftAndPublished, draftModerationStatus, routeChanges } from "./adminBoatChanges.ts";
import { boatNextStep } from "./adminBoatStatus.ts";

const published = {
  locale: "ru", publishedAt: "2026-07-29T10:00:00.000Z", moderation_status: "published", title: "Oceanis 46",
  description: "Старое", capacity: 8, price_per_day: 500, currency: "EUR", marina_name: "Бар",
  image_urls: ["a.jpg", "b.jpg"], instant_booking: false,
};
const draft = {
  ...published, publishedAt: null, moderation_status: "submitted", description: "Новое", capacity: 10,
  price_per_day: 550, image_urls: ["a.jpg", "b.jpg", "c.jpg"],
};

test("the admin sees what the owner changed on a published boat", () => {
  assert.deepEqual(boatChanges(draft, published, "ru"), [
    "Гостей: 8 → 10",
    "Цена в день: 500 EUR → 550 EUR",
    "Описание изменено",
    "Фото: 2 → 3",
  ]);
  assert.deepEqual(boatChanges(published, published, "ru"), []);
  assert.deepEqual(boatChanges(null, published, "ru"), []);
  assert.deepEqual(boatChanges({ ...published, image_urls: ["b.jpg", "a.jpg"] }, published, "en"), ["Photos: replaced"]);
});

test("draft and published rows are paired by language; the draft carries the review status", () => {
  const rows = [published, draft, { ...published, locale: "en" }];
  assert.deepEqual(draftAndPublished(rows, "ru"), { draft, published });
  assert.deepEqual(draftAndPublished(rows, "sr-Latn-ME"), { draft, published }, "falls back to a language with both");
  assert.equal(draftModerationStatus(rows), "submitted");
});

test("a live boat with changes needs the admin; with a request for changes it waits for the owner", () => {
  const changed = boatNextStep({ moderationStatus: "published", published: true, issues: [], draftStatus: "submitted" }, "ru");
  assert.equal(changed.category, "admin");
  assert.match(changed.text, /Владелец изменил опубликованную лодку/);
  const waiting = boatNextStep({ moderationStatus: "published", published: true, issues: [], draftStatus: "needs_changes" }, "ru");
  assert.equal(waiting.category, "owner");
  assert.match(waiting.text, /Гости видят прежнюю версию/);
  const fine = boatNextStep({ moderationStatus: "published", published: true, issues: [], draftStatus: "published" }, "ru");
  assert.equal(fine.category, "published");
});

test("route changes of a live boat: changed fields and new routes", () => {
  const pub = { locale: "ru", publishedAt: "2026-07-29T10:00:00.000Z", title: "Петровац", price: 500, duration_hours: 6, max_guests: 8, short_description: "Виды" };
  const routes = [
    { rows: [pub, { ...pub, publishedAt: null, price: 550, short_description: "Виды и ресторан" }] },
    { rows: [{ locale: "ru", publishedAt: null, title: "Будва", price: 700 }] },
    { rows: [pub, { ...pub, publishedAt: null }] },
  ];
  assert.deepEqual(routeChanges(routes, "ru", "ru"), [
    "Маршрут «Петровац»: цена 500 → 550, описание изменено",
    "Новый маршрут «Будва»",
  ]);
});
