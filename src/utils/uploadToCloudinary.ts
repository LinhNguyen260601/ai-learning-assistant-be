import type { UploadApiOptions, UploadApiResponse } from "cloudinary";
import { cloudinary } from "../config";

/** Uploads a file held in memory. Rejects with Cloudinary's own error. */
export const uploadToCloudinary = (file: Buffer, options: UploadApiOptions) =>
  new Promise<UploadApiResponse>((resolve, reject) => {
    cloudinary.uploader
      .upload_stream(
        // A failed upload also rejects a promise inside the SDK that nobody can
        // catch, and an unhandled rejection stops the server
        { ...options, disable_promises: true },
        (error, result) => {
          if (error || !result)
            reject(error || new Error("Cloudinary upload failed"));
          else resolve(result);
        }
      )
      .end(file);
  });
