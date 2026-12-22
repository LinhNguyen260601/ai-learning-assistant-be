import { createHash, randomBytes, randomUUID } from "crypto";
import type { Types } from "mongoose";
import { ENVIRONMENTS } from "../constants";
import { RefreshToken } from "../models";
import { generateToken } from "../utils/token";

export interface AuthTokens {
  token: string;
  refreshToken: string;
}

export type RefreshResult =
  | { ok: true; userId: string; tokens: AuthTokens }
  | { ok: false; reason: "invalid" | "expired" | "reused" | "rotated" };

/**
 * How long a just-rotated refresh token is still tolerated. Two browser tabs
 * can refresh at the same moment with the same token; the slower one must not
 * be treated as token theft.
 */
const ROTATION_GRACE_MS = 30 * 1000;

const hashToken = (token: string) =>
  createHash("sha256").update(token).digest("hex");

class SessionService {
  /** Issues an access token plus a new refresh token. */
  public issueTokens = async (
    userId: string | Types.ObjectId,
    family: string = randomUUID()
  ): Promise<AuthTokens> => {
    const refreshToken = randomBytes(48).toString("base64url");

    await RefreshToken.create({
      user: userId,
      tokenHash: hashToken(refreshToken),
      family,
      expiresAt: new Date(
        Date.now() + ENVIRONMENTS.REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000
      ),
    });

    return { token: generateToken(userId), refreshToken };
  };

  /** Swaps a valid refresh token for a new token pair (rotation). */
  public refresh = async (refreshToken: string): Promise<RefreshResult> => {
    const session = await RefreshToken.findOne({
      tokenHash: hashToken(refreshToken),
    });

    if (!session) return { ok: false, reason: "invalid" };

    if (session.revokedAt) {
      const sinceRevoked = Date.now() - session.revokedAt.getTime();
      if (sinceRevoked <= ROTATION_GRACE_MS)
        return { ok: false, reason: "rotated" };

      // An old token came back: assume it was stolen and end the session.
      await this.revokeFamily(session.family);
      return { ok: false, reason: "reused" };
    }

    if (session.expiresAt.getTime() <= Date.now())
      return { ok: false, reason: "expired" };

    // Atomic claim, so two parallel requests cannot both rotate this token.
    const claimed = await RefreshToken.findOneAndUpdate(
      { _id: session._id, revokedAt: null },
      { revokedAt: new Date() }
    );
    if (!claimed) return { ok: false, reason: "rotated" };

    const tokens = await this.issueTokens(session.user, session.family);
    return { ok: true, userId: session.user.toString(), tokens };
  };

  /** Ends one session (logout). Unknown tokens are ignored. */
  public revoke = async (refreshToken: string) => {
    const session = await RefreshToken.findOne({
      tokenHash: hashToken(refreshToken),
    });
    if (session) await this.revokeFamily(session.family);
  };

  /** Ends every session of a user, e.g. after a password change. */
  public revokeAllForUser = async (userId: string | Types.ObjectId) => {
    await RefreshToken.updateMany(
      { user: userId, revokedAt: null },
      { revokedAt: new Date() }
    );
  };

  private revokeFamily = async (family: string) => {
    await RefreshToken.updateMany(
      { family, revokedAt: null },
      { revokedAt: new Date() }
    );
  };
}

export default new SessionService();
