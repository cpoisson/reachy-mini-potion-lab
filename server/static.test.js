import { test } from "node:test";
import assert from "node:assert/strict";
import { resolveInside } from "./static.js";

test("resolveInside keeps paths inside the root", () => {
  assert.equal(resolveInside("/srv/web", "/a/b.js"), "/srv/web/a/b.js");
  assert.equal(resolveInside("/srv/web", "/"), "/srv/web/");
  assert.equal(resolveInside("/srv/web", "/../secret"), null);
  assert.equal(resolveInside("/srv/web", "/%2e%2e/secret"), null);
  assert.equal(resolveInside("/srv/web", "/..%2fweb-evil/x"), null);
  assert.equal(resolveInside("/srv/web", "/a%00b"), null);
});
