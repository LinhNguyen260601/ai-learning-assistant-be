const normalize = (text: string) => text.trim().toLowerCase();

/**
 * Finds the option that Gemini named as the correct answer.
 * Gemini often repeats the label from the prompt, such as "O2: 86 percent" or
 * only "O2", so a plain comparison with the options would never match.
 * @returns The matching option, or undefined if there is none
 */
export const findCorrectOption = (
  answer: string,
  options: string[]
): string | undefined => {
  const findOption = (text: string) =>
    options.find((option) => normalize(option) === normalize(text));

  const exactMatch = findOption(answer);
  if (exactMatch !== undefined) return exactMatch;

  const label = answer.trim().match(/^\[?O(\d+)\]?\s*(?:[:.)-]\s*(.*))?$/i);
  if (!label) return undefined;

  const [, number, text] = label;
  return (text && findOption(text)) || options[Number(number) - 1];
};

export interface GradableQuiz {
  questions: { options: string[]; correctAnswer: string }[];
  userAnswers: { questionIndex: number; selectedAnswer: string }[];
  totalQuestions: number;
  score: number;
  completedAt?: Date | null;
}

export const isAnswerCorrect = (
  question: GradableQuiz["questions"][number] | undefined,
  selectedAnswer: string
): boolean =>
  question !== undefined &&
  selectedAnswer ===
    (findCorrectOption(question.correctAnswer, question.options) ??
      question.correctAnswer);

/**
 * Works out the score from the answers instead of trusting the saved one:
 * quizzes completed before labels were handled were saved with a score too low.
 */
export const getQuizScore = (quiz: GradableQuiz): number => {
  if (!quiz.completedAt || !quiz.totalQuestions) return quiz.score;

  const correctCount = quiz.userAnswers.filter((answer) =>
    isAnswerCorrect(quiz.questions[answer.questionIndex], answer.selectedAnswer)
  ).length;
  return Math.round((correctCount / quiz.totalQuestions) * 100);
};
