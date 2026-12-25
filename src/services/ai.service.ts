import mongoose from "mongoose";
import { STATUS_CODES } from "../constants";
import {
  documentRepository,
  flashcardRepository,
  quizRepository,
} from "../repositories";
import {
  DocumentStatus,
  type ChatAnswer,
  type ChatEvent,
  type ChatHistoryEntity,
  type FlashcardEntity,
  type QuizEntity,
  type Response,
} from "../types";
import {
  chatWithContext,
  streamChatWithContext,
  explainConcept,
  generateFlashcard,
  generateQuiz,
  generateSummary,
  pagesToPrompt,
  cleanCitations,
  cleanCitationStream,
  getPageNumbers,
  splitPages,
} from "../utils";
import { ChatHistory } from "../models";
import documentIndexService from "./documentIndex.service";

const MAX_GENERATED = 50;
const MAX_FOCUS_TOPICS = 5;
const CHAT_HISTORY_LENGTH = 8;
const CHAT_CHUNKS = 8;
const EXPLAIN_CHUNKS = 6;

const clampCount = (count: unknown, fallback: number): number => {
  const value = Math.floor(Number(count));
  return value >= 1 ? Math.min(value, MAX_GENERATED) : fallback;
};

const NO_TEXT = {
  success: false,
  statusCode: STATUS_CODES.BAD_REQUEST,
  message: "This PDF has no readable text. It may be a scan.",
};

const toFocusTopics = (topics: unknown): string[] =>
  Array.isArray(topics)
    ? topics
        .filter((topic): topic is string => typeof topic === "string")
        .map((topic) => topic.trim().slice(0, 100))
        .filter(Boolean)
        .slice(0, MAX_FOCUS_TOPICS)
    : [];

class AiService {
  public generateFlashcards = async (
    payload: { documentId: string; count?: number; topics?: string[] },
    userId: string
  ): Promise<Response<FlashcardEntity>> => {
    try {
      const { documentId } = payload;
      if (!documentId)
        return {
          success: false,
          statusCode: STATUS_CODES.BAD_REQUEST,
          message: "Document ID is required",
        };

      const document = await documentRepository.findDocument({
        _id: documentId,
        userId: new mongoose.Types.ObjectId(userId),
        status: DocumentStatus.READY,
      });
      if (!document)
        return {
          success: false,
          statusCode: STATUS_CODES.NOT_FOUND,
          message: "Document not found",
        };

      const text = pagesToPrompt(splitPages(document.extractedText));
      if (!text) return NO_TEXT;

      const flashcards = await generateFlashcard({
        text,
        count: clampCount(payload.count, 10),
        focusTopics: toFocusTopics(payload.topics),
        knownTopics: await quizRepository.getTopics(
          userId,
          document._id.toString()
        ),
      });

      const flashCardSet = await flashcardRepository.createFlashcardSet({
        userId: new mongoose.Types.ObjectId(userId),
        documentId: document._id.toString(),
        cards: flashcards.map((card) => ({
          question: card.question,
          answer: card.answer,
          difficulty: card.difficulty,
          topic: card.topic,
          reviewCount: 0,
          isStarred: false,
        })),
      });

      return {
        success: true,
        statusCode: STATUS_CODES.CREATED,
        message: "Flashcards generated successfully",
        data: flashCardSet,
      };
    } catch (error) {
      throw error;
    }
  };

  public generateQuiz = async (
    payload: {
      documentId: string;
      numQuestions?: number;
      title?: string;
      topics?: string[];
    },
    userId: string
  ): Promise<Response<QuizEntity>> => {
    try {
      const { documentId, title } = payload;
      if (!documentId)
        return {
          success: false,
          statusCode: STATUS_CODES.BAD_REQUEST,
          message: "Document ID is required",
        };

      const document = await documentRepository.findDocument({
        _id: documentId,
        userId: new mongoose.Types.ObjectId(userId),
        status: DocumentStatus.READY,
      });
      if (!document)
        return {
          success: false,
          statusCode: STATUS_CODES.NOT_FOUND,
          message: "Document not found or not ready",
        };

      const text = pagesToPrompt(splitPages(document.extractedText));
      if (!text) return NO_TEXT;

      const questions = await generateQuiz({
        text,
        count: clampCount(payload.numQuestions, 5),
        focusTopics: toFocusTopics(payload.topics),
        knownTopics: await quizRepository.getTopics(
          userId,
          document._id.toString()
        ),
      });

      const quiz = await quizRepository.createQuiz({
        userId: new mongoose.Types.ObjectId(userId),
        documentId: document._id.toString(),
        title: title?.trim() || `${document.title} - Quiz`,
        questions,
        totalQuestions: questions.length,
        userAnswers: [],
        score: 0,
      });

      return {
        success: true,
        statusCode: STATUS_CODES.CREATED,
        message: "Quiz generated successfully",
        data: quiz,
      };
    } catch (error) {
      throw error;
    }
  };

  public generateSummary = async (
    body: { documentId: string },
    userId: string
  ): Promise<
    Response<{ documentId: string; title: string; summary: string }>
  > => {
    try {
      const { documentId } = body;
      if (!documentId)
        return {
          success: false,
          statusCode: STATUS_CODES.BAD_REQUEST,
          message: "Document ID is required",
        };

      const document = await documentRepository.findDocument({
        _id: documentId,
        userId: new mongoose.Types.ObjectId(userId),
        status: DocumentStatus.READY,
      });
      if (!document)
        return {
          success: false,
          statusCode: STATUS_CODES.NOT_FOUND,
          message: "Document not found or not ready",
        };

      const text = pagesToPrompt(splitPages(document.extractedText));
      if (!text) return NO_TEXT;

      const summary = await generateSummary(text);

      return {
        success: true,
        statusCode: STATUS_CODES.CREATED,
        message: "Summary generated successfully",
        data: {
          documentId: document._id.toString(),
          title: document.title,
          summary,
        },
      };
    } catch (error) {
      throw error;
    }
  };

