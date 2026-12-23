import assert from "node:assert/strict";
import test from "node:test";

import { ownerDocumentHref } from "./adminOwnerDocuments";

test("owner documents open only through the admin route", () => {
  assert.equal(ownerDocumentHref({ id: 25 }), "/api/admin/owner-documents/25");
  assert.equal(ownerDocumentHref({ id: "9" }), "/api/admin/owner-documents/9");
  assert.equal(ownerDocumentHref({ id: "../x" }), null);
  assert.equal(ownerDocumentHref({ id: 0 }), null);
  assert.equal(ownerDocumentHref(null), null);
});
