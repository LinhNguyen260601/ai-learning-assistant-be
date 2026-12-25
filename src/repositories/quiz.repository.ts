import mongoose from "mongoose";
import { Quiz } from "../models";
import type { CreateQuizDTO, QuizEntity } from "../types";
import { getQuizScore } from "../utils/quizAnswers";

export type QuizScore = Pick<
  QuizEntity,
  "_id" | "title" | "documentId" | "score" | "totalQuestions" | "completedAt"
>;

class QuizRepository {
  public createQuiz = async (payload: CreateQuizDTO): Promise<QuizEntity> => {
    const quiz = (await Quiz.create(payload as any)) as any;
    return quiz.toObject() as QuizEntity;
  };

  public getQuizCount = async (query: Partial<QuizEntity>): Promise<number> => {
    const quizCount = await Quiz.countDocuments(query);
    return quizCount;
  };

  /** How many quizzes each of a user's documents has, by document id */
  public countByDocument = async (
    userId: string
  ): Promise<Map<string, number>> => {
    const counts = await Quiz.aggregate<{ _id: string; count: number }>([
      { $match: { userId: new mongoose.Types.ObjectId(userId) } },
      { $group: { _id: "$documentId", count: { $sum: 1 } } },
    ]);
    return new Map(counts.map(({ _id, count }) => [_id, count]));
  };

  public getQuiz = async (query: Partial<QuizEntity>) => {
    const quiz = await Quiz.findOne(query);
    return quiz;
  };

  /** Names of the topics that quizzes on a document have used */
  public getTopics = async (
    userId: string,
    documentId: string
  ): Promise<string[]> => {
    const topics: string[] = await Quiz.distinct("questions.topic", {
      userId: new mongoose.Types.ObjectId(userId),
      documentId,
    });
    return topics.filter(Boolean).slice(0, 40);
  };

  public getQuizzes = async (
    userId: string,
    documentId: string
  ): Promise<QuizEntity[]> => {
    const quizzes = await Quiz.find({
      userId: new mongoose.Types.ObjectId(userId),
      documentId,
    })
      .populate("documentId", "title fileName")
      .sort({ createdAt: -1 })
      .lean();
    return (quizzes as QuizEntity[]).map((quiz) => ({
      ...quiz,
      score: getQuizScore(quiz),
    }));
  };

  /** A user's quizzes, newest first, with only what a score needs */
  public getScores = async (userId: string): Promise<QuizScore[]> => {
    const quizzes = await Quiz.find({
      userId: new mongoose.Types.ObjectId(userId),
    })
      .select(
        "title documentId score totalQuestions completedAt questions.options questions.correctAnswer userAnswers.questionIndex userAnswers.selectedAnswer"
      )
      .sort({ createdAt: -1 })
      .lean();
    return quizzes.map(({ questions, userAnswers, ...quiz }) => ({
      ...quiz,
      score: getQuizScore({ ...quiz, questions, userAnswers }),
      completedAt: quiz.completedAt ?? null,
    }));
  };

  public deleteByDocumentId = async (
    userId: string,
    documentId: string
  ): Promise<void> => {
    await Quiz.deleteMany({
      userId: new mongoose.Types.ObjectId(userId),
      documentId,
    });
  };
}

export default new QuizRepository();