  /** Finds what an answer needs, or says why the question cannot be answered */
  private prepareChat = async (
    body: { documentId: string; question: string },
    userId: string
  ) => {
    const { documentId, question } = body;

    if (!documentId || !question)
      return {
        success: false as const,
        statusCode: STATUS_CODES.BAD_REQUEST,
        message: "Document ID and question are required",
      };

    const document = await documentRepository.findDocument({
      _id: documentId,
      userId: new mongoose.Types.ObjectId(userId),
      status: DocumentStatus.READY,
    });

    if (!document)
      return {
        success: false as const,
        statusCode: STATUS_CODES.NOT_FOUND,
        message: "Document not found or not ready",
      };

    let chatHistory = await ChatHistory.findOne({
      userId: new mongoose.Types.ObjectId(userId),
      documentId: document._id,
    });

    if (!chatHistory) {
      chatHistory = await ChatHistory.create({
        userId: new mongoose.Types.ObjectId(userId),
        documentId: document._id,
        messages: [],
      });
    }

    const history = chatHistory.messages
      .slice(-CHAT_HISTORY_LENGTH)
      .map(({ role, content }) => ({ role, content }));
    const relevantChunks = await documentIndexService.findChunks(
      document,
      question,
      CHAT_CHUNKS,
      history.findLast(({ role }) => role === "user")?.content
    );

    const saveAnswer = async (answer: string): Promise<ChatAnswer> => {
      const chunkIndices = relevantChunks.map((chunk) => chunk.chunkIndex);
      chatHistory.messages.push(
        {
          role: "user",
          content: question,
          relevantChunks: [],
        },
        {
          role: "assistant",
          content: answer,
          timestamp: new Date(),
          relevantChunks: chunkIndices,
        }
      );
      await chatHistory.save();

      return {
        question,
        answer,
        relevantChunks: chunkIndices,
        chatHistoryId: chatHistory._id.toString(),
      };
    };

    return {
      success: true as const,
      question,
      history,
      relevantChunks,
      knownPages: relevantChunks.flatMap((chunk) =>
        getPageNumbers(chunk.content)
      ),
      saveAnswer,
    };
  };

  public chat = async (
    body: { documentId: string; question: string },
    userId: string
  ) => {
    const chat = await this.prepareChat(body, userId);
    if (!chat.success) return chat;

    const answer = cleanCitations(
      await chatWithContext(chat.question, chat.relevantChunks, chat.history),
      chat.knownPages
    );

    return {
      success: true,
      statusCode: STATUS_CODES.OK,
      message: "Response generated successfully",
      data: await chat.saveAnswer(answer),
    };
  };

  /** Like `chat`, but sends the answer while it is being written */
  public chatStream = async (
    body: { documentId: string; question: string },
    userId: string
  ) => {
    const chat = await this.prepareChat(body, userId);
    if (!chat.success) return chat;

    const writeAnswer = async function* (): AsyncGenerator<ChatEvent> {
      const pieces = cleanCitationStream(
        streamChatWithContext(chat.question, chat.relevantChunks, chat.history),
        chat.knownPages
      );
      let answer = "";
      for await (const text of pieces) {
        answer += text;
        yield { type: "text", text };
      }
      yield { type: "done", data: await chat.saveAnswer(answer) };
    };

    return { success: true as const, events: writeAnswer() };
  };

  public explainConcept = async (
    body: { documentId: string; concept: string },
    userId: string
  ) => {
    try {
      const { documentId, concept } = body;
      if (!documentId || !concept)
        return {
          success: false,
          statusCode: STATUS_CODES.BAD_REQUEST,
          message: "Document ID and concept are required",
        };

      const document = await documentRepository.findDocument({
        _id: documentId,
        userId: new mongoose.Types.ObjectId(userId),
        status: DocumentStatus.READY,
      });

      if (!document)
        return {
          success: false,
          statusCode: STATUS_CODES.NOT_FOUND,
          message: "Document not found or not ready",
        };

      const relevantChunks = await documentIndexService.findChunks(
        document,
        concept,
        EXPLAIN_CHUNKS
      );
      const context = relevantChunks.map((chunk) => chunk.content).join("\n\n");

      const explanation = await explainConcept(concept, context);

      const relevantChunksIndices = relevantChunks.map(
        (chunk) => chunk.chunkIndex
      );

      return {
        success: true,
        statusCode: STATUS_CODES.OK,
        message: "Concept explained successfully",
        data: {
          concept,
          explanation,
          relevantChunks: relevantChunksIndices,
        },
      };
    } catch (error) {
      throw error;
    }
  };

  public getChatHistory = async (
    documentId: string,
    userId: string
  ): Promise<Response<ChatHistoryEntity["messages"]>> => {
    try {
      if (!documentId)
        return {
          success: false,
          statusCode: STATUS_CODES.BAD_REQUEST,
          message: "Document ID is required",
        };

      const chatHistory = await ChatHistory.findOne({
        documentId: new mongoose.Types.ObjectId(documentId),
        userId: new mongoose.Types.ObjectId(userId),
      }).select("messages");

      if (!chatHistory)
        return {
          success: false,
          statusCode: STATUS_CODES.NOT_FOUND,
          message: "Chat history not found",
          data: [] as unknown as ChatHistoryEntity["messages"],
        };

      return {
        success: true,
        statusCode: STATUS_CODES.OK,
        message: "Chat history fetched successfully",
        data: chatHistory.messages,
      };
    } catch (error) {
      throw error;
    }
  };
}

export default new AiService();
