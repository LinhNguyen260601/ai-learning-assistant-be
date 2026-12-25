import { Router } from "express";
import { protectedRoute } from "../middleware";
import { flashcardController } from "../controllers";

const flashcardRouter = Router();

flashcardRouter.use(protectedRoute);

flashcardRouter.get("/", flashcardController.getAllFlashcardSets);
flashcardRouter.post("/", flashcardController.createSet);
// Before "/:documentId", which would match it too
flashcardRouter.get("/due", flashcardController.getDueCards);
flashcardRouter.get("/:documentId", flashcardController.getFlashcards);
flashcardRouter.post("/:cardId/review", flashcardController.reviewFlashcard);
flashcardRouter.put("/:cardId/star", flashcardController.toggleStarFlashcard);
flashcardRouter.delete("/:id", flashcardController.deleteFlashcard);
flashcardRouter.post("/:id/cards", flashcardController.addCard);
flashcardRouter.put("/:id/cards/:cardId", flashcardController.updateCard);
flashcardRouter.delete("/:id/cards/:cardId", flashcardController.deleteCard);

export default flashcardRouter;
