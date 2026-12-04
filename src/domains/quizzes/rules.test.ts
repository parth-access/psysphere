import { test } from "node:test";
import assert from "node:assert/strict";
import { acceptsAnswers, gradeAnswers, LATE_GRACE_MS } from "./rules";

const options = [{ id: "a" }, { id: "b" }, { id: "c" }];
const questions = [
  { id: "q1", correctOptionId: "a", options },
  { id: "q2", correctOptionId: "b", options },
];

test("keeps only real answers to this quiz and counts the right ones", () => {
  const r = gradeAnswers(questions, { q1: "a", q2: "z", other: "a" });
  assert.deepEqual(r, { answers: { q1: "a" }, correct: 1 });
});

test("ignores answers that aren't strings", () => {
  const r = gradeAnswers(questions, { q1: ["a"], q2: 1 });
  assert.deepEqual(r, { answers: {}, correct: 0 });
});

test("accepts answers until the grace period after closing ends", () => {
  const closesAt = new Date("2026-12-04T10:00:00Z");
  const quiz = { releasedAt: new Date("2026-12-04T09:55:00Z"), closesAt };
  assert.equal(acceptsAnswers(quiz, new Date(closesAt.getTime() + LATE_GRACE_MS)), true);
  assert.equal(acceptsAnswers(quiz, new Date(closesAt.getTime() + LATE_GRACE_MS + 1)), false);
  assert.equal(acceptsAnswers({ releasedAt: null, closesAt: null }, closesAt), false);
});
