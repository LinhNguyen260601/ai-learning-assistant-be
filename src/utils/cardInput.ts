import { Difficulty, type CardInput } from "../types";

const QUESTION_MAX = 500;
const ANSWER_MAX = 10_000;

const isDifficulty = (value: unknown): value is Difficulty =>
  Object.values(Difficulty).includes(value as Difficulty);

const getTextError = (
  name: string,
  text: string,
  max: number
): string | undefined => {
  if (!text) return `${name} is required`;
  if (text.length > max)
    return `${name} must be ${max.toLocaleString("en-US")} characters or fewer`;
};

/** Reads a card from a request, or says what is wrong with it */
export const parseCardInput = (
  body: unknown
): { card: CardInput } | { error: string } => {
  const { question, answer, difficulty } = (body ?? {}) as Record<
    string,
    unknown
  >;
  const card: CardInput = {
    question: typeof question === "string" ? question.trim() : "",
    answer: typeof answer === "string" ? answer.trim() : "",
  };

  const error =
    getTextError("Question", card.question, QUESTION_MAX) ??
    getTextError("Answer", card.answer, ANSWER_MAX);
  if (error) return { error };

  if (difficulty === undefined) return { card };
  if (!isDifficulty(difficulty))
    return { error: "Difficulty must be easy, medium or hard" };
  return { card: { ...card, difficulty } };
};
