import {
  documentRepository,
  flashcardRepository,
  quizRepository,
  studyDayRepository,
} from "../repositories";
import { Document } from "../models";
import type { QuizScore } from "../repositories/quiz.repository";
import { STATUS_CODES } from "../constants";
import type { DocumentEntity, Response } from "../types";
import { countStreak, getToday } from "../utils";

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
        quizzes: QuizScore[];
      };
    }>
  > => {
    try {
      const today = getToday(timeZone);
      const [totalDocuments, cards, quizzes, recentDocuments, studyDays] =
        await Promise.all([
          documentRepository.getTotalDocuments(userId),
          flashcardRepository.getCardCounts(userId, today),
          quizRepository.getScores(userId),
          Document.find({ userId })
            .sort({ lastAccessed: -1 })
            .limit(5)
            .select("title fileName lastAccessed status"),
          studyDayRepository.getDays(userId),
        ]);

      // A quiz nobody has taken yet has no score to count
      const takenQuizzes = quizzes.filter((quiz) => quiz.completedAt);
      const averageScore =
        takenQuizzes.length > 0
          ? Math.round(
              takenQuizzes.reduce((sum, { score }) => sum + score, 0) /
                takenQuizzes.length
            )
          : 0;

      return {
        success: true,
        statusCode: STATUS_CODES.OK,
        message: "Dashboard fetched successfully",
        data: {
          overview: {
            totalDocuments,
            totalFlashcardSets: cards.sets,
            totalFlashcards: cards.total,
            reviewedFlashcards: cards.reviewed,
            starredFlashcards: cards.starred,
            dueFlashcards: cards.due,
            totalQuizzes: quizzes.length,
            completedQuizzes: takenQuizzes.length,
            averageScore,
            studyStreak: countStreak(studyDays, today),
          },
          recentActivity: {
            documents: recentDocuments,
            quizzes: quizzes.slice(0, 5),
          },
        },
      };
    } catch (error) {
      throw error;
    }
  };
}

export default new ProgressService();
