import assert from "node:assert/strict";
import { afterEach, mock, test } from "node:test";
import { Document, Quiz } from "../models";
import {
  documentRepository,
  flashcardRepository,
  studyDayRepository,
} from "../repositories";
import { getToday } from "../utils";
import progressService from "./progress.service";

const USER_ID = "6b2c88071bcfb31b3fcc13cd";
const NO_CARDS = { sets: 0, total: 0, reviewed: 0, starred: 0, due: 0 };

const mockData = (quizzes: object[], cards = NO_CARDS, days: string[] = []) => {
  mock.method(documentRepository, "getTotalDocuments", async () => 4);
  mock.method(flashcardRepository, "getCardCounts", async () => cards);
  mock.method(studyDayRepository, "getDays", async () => days);
  const cursor = (items: object[]) => (() => ({ toArray: async () => items })) as never;
  mock.method(Document.collection, "find", cursor([]));
  return mock.method(Quiz.collection, "find", cursor(quizzes));
};

const makeQuiz = (title: string, selectedAnswer?: string) => ({
  title,
  documentId: "a",
  // Too low on purpose: the score comes from the answers, not from here
  score: 0,
  totalQuestions: 1,
  completedAt: selectedAnswer ? new Date() : null,
  questions: [{ options: ["yes", "no"], correctAnswer: "yes" }],
  userAnswers: selectedAnswer ? [{ questionIndex: 0, selectedAnswer }] : [],
});

afterEach(() => mock.restoreAll());

test("sums up flashcards, quizzes and the study streak", async () => {
  const cards = { sets: 2, total: 20, reviewed: 9, starred: 3, due: 7 };
  const quizzes = [
    makeQuiz("right", "yes"),
    makeQuiz("wrong", "no"),
    makeQuiz("not taken"),
  ];
  mockData(quizzes, cards, [getToday()]);

  const { data } = await progressService.getDashboard(USER_ID);

  assert.deepEqual(data?.overview, {
    totalDocuments: 4,
    totalFlashcardSets: 2,
    totalFlashcards: 20,
    reviewedFlashcards: 9,
    starredFlashcards: 3,
    dueFlashcards: 7,
    totalQuizzes: 3,
    completedQuizzes: 2,
    averageScore: 50,
    studyStreak: 1,
  });
});

test("shows the 5 newest quizzes without their questions", async () => {
  const find = mockData(
    Array.from({ length: 6 }, (_, i) => makeQuiz(`Quiz ${i}`, "yes"))
  );

  const { data } = await progressService.getDashboard(USER_ID);

  const recent = data!.recentActivity.quizzes;
  assert.equal(recent.length, 5);
  assert.equal(recent[0]!.title, "Quiz 0");
  assert.equal(recent[0]!.score, 100);
  assert.equal("questions" in recent[0]!, false);
  assert.equal("userAnswers" in recent[0]!, false);
  const [, options] = find.mock.calls[0]!.arguments as any[];
  assert.deepEqual({ ...options.sort }, { createdAt: -1 });
});
