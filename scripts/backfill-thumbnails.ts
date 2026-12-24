/**
 * Adds a picture of the first page to documents uploaded before thumbnails.
 *
 *   npm run backfill:thumbnails             lists what would change
 *   npm run backfill:thumbnails -- --apply  makes the pictures and saves them
 *
 * Uses MONGO_URI and the Cloudinary keys from the environment or .env. Running
 * it again only handles the documents that still have no picture.
 */
import mongoose from "mongoose";
import { connectDB } from "../src/config";
import { Document } from "../src/models";
import documentStorageService, {
  getRawPublicId,
} from "../src/services/documentStorage.service";

const isApplying = process.argv.includes("--apply");

const main = async () => {
  await connectDB();
  const documents = await Document.find({ thumbnailUrl: { $exists: false } })
    .select("filePath")
    .lean();
  console.log(`${documents.length} documents have no thumbnail`);

  let failures = 0;
  // One at a time, to stay within Cloudinary's rate limit
  for (const { _id, filePath } of isApplying ? documents : []) {
    try {
      const thumbnail =
        await documentStorageService.createThumbnailFromUrl(filePath);
      const cloudinaryPublicId = getRawPublicId(filePath);
      const { matchedCount } = await Document.updateOne(
        { _id },
        { ...thumbnail, ...(cloudinaryPublicId && { cloudinaryPublicId }) },
        { timestamps: false }
      );
      // The user deleted the document while its picture was being made
      if (matchedCount === 0) await documentStorageService.remove(thumbnail);
      console.log(`${_id} done`);
    } catch (error) {
      failures++;
      console.error(`${_id} failed`, error);
    }
  }

  if (!isApplying) console.log("Nothing changed. Add --apply to run it.");
  await mongoose.disconnect();
  if (failures > 0) process.exitCode = 1;
};

void main();
