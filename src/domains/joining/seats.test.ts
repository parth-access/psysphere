import { test } from "node:test";
import assert from "node:assert/strict";
import { holdsSeat } from "./seats";

const now = new Date("2026-12-27T10:00:00Z");
const later = new Date("2026-12-27T10:00:01Z");

test("an approved request holds its seat while its payment link works", () => {
  assert.equal(holdsSeat({ status: "approved", payTokenExpiresAt: later }, now), true);
});

test("an expired payment link gives the seat back", () => {
  assert.equal(holdsSeat({ status: "approved", payTokenExpiresAt: now }, now), false);
  assert.equal(holdsSeat({ status: "approved", payTokenExpiresAt: null }, now), false);
});

test("no request, or one still waiting for approval, holds nothing", () => {
  assert.equal(holdsSeat(undefined, now), false);
  assert.equal(holdsSeat({ status: "pending", payTokenExpiresAt: later }, now), false);
});
