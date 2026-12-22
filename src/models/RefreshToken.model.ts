import { model, Schema } from "mongoose";

/**
 * A refresh token session. Only a SHA-256 hash of the token is stored, so a
 * database leak does not expose usable tokens.
 *
 * Tokens are rotated on every refresh: the used token is revoked and a new one
 * is issued in the same `family`. If a revoked token is presented again (well
 * after its rotation), the whole family is revoked, logging out every device
 * that descends from the stolen token.
 */
const refreshTokenSchema = new Schema(
  {
    user: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    tokenHash: { type: String, required: true, unique: true },
    family: { type: String, required: true, index: true },
    expiresAt: { type: Date, required: true },
    revokedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

// MongoDB deletes expired sessions automatically.
refreshTokenSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

const RefreshToken = model("RefreshToken", refreshTokenSchema);

export default RefreshToken;
