import assert from "node:assert/strict";
import test from "node:test";

import { journalLines } from "./adminJournal";

test("log lines are plain sentences with names, local time and day headers", () => {
  const lines = journalLines(
    [
      { id: 1, entity_type: "owner_profile", entity_id: 2, action: "confirm_whatsapp", actor: "admin", comment: "Написал в WhatsApp", occurred_at: "2026-12-24T20:09:00Z" },
      { id: 2, entity_type: "boat", entity_document_id: "ysn", action: "publish_logical_boat", actor: "admin", occurred_at: "2026-12-23T23:44:04Z" },
      { id: 3, entity_type: "experience", entity_document_id: "r1", action: "reject", actor: "admin", comment: "Нет фото", occurred_at: "2026-12-20T10:00:00Z" },
      { id: 4, entity_type: "boat", entity_document_id: "gone", action: "archive", actor: "admin", occurred_at: "bad" },
    ],
    { owners: { "2": "Дима Майор" }, boats: { ysn: "Beneteau Oceanis 46" }, routes: { r1: "Петровац" } },
    "ru",
    new Date("2026-12-24T21:00:00Z")
  );
  assert.deepEqual(
    lines.map((l) => [l.day, l.time, l.sentence, l.comment]),
    [
      ["Сегодня", "21:09", "Админ подтвердил номер WhatsApp владельца «Дима Майор»", "Написал в WhatsApp"],
      ["Сегодня", "00:44", "Админ опубликовал со всеми языками и маршрутами лодку «Beneteau Oceanis 46»", null],
      ["20 декабря 2026 г.", "11:00", "Админ отклонил маршрут «Петровац»", "Нет фото"],
      ["—", "", "Админ отправил в архив лодку «без названия»", null],
    ]
  );
  assert.deepEqual(lines.map((l) => l.kind), ["owner", "boat", "route", "boat"]);
});

test("admin closed time reads as a sentence with the boat and the days", () => {
  const lines = journalLines(
    [
      {
        id: 7,
        entity_type: "boat",
        entity_document_id: "doc-A",
        action: "admin_closed_time",
        actor: "sharmar-admin",
        comment: "Ремонт двигателя",
        occurred_at: "2026-12-24T22:00:00.000Z",
        metadata: { start_utc: "2026-12-24T23:00:00Z", end_utc: "2027-03-31T22:00:00Z" },
      },
    ],
    { owners: {}, boats: { "doc-A": "Beneteau oceanis 46" }, routes: {} },
    "ru",
    new Date("2026-12-24T22:30:00Z")
  );
  assert.equal(lines[0].sentence, "Админ закрыл время у лодки «Beneteau oceanis 46» (25 дек. 2026 г. – 31 мар. 2027 г.)");
  assert.equal(lines[0].comment, "Ремонт двигателя");
});

test("journal: hiding and restoring a guest review (stage E)", () => {
  const lines = journalLines(
    [
      {
        id: 7,
        entity_type: "boat",
        entity_document_id: "doc-A",
        action: "review_hidden",
        actor: "sharmar-admin",
        comment: "оскорбления",
        occurred_at: "2026-12-25T10:00:00.000Z",
        metadata: { review_id: 3, rating: 2 },
      },
      {
        id: 8,
        entity_type: "boat",
        entity_document_id: "doc-A",
        action: "review_shown",
        actor: "sharmar-admin",
        occurred_at: "2026-12-25T11:00:00.000Z",
        metadata: { review_id: 3, rating: 2 },
      },
    ],
    { owners: {}, boats: { "doc-A": "Oceanis 46" }, routes: {} },
    "ru",
    new Date("2026-12-25T12:00:00Z")
  );
  // Newest first.
  assert.equal(lines[0].sentence, "Админ вернул на сайт отзыв ★★☆☆☆ о лодке «Oceanis 46»");
  assert.equal(lines[1].sentence, "Админ скрыл отзыв ★★☆☆☆ о лодке «Oceanis 46»");
  assert.equal(lines[1].comment, "оскорбления");
});
