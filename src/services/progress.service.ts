import mongoose from "mongoose";
import {
  documentRepository,
  flashcardRepository,
  quizRepository,
  studyDayRepository,
} from "../repositories";
import { Document, Flashcard, Quiz } from "../models";
import { STATUS_CODES } from "../constants";
import type { DocumentEntity, QuizEntity, Response } from "../types";
import { countStreak, getQuizScore, getToday, isDue } from "../utils";

class ProgressService {
  public getDashboard = async (
    userId: string,
    timeZone?: string
  ): Promise<
    Response<{
      overview: {
        totalDocuments: number;
        totalFlashcardSets: number;
        totalFlashcards: number;
        reviewedFlashcards: number;
        starredFlashcards: number;
        dueFlashcards: number;
        totalQuizzes: number;
        completedQuizzes: number;
        averageScore: number;
        studyStreak: number;
      };
      recentActivity: {
        documents: DocumentEntity[];
        quizzes: QuizEntity[];
      };
    }>
  > => {
    try {
      // Get counts
      const totalDocuments = await documentRepository.getTotalDocuments(userId);
      const totalFlashcardSets =
        await flashcardRepository.getTotalFlashcardSets(userId);
      const totalQuizzes = await quizRepository.getQuizCount({
        userId: new mongoose.Types.ObjectId(userId),
      });
      const completedQuizzes = await quizRepository.getQuizCount({
        userId: new mongoose.Types.ObjectId(userId),
        completedAt: { $ne: null } as any,
      });

      // Get flashcard statstics
      const flashcardSets = await Flashcard.find({ userId });
      let totalFlashcards = 0;
      let reviewedFlashcards = 0;
      let starredFlashcards = 0;
      let dueFlashcards = 0;
      const today = getToday(timeZone);

      flashcardSets.forEach((flashcardSet) => {
        totalFlashcards += flashcardSet.cards.length;
        reviewedFlashcards += flashcardSet.cards.filter(
          (card) => card.reviewCount > 0
        ).length;
        starredFlashcards += flashcardSet.cards.filter(
          (card) => card.isStarred
        ).length;
        dueFlashcards += flashcardSet.cards.filter((card) =>
          isDue(card, today)
        ).length;
      });

      // Get quiz statstics
      const quizzes = await Quiz.find({ userId });
      const scores = new Map(quizzes.map((quiz) => [quiz.id, getQuizScore(quiz)]));
      // A quiz nobody has taken yet has no score to count
      const takenScores = quizzes
        .filter((quiz) => quiz.completedAt)
        .map((quiz) => scores.get(quiz.id) ?? 0);
      const averageScore =
        takenScores.length > 0
          ? Math.round(
              takenScores.reduce((acc, score) => acc + score, 0) /
                takenScores.length
            )
          : 0;

      //  Recent activity
      const recentDocuments = await Document.find({ userId })
        .sort({ lastAccessed: -1 })
        .limit(5)
        .select("title fileName lastAccessed status");

      const recentQuizzes = await Quiz.find({ userId })
        .sort({ createdAt: -1 })
        .limit(5)
        .populate("documentId", "title")
        .select("title score totalQuestions completedAt");
      recentQuizzes.forEach((quiz) => {
        quiz.score = scores.get(quiz.id) ?? quiz.score;
      });

      const studyStreak = countStreak(
        await studyDayRepository.getDays(userId),
        today
      );

      return {
        success: true,
        statusCode: STATUS_CODES.OK,
        message: "Dashboard fetched successfully",
        data: {
          overview: {
            totalDocuments,
            totalFlashcardSets,
            totalFlashcards,
            reviewedFlashcards,
            starredFlashcards,
            dueFlashcards,
            totalQuizzes,
            completedQuizzes,
            averageScore,
            studyStreak,
          },
          recentActivity: {
            documents: recentDocuments,
            quizzes: recentQuizzes,
          },
        },
      };
    } catch (error) {
      throw error;
    }
  };
}

export default new ProgressService();
