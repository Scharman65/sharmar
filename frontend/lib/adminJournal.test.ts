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
