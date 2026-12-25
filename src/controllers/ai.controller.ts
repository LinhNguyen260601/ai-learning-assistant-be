import type { Request, Response, NextFunction } from "express";
import { aiService } from "../services";
import type { ChatEvent } from "../types";

class AiController {
  public generateFlashcards = async (
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    try {
      const response = await aiService.generateFlashcards(
        req.body,
        req.user?._id as string
      );
      res.status(response.statusCode).json(response);
    } catch (error) {
      next(error);
    }
  };

  public generateQuiz = async (
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    try {
      const response = await aiService.generateQuiz(
        req.body,
        req.user?._id as string
      );
      res.status(response.statusCode).json(response);
    } catch (error) {
      next(error);
    }
  };

  public generateSummary = async (
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    try {
      const response = await aiService.generateSummary(
        req.body,
        req.user?._id as string
      );
      res.status(response.statusCode).json(response);
    } catch (error) {
      next(error);
    }
  };

  public chat = async (
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    try {
      const response = await aiService.chat(req.body, req.user?._id as string);
      res.status(response.statusCode).json(response);
    } catch (error) {
      next(error);
    }
  };

  /** Sends the answer as JSON lines while it is being written */
  public chatStream = async (
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    // Leaving early must not stop the answer from being finished and saved
    const send = (event: ChatEvent) => {
      if (!res.destroyed) res.write(`${JSON.stringify(event)}\n`);
    };

    try {
      const response = await aiService.chatStream(
        req.body,
        req.user?._id as string
      );
      if (!response.success) {
        res.status(response.statusCode).json(response);
        return;
      }

      res.set({
        "Content-Type": "application/x-ndjson; charset=utf-8",
        // Keeps proxies from collecting the pieces before passing them on
        "Cache-Control": "no-cache, no-transform",
        "X-Accel-Buffering": "no",
      });
      res.flushHeaders();
      for await (const event of response.events) send(event);
      res.end();
    } catch (error) {
      // Once the answer has started, its status can no longer change
      if (!res.headersSent) return next(error);
      console.error("Streamed answer failed", error);
      const message = error instanceof Error ? error.message : "Unknown error";
      send({ type: "error", message });
      res.end();
    }
  };

  public explainConcept = async (
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    try {
      const response = await aiService.explainConcept(
        req.body,
        req.user?._id as string
      );
      res.status(response.statusCode).json(response);
    } catch (error) {
      next(error);
    }
  };

  public getChatHistory = async (
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    try {
      const { documentId } = req.params;
      const response = await aiService.getChatHistory(
        documentId,
        req.user?._id as string
      );
      res.status(response.statusCode).json(response);
    } catch (error) {
      next(error);
    }
  };
}

export default new AiController();
