import type { Request, Response } from "express";
import { tryCatch } from "../utils";
import { flashcardService } from "../services";

class FlashcardController {
  public getFlashcards = tryCatch(async (req: Request, res: Response) => {
    const response = await flashcardService.getFlashcards(
      req.user?._id as string,
      req.params.documentId
    );
    res.status(response.statusCode).json(response);
  });

  public getAllFlashcardSets = tryCatch(async (req: Request, res: Response) => {
    const response = await flashcardService.getAllFlashcardSets(
      req.user?._id as string
    );
    res.status(response.statusCode).json(response);
  });

  public reviewFlashcard = tryCatch(async (req: Request, res: Response) => {
    const response = await flashcardService.reviewFlashcard(
      req.user?._id as string,
      req.params.cardId,
      req.body?.rating,
      req.get("X-Time-Zone")
    );
    res.status(response.statusCode).json(response);
  });

  public getDueCards = tryCatch(async (req: Request, res: Response) => {
    const response = await flashcardService.getDueCards(
      req.user?._id as string,
      req.get("X-Time-Zone")
    );
    res.status(response.statusCode).json(response);
  });

  public toggleStarFlashcard = tryCatch(async (req: Request, res: Response) => {
    const response = await flashcardService.toggleStarFlashcard(
      req.user?._id as string,
      req.params.cardId
    );
    res.status(response.statusCode).json(response);
  });

  public deleteFlashcard = tryCatch(async (req: Request, res: Response) => {
    const response = await flashcardService.deleteFlashcard(
      req.params.id,
      req.user?._id as string
    );
    res.status(response.statusCode).json(response);
  });

  public createSet = tryCatch(async (req: Request, res: Response) => {
    const response = await flashcardService.createSet(
      req.user?._id as string,
      req.body
    );
    res.status(response.statusCode).json(response);
  });

  public addCard = tryCatch(async (req: Request, res: Response) => {
    const response = await flashcardService.addCard(
      req.user?._id as string,
      req.params.id,
      req.body
    );
    res.status(response.statusCode).json(response);
  });

  public updateCard = tryCatch(async (req: Request, res: Response) => {
    const response = await flashcardService.updateCard(
      req.user?._id as string,
      req.params.id,
      req.params.cardId,
      req.body
    );
    res.status(response.statusCode).json(response);
  });

  public deleteCard = tryCatch(async (req: Request, res: Response) => {
    const response = await flashcardService.deleteCard(
      req.user?._id as string,
      req.params.id,
      req.params.cardId
    );
    res.status(response.statusCode).json(response);
  });
}

export default new FlashcardController();
