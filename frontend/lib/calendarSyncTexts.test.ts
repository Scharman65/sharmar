import test from "node:test";
import assert from "node:assert/strict";
import { calendarExportUrl, calendarSyncCopy, calendarSyncErrorText, calendarSyncWarningText, CALENDAR_SYNC_COPY } from "./calendarSyncTexts.ts";
import { ownerErrorText } from "./ownerErrorText.ts";

test("every sync code has words in every language; unknown codes get a plain sentence", () => {
  for (const code of ["feed_timeout", "not_a_calendar", "feed_limit_reached", "feed_address_not_allowed"]) {
    for (const lang of ["ru", "en", "me"]) assert.ok(calendarSyncErrorText(code, lang).length > 10, `${code}/${lang}`);
  }
  assert.match(calendarSyncErrorText("something_new", "ru"), /^Не удалось/);
  assert.match(calendarSyncWarningText("recurrence_unsupported", "me") || "", /sedmično/);
  assert.equal(calendarSyncWarningText("nope", "ru"), null);
});

test("the three languages have the same words", () => {
  const keys = Object.keys(CALENDAR_SYNC_COPY.ru).sort();
  assert.deepEqual(Object.keys(CALENDAR_SYNC_COPY.en).sort(), keys);
  assert.deepEqual(Object.keys(CALENDAR_SYNC_COPY.me).sort(), keys);
  assert.equal(calendarSyncCopy("de").title, "Calendar sync");
});

test("the Sharmar link is served by the CMS", () => {
  assert.equal(calendarExportUrl("abc_DEF-1", "https://staging-api.sharmar.me/"), "https://staging-api.sharmar.me/api/calendar/abc_DEF-1.ics");
  assert.equal(calendarExportUrl("t", undefined), "https://api.sharmar.me/api/calendar/t.ics");
});

test("the owner sees calendar refusals and warnings in his language", () => {
  assert.match(ownerErrorText("ru", "calendar_busy"), /занято в другом календаре/);
  assert.match(ownerErrorText("en", "calendar_not_refreshed"), /^Confirmed\./);
});
