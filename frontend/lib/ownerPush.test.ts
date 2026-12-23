import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { isIosDevice, ownerPushTexts, pushSupport, urlBase64ToUint8Array } from "./ownerPush";

const IPHONE_17 = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1";
const IPHONE_15 = "Mozilla/5.0 (iPhone; CPU iPhone OS 15_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/15.6 Mobile/15E148 Safari/604.1";
const ANDROID = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36";
const IPAD_DESKTOP_UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15";
const all = { hasServiceWorker: true, hasPushManager: true, hasNotification: true };

test("iPhone needs the Home Screen; Android and computers work in the browser", () => {
  assert.equal(pushSupport({ userAgent: IPHONE_17, standalone: false, ...all }), "ios_add_to_home_screen");
  assert.equal(pushSupport({ userAgent: IPHONE_17, standalone: true, ...all }), "supported");
  assert.equal(pushSupport({ userAgent: IPHONE_15, standalone: true, ...all }), "ios_too_old");
  assert.equal(pushSupport({ userAgent: ANDROID, standalone: false, ...all }), "supported");
  assert.equal(pushSupport({ userAgent: ANDROID, standalone: false, ...all, hasPushManager: false }), "unsupported");
  assert.ok(isIosDevice(IPAD_DESKTOP_UA, 5), "iPad that pretends to be a Mac");
  assert.ok(!isIosDevice(IPAD_DESKTOP_UA, 0));
});

test("VAPID key decoding", () => {
  const bytes = urlBase64ToUint8Array("AQID_-8");
  assert.deepEqual(Array.from(bytes), [1, 2, 3, 255, 239]);
});

test("texts exist in all three languages", () => {
  const keys = (l: string) => Object.keys(ownerPushTexts(l)).sort().join(",");
  assert.equal(keys("ru"), keys("en"));
  assert.equal(keys("me"), keys("en"));
  assert.equal(ownerPushTexts("ru").iosSteps.length, 4);
  assert.equal(ownerPushTexts("ru").devices(2), "Устройств с уведомлениями: 2.");
});

test("wiring: session-checked routes, safe service worker, manifest opens the owner account", () => {
  const route = readFileSync(new URL("../app/api/owner/push/route.ts", import.meta.url), "utf8");
  for (const fn of ["GET", "POST", "DELETE"]) {
    const body = route.slice(route.indexOf(`export async function ${fn}`));
    assert.match(body.slice(0, 300), /getAuthenticatedOwner\(req\)/, `${fn} checks the owner session`);
  }
  // The owner id comes from the session, never from the request body.
  assert.match(route, /user_id: owner\.auth\.owner\.id/);
  assert.doesNotMatch(route, /body\?\.user_id/);
  const sw = readFileSync(new URL("../public/owner-sw.js", import.meta.url), "utf8");
  assert.match(sw, /addEventListener\("push"/);
  assert.match(sw, /addEventListener\("notificationclick"/);
  assert.match(sw, /\/\^https:\\\/\\\/\/\.test\(data\.url\)/, "opens only https links");
  const manifest = readFileSync(new URL("../app/[lang]/manifest.webmanifest/route.ts", import.meta.url), "utf8");
  assert.match(manifest, /start_url: `\/\$\{lang\}\/owner-dashboard`/);
  assert.match(manifest, /display: "standalone"/);
  const layout = readFileSync(new URL("../app/[lang]/layout.tsx", import.meta.url), "utf8");
  assert.match(layout, /manifest: `\/\$\{lang\}\/manifest\.webmanifest`/);
  const dash = readFileSync(new URL("../app/[lang]/owner-dashboard/OwnerDashboardClient.tsx", import.meta.url), "utf8");
  assert.match(dash, /<OwnerPushCard lang=\{lang\} \/>/);
});
