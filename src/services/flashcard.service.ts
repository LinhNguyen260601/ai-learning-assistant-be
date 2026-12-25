import mongoose, { isValidObjectId } from "mongoose";
import { STATUS_CODES } from "../constants";
import {
  documentRepository,
  flashcardRepository,
  studyDayRepository,
} from "../repositories";
import type { FlashcardEntity, Response } from "../types";
import { compareDue, getToday, isDue, isRating, parseCardInput } from "../utils";

/** Cards in one review session */
const SESSION_SIZE = 20;

type DueCard = Pick<
  FlashcardEntity["cards"][number],
  | "_id"
  | "question"
  | "answer"
  | "difficulty"
  | "topic"
  | "isStarred"
  | "reviewCount"
  | "dueDay"
> & {
  documentId: string;
  documentTitle: string;
};

const NOT_FOUND = {
  success: false,
  statusCode: STATUS_CODES.NOT_FOUND,
  message: "Flashcard not found",
};

const DOCUMENT_NOT_FOUND = {
  ...NOT_FOUND,
  message: "Document not found",
};

const badRequest = (message: string) => ({
  success: false,
  statusCode: STATUS_CODES.BAD_REQUEST,
  message,
});

class FlashcardService {
  public getFlashcards = async (
    userId: string,
    documentId: string
  ): Promise<Response<{ flashcards: FlashcardEntity[]; count: number }>> => {
    try {
      const { data: flashcards, count } =
        await flashcardRepository.getFlashcards(userId, documentId);
      return {
        success: true,
        statusCode: STATUS_CODES.OK,
        message: "Flashcards fetched successfully",
        data: {
          flashcards,
          count,
        },
      };
    } catch (error) {
      throw error;
    }
  };

  public getAllFlashcardSets = async (
    userId: string
  ): Promise<Response<{ flashcardSets: FlashcardEntity[]; count: number }>> => {
    try {
      const { data: flashcardSets, count } =
        await flashcardRepository.getAllFlashcardSets(userId);
      return {
        success: true,
        statusCode: STATUS_CODES.OK,
        message: "Flashcard sets fetched successfully",
        data: {
          flashcardSets,
          count,
        },
      };
    } catch (error) {
      throw error;
    }
  };

  /** The next cards to review: planned reviews first, then new cards */
  public getDueCards = async (
    userId: string,
    timeZone?: string
  ): Promise<Response<{ cards: DueCard[]; total: number }>> => {
    const today = getToday(timeZone);
    const [{ data: flashcardSets }, titles] = await Promise.all([
      flashcardRepository.getAllFlashcardSets(userId),
      documentRepository.findTitles(userId),
    ]);

    const cards = flashcardSets
      .flatMap(({ cards, documentId }) =>
        cards
          .filter((card) => isDue(card, today))
          .map((card) => ({
            ...card,
            documentId,
            documentTitle: titles.get(documentId) ?? "",
          }))
      )
      .sort(compareDue);

    return {
      success: true,
      statusCode: STATUS_CODES.OK,
      message: "Due flashcards fetched successfully",
      data: { cards: cards.slice(0, SESSION_SIZE), total: cards.length },
    };
  };

  public reviewFlashcard = async (
    userId: string,
    cardId: string,
    rating?: unknown,
    timeZone?: string
  ): Promise<Response<FlashcardEntity>> => {
    try {
      if (rating !== undefined && !isRating(rating))
        return {
          success: false,
          statusCode: STATUS_CODES.BAD_REQUEST,
          message: "Rating must be again, hard, good or easy",
        };

      const today = getToday(timeZone);
      const flashcardSet = await flashcardRepository.reviewFlashcard(
        cardId,
        userId,
        today,
        rating
      );
      if (flashcardSet.success) await studyDayRepository.record(userId, today);

      return flashcardSet;
    } catch (error) {
      throw error;
    }
  };

  public toggleStarFlashcard = async (
    userId: string,
    cardId: string
  ): Promise<Response<FlashcardEntity>> => {
    try {
      const flashcardSet = await flashcardRepository.toggleStarFlashcard(
        cardId,
        userId
      );
      return flashcardSet;
    } catch (error) {
      throw error;
    }
  };

  public deleteFlashcard = async (
    id: string,
    userId: string
  ): Promise<Response<FlashcardEntity>> => {
    try {
      const flashcardSet = await flashcardRepository.deleteFlashcard(
        id,
        userId
      );
      return flashcardSet;
    } catch (error) {
      throw error;
    }
  };

  /** Saves the set and its first card together, so no set is left empty */
  public createSet = async (
    userId: string,
    body: unknown
  ): Promise<Response<FlashcardEntity>> => {
    const { documentId } = (body ?? {}) as Record<string, unknown>;
    // The type check matters: isValidObjectId accepts numbers too
    if (typeof documentId !== "string" || !isValidObjectId(documentId))
      return DOCUMENT_NOT_FOUND;
    const input = parseCardInput(body);
    if ("error" in input) return badRequest(input.error);
    if (!(await documentRepository.isOwnedBy(documentId, userId)))
      return DOCUMENT_NOT_FOUND;

    const data = await flashcardRepository.createFlashcardSet({
      userId: new mongoose.Types.ObjectId(userId),
      documentId,
      cards: [input.card],
    });
    return {
      success: true,
      statusCode: STATUS_CODES.CREATED,
      message: "Card added to a new set",
      data,
    };
  };

  public addCard = async (
    userId: string,
    setId: string | undefined,
    body: unknown
  ): Promise<Response<FlashcardEntity>> => {
    if (!setId || !isValidObjectId(setId)) return NOT_FOUND;
    const input = parseCardInput(body);
    if ("error" in input) return badRequest(input.error);

    const data = await flashcardRepository.addCard(setId, userId, input.card);
    if (!data) return NOT_FOUND;
    return {
      success: true,
      statusCode: STATUS_CODES.CREATED,
      message: "Card added",
      data,
    };
  };

  public updateCard = async (
    userId: string,
    setId: string | undefined,
    cardId: string | undefined,
    body: unknown
  ): Promise<Response<FlashcardEntity>> => {
    if (!setId || !cardId || ![setId, cardId].every(isValidObjectId))
      return NOT_FOUND;
    const input = parseCardInput(body);
    if ("error" in input) return badRequest(input.error);

    const data = await flashcardRepository.updateCard(
      setId,
      cardId,
      userId,
      input.card
    );
    if (!data) return NOT_FOUND;
    return {
      success: true,
      statusCode: STATUS_CODES.OK,
      message: "Card saved",
      data,
    };
  };

  public deleteCard = async (
    userId: string,
    setId: string | undefined,
    cardId: string | undefined
  ): Promise<Response<FlashcardEntity>> => {
    if (!setId || !cardId || ![setId, cardId].every(isValidObjectId))
      return NOT_FOUND;

    const data = await flashcardRepository.deleteCard(setId, cardId, userId);
    if (!data) return NOT_FOUND;
    return {
      success: true,
      statusCode: STATUS_CODES.OK,
      message: "Card deleted",
      data,
    };
  };
}

export default new FlashcardService();
