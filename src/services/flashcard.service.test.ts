import assert from "node:assert/strict";
import { afterEach, mock, test } from "node:test";
import { documentRepository, flashcardRepository } from "../repositories";
import flashcardService from "./flashcard.service";

const USER = "6b2c88071bcfb31b3fcc13cd";
const SET = "6b2c88071bcfb31b3fcc13ce";
const CARD = "6b2c88071bcfb31b3fcc13cf";
const BODY = { question: " Q ", answer: "A", dueDay: "2020-01-01" };
const UPDATED = { _id: SET, cards: [] };

const mockRepository = (result: object | null = UPDATED) => ({
  addCard: mock.method(
    flashcardRepository,
    "addCard",
    (async () => result) as never
  ),
  updateCard: mock.method(
    flashcardRepository,
    "updateCard",
    (async () => result) as never
  ),
  deleteCard: mock.method(
    flashcardRepository,
    "deleteCard",
    (async () => result) as never
  ),
});

/** Every request that names a set, and a card where there is one */
const requests = (setId: string, cardId: string, body: unknown = BODY) => ({
  add: () => flashcardService.addCard(USER, setId, body),
  update: () => flashcardService.updateCard(USER, setId, cardId, body),
  delete: () => flashcardService.deleteCard(USER, setId, cardId),
});

afterEach(() => mock.restoreAll());

test("adds, edits and deletes a card, and returns the set", async () => {
  const repository = mockRepository();
  const { add, update, delete: remove } = requests(SET, CARD);

  const responses = [await add(), await update(), await remove()];

  assert.deepEqual(
    responses.map(({ statusCode }) => statusCode),
    [201, 200, 200]
  );
  for (const { success, data } of responses) {
    assert.equal(success, true);
    assert.equal(data, UPDATED);
  }
  const card = { question: "Q", answer: "A" };
  assert.deepEqual(repository.addCard.mock.calls[0]!.arguments, [
    SET,
    USER,
    card,
  ]);
  assert.deepEqual(repository.updateCard.mock.calls[0]!.arguments, [
    SET,
    CARD,
    USER,
    card,
  ]);
  assert.deepEqual(repository.deleteCard.mock.calls[0]!.arguments, [
    SET,
    CARD,
    USER,
  ]);
});

test("refuses a card without a question", async () => {
  const repository = mockRepository();
  const { add, update } = requests(SET, CARD, { question: " ", answer: "A" });

  for (const response of [await add(), await update()]) {
    assert.equal(response.statusCode, 400);
    assert.equal(response.message, "Question is required");
  }
  assert.equal(repository.addCard.mock.callCount(), 0);
  assert.equal(repository.updateCard.mock.callCount(), 0);
});

test("answers 404 for an id that is not one, without a query", async () => {
  const repository = mockRepository();
  const badSet = requests("nope", CARD);
  const badCard = requests(SET, "nope");

  for (const send of [
    badSet.add,
    badSet.update,
    badSet.delete,
    badCard.update,
    badCard.delete,
  ]) {
    const response = await send();
    assert.equal(response.statusCode, 404);
    assert.equal(response.message, "Flashcard not found");
  }
  for (const method of Object.values(repository))
    assert.equal(method.mock.callCount(), 0);
});

test("answers 404 when the set or card is missing or someone else's", async () => {
  mockRepository(null);
  for (const send of Object.values(requests(SET, CARD))) {
    const response = await send();
    assert.equal(response.success, false);
    assert.equal(response.statusCode, 404);
  }
});

const DOCUMENT = "6b2c88071bcfb31b3fcc13d0";

const mockCreate = (isOwner = true) => ({
  isOwnedBy: mock.method(
    documentRepository,
    "isOwnedBy",
    (async () => isOwner) as never
  ),
  createFlashcardSet: mock.method(
    flashcardRepository,
    "createFlashcardSet",
    (async () => UPDATED) as never
  ),
});

test("creates a set with its first card", async () => {
  const { isOwnedBy, createFlashcardSet } = mockCreate();

  const response = await flashcardService.createSet(USER, {
    ...BODY,
    documentId: DOCUMENT,
  });

  assert.equal(response.statusCode, 201);
  assert.equal(response.message, "Card added to a new set");
  assert.equal(response.data, UPDATED);
  assert.deepEqual(isOwnedBy.mock.calls[0]!.arguments, [DOCUMENT, USER]);
  const [set] = createFlashcardSet.mock.calls[0]!.arguments as any[];
  assert.equal(String(set.userId), USER);
  assert.equal(set.documentId, DOCUMENT);
  assert.deepEqual(set.cards, [{ question: "Q", answer: "A" }]);
});

test("does not create a set for a card without a question", async () => {
  const { createFlashcardSet } = mockCreate();

  const response = await flashcardService.createSet(USER, {
    documentId: DOCUMENT,
    question: " ",
    answer: "A",
  });

  assert.equal(response.statusCode, 400);
  assert.equal(response.message, "Question is required");
  assert.equal(createFlashcardSet.mock.callCount(), 0);
});

test("does not create a set for a document id that is not one", async () => {
  const { isOwnedBy, createFlashcardSet } = mockCreate();

  for (const body of [
    undefined,
    BODY,
    { ...BODY, documentId: 12 },
    { ...BODY, documentId: "nope" },
  ]) {
    const response = await flashcardService.createSet(USER, body);
    assert.equal(response.statusCode, 404);
    assert.equal(response.message, "Document not found");
  }
  assert.equal(isOwnedBy.mock.callCount(), 0);
  assert.equal(createFlashcardSet.mock.callCount(), 0);
});

test("does not create a set for a missing or someone else's document", async () => {
  const { createFlashcardSet } = mockCreate(false);

  const response = await flashcardService.createSet(USER, {
    ...BODY,
    documentId: DOCUMENT,
  });

  assert.equal(response.statusCode, 404);
  assert.equal(response.message, "Document not found");
  assert.equal(createFlashcardSet.mock.callCount(), 0);
});
