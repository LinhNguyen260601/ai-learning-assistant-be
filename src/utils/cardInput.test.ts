import assert from "node:assert/strict";
import { test } from "node:test";
import { parseCardInput } from "./cardInput";

const VALID = { question: "Q", answer: "A" };

test("trims a card and keeps its difficulty", () => {
  assert.deepEqual(
    parseCardInput({ question: " Q ", answer: "\nA ", difficulty: "hard" }),
    { card: { question: "Q", answer: "A", difficulty: "hard" } }
  );
});

test("leaves out a difficulty that was not given", () => {
  assert.deepEqual(parseCardInput(VALID), { card: VALID });
});

test("needs a question and an answer", () => {
  for (const question of [undefined, null, 5, {}, "", "  "])
    assert.deepEqual(parseCardInput({ ...VALID, question }), {
      error: "Question is required",
    });
  for (const answer of [undefined, 5, " \n "])
    assert.deepEqual(parseCardInput({ ...VALID, answer }), {
      error: "Answer is required",
    });
  assert.deepEqual(parseCardInput(undefined), {
    error: "Question is required",
  });
});

test("limits how long a card can be, not counting spaces around it", () => {
  const longest = { question: "q".repeat(500), answer: "a".repeat(10_000) };
  assert.deepEqual(
    parseCardInput({ ...longest, question: ` ${longest.question} ` }),
    { card: longest }
  );
  assert.deepEqual(parseCardInput({ ...VALID, question: "q".repeat(501) }), {
    error: "Question must be 500 characters or fewer",
  });
  assert.deepEqual(parseCardInput({ ...VALID, answer: "a".repeat(10_001) }), {
    error: "Answer must be 10,000 characters or fewer",
  });
});

test("only takes a known difficulty", () => {
  for (const difficulty of ["extreme", "", null, 1])
    assert.deepEqual(parseCardInput({ ...VALID, difficulty }), {
      error: "Difficulty must be easy, medium or hard",
    });
});
