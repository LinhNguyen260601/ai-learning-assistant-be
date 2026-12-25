import mongoose from "mongoose";
import { Flashcard } from "../models";
import type {
  FlashcardEntity,
  Response,
  Difficulty,
  CardInput,
  CreateFlashcardDTO,
} from "../types";
import { STATUS_CODES } from "../constants";
import { scheduleReview, type Day, type Rating } from "../utils/schedule";

interface CardCounts {
  sets: number;
  total: number;
  reviewed: number;
  starred: number;
  due: number;
}

class FlashcardRepository {
  public deleteFlashcard = async (
    id: string,
    userId: string
  ): Promise<Response<FlashcardEntity>> => {
    const updatedFlashCardSet = await Flashcard.findOneAndDelete({
      _id: new mongoose.Types.ObjectId(id),
      userId: new mongoose.Types.ObjectId(userId),
    }).lean();

    if (!updatedFlashCardSet) {
      return {
        success: false,
        statusCode: STATUS_CODES.NOT_FOUND,
        message: "Flashcard not found",
      };
    }

    return {
      success: true,
      statusCode: STATUS_CODES.OK,
      message: "Flashcard deleted successfully",
    };
  };

  public toggleStarFlashcard = async (
    cardId: string,
    userId: string
  ): Promise<Response<FlashcardEntity>> => {
    const flashcardSet = await Flashcard.findOne({
      userId: new mongoose.Types.ObjectId(userId),
      "cards._id": new mongoose.Types.ObjectId(cardId),
    });

    if (!flashcardSet) {
      return {
        success: false,
        statusCode: STATUS_CODES.NOT_FOUND,
        message: "Flashcard not found",
      };
    }

    const card = flashcardSet.cards.find(
      (c) => c._id.toString() === cardId.toString()
    );

    if (!card) {
      return {
        success: false,
        statusCode: STATUS_CODES.NOT_FOUND,
        message: "Card not found",
      };
    }

    card.isStarred = !card.isStarred;
    const updatedFlashCardSet = await flashcardSet.save();

    return {
      success: true,
      statusCode: STATUS_CODES.OK,
      message: `Flashcard ${card.isStarred ? "starred" : "unstarred"}`,
      data: updatedFlashCardSet.toObject() as FlashcardEntity,
    };
  };

  /** Saves a review. Without a rating, the card's next review stays as it was. */
  public reviewFlashcard = async (
    cardId: string,
    userId: string,
    today: string,
    rating?: Rating
  ): Promise<Response<FlashcardEntity>> => {
    const query = {
      userId: new mongoose.Types.ObjectId(userId),
      "cards._id": new mongoose.Types.ObjectId(cardId),
    };

    let schedule = {};
    if (rating) {
      const flashcardSet = await Flashcard.findOne(query, {
        "cards.$": 1,
      }).lean();
      const card = flashcardSet?.cards[0];
      const next = scheduleReview(
        { interval: card?.interval ?? 0, ease: card?.ease ?? 2.5 },
        rating,
        today
      );
      schedule = {
        "cards.$.interval": next.interval,
        "cards.$.ease": next.ease,
        "cards.$.dueDay": next.dueDay,
      };
    }

    const result = await Flashcard.findOneAndUpdate(
      query,
      {
        $set: { "cards.$.lastReviewed": new Date(), ...schedule },
        $inc: { "cards.$.reviewCount": 1 },
      },
      { new: true }
    ).lean();

    if (!result)
      return {
        success: false,
        statusCode: STATUS_CODES.NOT_FOUND,
        message: "Flashcard not found",
      };

    return {
      success: true,
      statusCode: STATUS_CODES.OK,
      message: "Flashcard reviewed successfully",
      data: result,
    };
  };

  public getAllFlashcardSets = async (
    userId: string
  ): Promise<{ data: FlashcardEntity[]; count: number }> => {
    const flashcardSets = await Flashcard.find({
      userId: new mongoose.Types.ObjectId(userId),
    })
      .populate("documentId", "title")
      .sort({ createdAt: -1 })
      .lean();

    return {
      data: flashcardSets,
      count: flashcardSets.length,
    };
  };

