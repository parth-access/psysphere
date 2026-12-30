import { test } from "node:test";
import assert from "node:assert/strict";
import { pricing } from "@/constants/pricing";
import { addMonths, planMonths } from "./plans";

const MONTHS: Record<string, number> = { Monthly: 1, Quarterly: 3, "Half Yearly": 6, Yearly: 12 };

test("every plan's fee, saving and class count follow from its monthly plan", () => {
  for (const course of Object.values(pricing)) {
    for (const plans of Object.values(course)) {
      const monthly = plans.find((p) => p.name === "Monthly")!;
      for (const p of plans) {
        assert.equal(p.price + (p.save ?? 0), monthly.price * MONTHS[p.name], `${p.id}: fee plus saving`);
        assert.equal(planMonths(p.id), MONTHS[p.name], `${p.id}: months`);
        assert.equal(p.classes, monthly.classes * MONTHS[p.name], `${p.id}: classes`);
      }
    }
  }
});

test("adding months keeps the day, or uses the last day of a shorter month", () => {
  assert.equal(addMonths("2026-12-30", 1), "2027-01-30");
  assert.equal(addMonths("2027-01-31", 1), "2027-02-28");
  assert.equal(addMonths("2027-11-30", 3), "2028-02-29");
  assert.equal(addMonths("2026-12-30", 12), "2027-12-30");
});
