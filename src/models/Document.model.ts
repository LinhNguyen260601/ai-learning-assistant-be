import { model, Schema } from "mongoose";
import { DocumentStatus, FailureReason } from "../types";

const documentSchema = new Schema(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: [true, "User ID is required"],
    },
    title: {
      type: String,
      required: [true, "Title is required"],
      trim: true,
    },
    fileName: {
      type: String,
      required: [true, "File name is required"],
    },
    filePath: {
      type: String,
      required: [true, "File path is required"],
    },
    fileSize: {
      type: Number,
      required: [true, "File size is required"],
    },
    // Both ids are needed to delete the files from Cloudinary
    cloudinaryPublicId: String,
    thumbnailPublicId: String,
    // A picture of the first page. Missing when it could not be made.
    thumbnailUrl: String,
    extractedText: {
      type: String,
      default: "",
    },
    chunks: [
      {
        content: {
          type: String,
          required: [true, "Content is required"],
        },
        pageNumber: {
          type: Number,
          default: 0,
        },
        chunkIndex: {
          type: Number,
          required: [true, "Chunk index is required"],
        },
        // Large and only needed for search, so queries leave it out by default
        embedding: {
          type: [Number],
          default: undefined,
          select: false,
        },
      },
    ],
    uploadDate: {
      type: Date,
      default: Date.now,
    },
    lastAccessed: {
      type: Date,
      default: Date.now,
    },
    status: {
      type: String,
      enum: [
        DocumentStatus.PROCESSING,
        DocumentStatus.READY,
        DocumentStatus.FAILED,
      ],
      default: DocumentStatus.PROCESSING,
    },
    // Also names the run: only the latest one may save its result
    processingStartedAt: Date,
    // Only for failed documents. Older ones do not have it.
    failureReason: {
      type: String,
      enum: [FailureReason.UNREADABLE, FailureReason.NO_TEXT],
    },
  },
  {
    timestamps: true,
  }
);

documentSchema.index({ userId: 1, uploadDate: -1 });

const Document = model("Document", documentSchema);
export default Document;
