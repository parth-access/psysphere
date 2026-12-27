import { test } from "node:test";
import assert from "node:assert/strict";
import { reportStart } from "./window";

const weekAgo = new Date("2026-12-20T04:30:00Z");

test("a student who joined this week is only judged from the day they joined", () => {
  const joined = new Date("2026-12-26T09:00:00Z");
  assert.equal(reportStart(weekAgo, joined), joined);
});

test("everyone else gets the whole week", () => {
  assert.equal(reportStart(weekAgo, new Date("2026-08-01T00:00:00Z")), weekAgo);
});
