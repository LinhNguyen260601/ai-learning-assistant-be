import assert from "node:assert/strict";
import { test } from "node:test";
import { findCorrectOption, getQuizScore } from "./quizAnswers";

const options = ["14 percent", "86 percent", "90 percent", "100 percent"];

test("finds the correct option with or without a label", () => {
  for (const answer of [
    "86 percent",
    "O2: 86 percent",
    "o2: 86 Percent ",
    "[O2]: 86 percent",
    "O2",
    "O2: about 86 percent",
  ])
    assert.equal(findCorrectOption(answer, options), "86 percent", answer);
});

test("trusts the text over the label's number", () => {
  assert.equal(findCorrectOption("O1: 86 percent", options), "86 percent");
});

test("does not mistake an option for a label", () => {
  const formulas = ["O2", "CO2", "H2O", "N2"];
  assert.equal(findCorrectOption("O2", formulas), "O2");
  assert.equal(findCorrectOption("O3: H2O", formulas), "H2O");
});

test("returns undefined when no option matches", () => {
  assert.equal(findCorrectOption("50 percent", options), undefined);
  assert.equal(findCorrectOption("O7", options), undefined);
});

test("corrects the score of a quiz saved with labelled answers", () => {
  const quiz = {
    questions: [
      { options, correctAnswer: "O2: 86 percent" },
      { options, correctAnswer: "O1: 14 percent" },
    ],
    userAnswers: [
      { questionIndex: 0, selectedAnswer: "86 percent" },
      { questionIndex: 1, selectedAnswer: "90 percent" },
    ],
    totalQuestions: 2,
    score: 0,
    completedAt: new Date(),
  };
  assert.equal(getQuizScore(quiz), 50);
  assert.equal(getQuizScore({ ...quiz, completedAt: null }), 0);
});
