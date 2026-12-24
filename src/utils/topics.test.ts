import assert from "node:assert/strict";
import { test } from "node:test";
import { getTopicResults } from "./topics";

const question = (topic?: string) => ({
  options: ["A", "B", "C", "D"],
  correctAnswer: "A",
  topic,
});

test("lists the weakest topic first and ignores unfinished quizzes", () => {
  const quiz = {
    questions: [question("Hooks"), question("hooks "), question("JSX"), question()],
    userAnswers: [
      { questionIndex: 0, selectedAnswer: "B" },
      { questionIndex: 2, selectedAnswer: "A" },
      { questionIndex: 3, selectedAnswer: "B" },
    ],
    completedAt: new Date(),
  };
  assert.deepEqual(getTopicResults([quiz, { ...quiz, completedAt: null }]), [
    { topic: "Hooks", correct: 0, total: 2, accuracy: 0 },
    { topic: "JSX", correct: 1, total: 1, accuracy: 100 },
  ]);
});