  public getFlashcards = async (
    userId: string,
    documentId: string
  ): Promise<{ data: FlashcardEntity[]; count: number }> => {
    const flashcards = await Flashcard.find({
      userId: new mongoose.Types.ObjectId(userId),
      documentId,
    })
      .populate("documentId", "title fileName")
      .sort({ createdAt: -1 })
      .lean();

    return {
      data: flashcards,
      count: flashcards.length,
    };
  };

  public getFlashcardCount = async (
    query: Partial<FlashcardEntity>
  ): Promise<number> => {
    const flashcardCount = await Flashcard.countDocuments(query);
    return flashcardCount;
  };

  /** Counts a user's cards in the database, which avoids loading them all */
  public getCardCounts = async (
    userId: string,
    today: Day
  ): Promise<CardCounts> => {
    const countCards = (cond: unknown) => ({
      $sum: { $size: { $filter: { input: "$cards", as: "card", cond } } },
    });
    const [counts] = await Flashcard.aggregate<CardCounts>([
      { $match: { userId: new mongoose.Types.ObjectId(userId) } },
      {
        $group: {
          _id: null,
          sets: { $sum: 1 },
          total: { $sum: { $size: "$cards" } },
          reviewed: countCards({ $gt: ["$$card.reviewCount", 0] }),
          starred: countCards({ $eq: ["$$card.isStarred", true] }),
          // Same rule as isDue: a card that was never rated is due too
          due: countCards({
            $lte: [{ $ifNull: ["$$card.dueDay", ""] }, today],
          }),
        },
      },
      { $project: { _id: 0 } },
    ]);
    return counts ?? { sets: 0, total: 0, reviewed: 0, starred: 0, due: 0 };
  };

  public createFlashcardSet = async (
    payload: CreateFlashcardDTO
  ): Promise<FlashcardEntity> => {
    const flashcardSet = await Flashcard.create(payload);
    return flashcardSet.toObject() as FlashcardEntity;
  };

  /** Adds a new card to a set. Null when the user has no such set */
  public addCard = async (
    setId: string,
    userId: string,
    card: CardInput
  ): Promise<FlashcardEntity | null> =>
    Flashcard.findOneAndUpdate(
      { _id: setId, userId },
      { $push: { cards: card } },
      { new: true }
    ).lean();

  /** Changes what a card says. Its reviews, star and topic stay as they were */
  public updateCard = async (
    setId: string,
    cardId: string,
    userId: string,
    { question, answer, difficulty }: CardInput
  ): Promise<FlashcardEntity | null> =>
    Flashcard.findOneAndUpdate(
      { _id: setId, userId, "cards._id": cardId },
      {
        $set: {
          "cards.$.question": question,
          "cards.$.answer": answer,
          ...(difficulty && { "cards.$.difficulty": difficulty }),
        },
      },
      { new: true }
    ).lean();

  /** Deletes one card. The set stays, even without cards */
  public deleteCard = async (
    setId: string,
    cardId: string,
    userId: string
  ): Promise<FlashcardEntity | null> =>
    Flashcard.findOneAndUpdate(
      { _id: setId, userId, "cards._id": cardId },
      { $pull: { cards: { _id: cardId } } },
      { new: true }
    ).lean();

  /** How many flashcard sets each of a user's documents has, by document id */
  public countByDocument = async (
    userId: string
  ): Promise<Map<string, number>> => {
    const counts = await Flashcard.aggregate<{ _id: string; count: number }>([
      { $match: { userId: new mongoose.Types.ObjectId(userId) } },
      { $group: { _id: "$documentId", count: { $sum: 1 } } },
    ]);
    return new Map(counts.map(({ _id, count }) => [_id, count]));
  };

  public deleteByDocumentId = async (
    userId: string,
    documentId: string
  ): Promise<void> => {
    await Flashcard.deleteMany({
      userId: new mongoose.Types.ObjectId(userId),
      documentId,
    });
  };
}

export default new FlashcardRepository();
