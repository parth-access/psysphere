import { test } from "node:test";
import assert from "node:assert/strict";
import { pricing } from "@/constants/pricing";

const MONTHS: Record<string, number> = { Monthly: 1, Quarterly: 3, "Half Yearly": 6, Yearly: 12 };

test("every plan's fee, saving and class count follow from its monthly plan", () => {
  for (const course of Object.values(pricing)) {
    for (const plans of Object.values(course)) {
      const monthly = plans.find((p) => p.name === "Monthly")!;
      for (const p of plans) {
        assert.equal(p.price + (p.save ?? 0), monthly.price * MONTHS[p.name], `${p.id}: fee plus saving`);
        assert.equal(p.classes, monthly.classes * MONTHS[p.name], `${p.id}: classes`);
      }
    }
  }
});
