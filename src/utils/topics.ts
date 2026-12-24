import { isAnswerCorrect, type GradableQuiz } from "./quizAnswers";

export interface TopicResult {
  topic: string;
  correct: number;
  total: number;
  /** Share of correct answers, from 0 to 100 */
  accuracy: number;
}

type TopicQuiz = Pick<GradableQuiz, "userAnswers" | "completedAt"> & {
  questions: (GradableQuiz["questions"][number] & { topic?: string | null })[];
};

/** Adds up quiz answers for each topic, weakest first. A skipped question counts as wrong. */
export const getTopicResults = (quizzes: TopicQuiz[]): TopicResult[] => {
  const results = new Map<string, TopicResult>();

  for (const quiz of quizzes) {
    if (!quiz.completedAt) continue;

    quiz.questions.forEach((question, index) => {
      const topic = question.topic?.trim();
      if (!topic) return;

      const key = topic.toLowerCase();
      const result = results.get(key) ?? {
        topic,
        correct: 0,
        total: 0,
        accuracy: 0,
      };
      const answer = quiz.userAnswers.find(
        ({ questionIndex }) => questionIndex === index
      );
      result.total++;
      if (answer && isAnswerCorrect(question, answer.selectedAnswer))
        result.correct++;
      result.accuracy = Math.round((result.correct / result.total) * 100);
      results.set(key, result);
    });
  }

  return [...results.values()].sort(
    (a, b) => a.accuracy - b.accuracy || b.total - a.total
  );
};
