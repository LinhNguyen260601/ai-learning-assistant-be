import type { UploadApiOptions, UploadApiResponse } from "cloudinary";
import { cloudinary } from "../config";

const FOLDER = "ai-learning-assistant";

/**
 * Cloudinary draws the first page and stores only the picture. Drawing it here
 * takes up to 650 MB for a large scan, more than Render's free 512 MB.
 */
const THUMBNAIL_OPTIONS: UploadApiOptions = {
  resource_type: "image",
  folder: FOLDER,
  format: "jpg",
  transformation: [
    {
      page: 1,
      width: 400,
      crop: "scale",
      background: "white",
      quality: "auto",
    },
  ],
  timeout: 15_000,
};

interface Thumbnail {
  thumbnailUrl: string;
  thumbnailPublicId: string;
}

interface StoredFiles extends Partial<Thumbnail> {
  filePath: string;
  fileSize: number;
  cloudinaryPublicId: string;
}

const upload = (file: Buffer, options: UploadApiOptions) =>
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

const toThumbnail = (result: UploadApiResponse): Thumbnail => ({
  thumbnailUrl: result.secure_url,
  thumbnailPublicId: result.public_id,
});

/** Reads the public id of a stored PDF from its address */
export const getRawPublicId = (filePath: string): string | undefined => {
  const id = /\/raw\/upload\/(?:v\d+\/)?(.+)$/.exec(filePath)?.[1];
  return id && decodeURIComponent(id);
};

/** Keeps a document's PDF and the picture of its first page in Cloudinary */
class DocumentStorageService {
  /** Saves both files. Without a picture the document still works. */
  public store = async (file: Buffer): Promise<StoredFiles> => {
    const thumbnailUpload = this.createThumbnail(file);
    try {
      const pdf = await upload(file, {
        resource_type: "raw",
        folder: FOLDER,
        format: "pdf",
        use_filename: true,
        unique_filename: true,
      });
      return {
        filePath: pdf.secure_url,
        fileSize: pdf.bytes,
        cloudinaryPublicId: pdf.public_id,
        ...(await thumbnailUpload),
      };
    } catch (error) {
      await this.remove((await thumbnailUpload) ?? {});
      throw error;
    }
  };

  /** Draws the first page of a PDF that is already stored */
  public createThumbnailFromUrl = async (url: string): Promise<Thumbnail> =>
    toThumbnail(await cloudinary.uploader.upload(url, THUMBNAIL_OPTIONS));

  /** Never throws: a file that stays behind must not block deleting a document */
  public remove = async (files: {
    cloudinaryPublicId?: string | null;
    thumbnailPublicId?: string | null;
  }): Promise<void> => {
    await Promise.all([
      this.destroy(files.cloudinaryPublicId, "raw"),
      this.destroy(files.thumbnailPublicId, "image"),
    ]);
  };

  private createThumbnail = async (file: Buffer): Promise<Thumbnail | null> => {
    try {
      return toThumbnail(await upload(file, THUMBNAIL_OPTIONS));
    } catch (error) {
      console.error("Thumbnail failed, the card shows an icon", error);
      return null;
    }
  };

  private destroy = async (
    publicId: string | null | undefined,
    resourceType: "raw" | "image"
  ): Promise<void> => {
    if (!publicId) return;
    try {
      await cloudinary.uploader.destroy(publicId, {
        resource_type: resourceType,
        invalidate: true,
      });
    } catch (error) {
      console.error(`Could not delete the ${resourceType} file`, error);
    }
  };
}

export default new DocumentStorageService();
