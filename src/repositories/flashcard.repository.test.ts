import assert from "node:assert/strict";
import { afterEach, mock, test } from "node:test";
import { Flashcard } from "../models";
import { Difficulty } from "../types";
import flashcardRepository from "./flashcard.repository";

const USER = "6b2c88071bcfb31b3fcc13cd";
const SET = "6b2c88071bcfb31b3fcc13ce";
const CARD = "6b2c88071bcfb31b3fcc13cf";

// Looks at what reaches the MongoDB driver, after Mongoose added its defaults
const mockUpdate = (result: object | null = { _id: SET, cards: [] }) =>
  mock.method(
    Flashcard.collection,
    "findOneAndUpdate",
    (async () => result) as never
  );

const getCall = (update: ReturnType<typeof mockUpdate>) => {
  assert.equal(update.mock.callCount(), 1);
  const [filter, changes, options] = update.mock.calls[0]!.arguments as any[];
  return { filter, changes, options };
};

afterEach(() => mock.restoreAll());

test("adds a card that is new and due", async () => {
  const update = mockUpdate();

  await flashcardRepository.addCard(SET, USER, { question: "Q", answer: "A" });

  const { filter, changes, options } = getCall(update);
  assert.equal(String(filter._id), SET);
  assert.equal(String(filter.userId), USER);
  assert.equal(options.returnDocument, "after");
  const { _id, ...card } = changes.$push.cards.toObject();
  assert.ok(_id);
  assert.deepEqual(card, {
    question: "Q",
    answer: "A",
    difficulty: "medium",
    topic: "",
    lastReviewed: null,
    reviewCount: 0,
    dueDay: null,
    interval: 0,
    ease: 2.5,
    isStarred: false,
  });
});

test("changes only the text and difficulty of a card", async () => {
  const update = mockUpdate();

  await flashcardRepository.updateCard(SET, CARD, USER, {
    question: "Q",
    answer: "A",
    difficulty: Difficulty.HARD,
  });

  const { filter, changes } = getCall(update);
  assert.equal(String(filter._id), SET);
  assert.equal(String(filter.userId), USER);
  assert.equal(String(filter["cards._id"]), CARD);
  const { updatedAt, ...set } = changes.$set;
  assert.deepEqual(set, {
    "cards.$.question": "Q",
    "cards.$.answer": "A",
    "cards.$.difficulty": "hard",
  });
});

test("keeps the difficulty when none is given", async () => {
  const update = mockUpdate();

  await flashcardRepository.updateCard(SET, CARD, USER, {
    question: "Q",
    answer: "A",
  });

  assert.equal("cards.$.difficulty" in getCall(update).changes.$set, false);
});

test("deletes one card and keeps the set", async () => {
  const update = mockUpdate();

  const set = await flashcardRepository.deleteCard(SET, CARD, USER);

  const { filter, changes } = getCall(update);
  assert.equal(String(filter._id), SET);
  assert.equal(String(filter.userId), USER);
  // Without this, deleting an unknown card would look like it worked
  assert.equal(String(filter["cards._id"]), CARD);
  assert.equal(String(changes.$pull.cards._id), CARD);
  assert.deepEqual(set?.cards, []);
});

test("returns nothing when the card is not there", async () => {
  mockUpdate(null);
  assert.equal(await flashcardRepository.deleteCard(SET, CARD, USER), null);
});

const mockCard = (card: object | null) =>
  mock.method(
    Flashcard.collection,
    "findOne",
    (async () => card && { _id: SET, cards: [card] }) as never
  );

test("stars a card by its id, whatever its position is by then", async () => {
  for (const isStarred of [false, true]) {
    mockCard({ _id: CARD, isStarred });
    const update = mockUpdate();

    const response = await flashcardRepository.toggleStarFlashcard(CARD, USER);

    const { filter, changes } = getCall(update);
    assert.equal(String(filter.userId), USER);
    assert.equal(String(filter["cards._id"]), CARD);
    assert.equal(changes.$set["cards.$.isStarred"], !isStarred);
    assert.equal(response.statusCode, 200);
    assert.equal(
      response.message,
      isStarred ? "Flashcard unstarred" : "Flashcard starred"
    );
    mock.restoreAll();
  }
});

test("cannot star a card that is not there", async () => {
  mockCard(null);
  const update = mockUpdate(null);
  const response = await flashcardRepository.toggleStarFlashcard(CARD, USER);
  assert.equal(response.statusCode, 404);
  assert.equal(update.mock.callCount(), 0);
});

test("cannot star a card that was deleted a moment ago", async () => {
  mockCard({ _id: CARD, isStarred: false });
  mockUpdate(null);
  const response = await flashcardRepository.toggleStarFlashcard(CARD, USER);
  assert.equal(response.statusCode, 404);
});
