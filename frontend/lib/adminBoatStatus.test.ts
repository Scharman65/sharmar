import assert from "node:assert/strict";
import test from "node:test";

import { boatNextStep } from "./adminBoatStatus";

test("each boat says in one sentence what state it is in and who acts", () => {
  assert.deepEqual(boatNextStep({ moderationStatus: "submitted", published: false, issues: [] }, "ru").tone, "red");
  assert.match(boatNextStep({ moderationStatus: "under_review", published: false, issues: ["нет перевода на ME"] }, "ru").text, /опубликовать пока нельзя: нет перевода на ME/);
  assert.deepEqual(boatNextStep({ moderationStatus: "published", published: true, issues: [] }, "ru"), { tone: "green", text: "Опубликована, гости видят её в каталоге. Всё в порядке.", category: "published" });
  assert.equal(boatNextStep({ moderationStatus: "", published: true, issues: ["нет фото"] }, "ru").tone, "yellow");
  assert.match(boatNextStep({ moderationStatus: "draft", published: false, issues: [] }, "ru").text, /Ждём владельца/);
  assert.equal(boatNextStep({ moderationStatus: "archived", published: false, issues: [] }, "en").tone, "grey");
  assert.equal(boatNextStep({ moderationStatus: "approved", published: false, issues: [] }, "ru").category, "admin");
  assert.equal(boatNextStep({ moderationStatus: "needs_changes", published: false, issues: [] }, "ru").category, "owner");
});
