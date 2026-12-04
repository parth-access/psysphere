import { test } from "node:test";
import assert from "node:assert/strict";
import { scoreAnswers } from "./logic";

const questions = [
  { id: "q1", correctOptionId: "a" },
  { id: "q2", correctOptionId: "b" },
  { id: "q3", correctOptionId: "c" },
  { id: "q4", correctOptionId: "d" },
];

test("scores right, wrong and skipped answers with negative marking", () => {
  const r = scoreAnswers(questions, { q1: "a", q2: "b", q3: "a" }, { marksPerCorrect: 4, penaltyPerWrong: 1, xpPerCorrect: 10 });
  assert.deepEqual(r, { correct: 2, wrong: 1, skipped: 1, score: 7, maxScore: 16, xp: 20, maxXp: 40 });
});

test("a score can go below zero and fractional penalties round to 2 places", () => {
  const r = scoreAnswers(questions, { q1: "b", q2: "c", q3: "d" }, { marksPerCorrect: 1, penaltyPerWrong: 1 / 3, xpPerCorrect: 0 });
  assert.equal(r.score, -1);
  assert.equal(r.wrong, 3);
});

test("an empty answer counts as skipped, not wrong", () => {
  const r = scoreAnswers(questions, { q1: "" }, { marksPerCorrect: 4, penaltyPerWrong: 1, xpPerCorrect: 0 });
  assert.equal(r.skipped, 4);
  assert.equal(r.score, 0);
});
