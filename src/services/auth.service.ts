import type { UploadApiErrorResponse } from "cloudinary";
import { STATUS_CODES } from "../constants";
import { userRepository } from "../repositories";
import type { Response, UserDocument, UserEntity } from "../types";
import { excludePassword } from "../utils/excludePassword";
import { uploadToCloudinary } from "../utils/uploadToCloudinary";
import sessionService, { type AuthTokens } from "./session.service";

class AuthService {
  public register = async (
    payload: Pick<UserEntity, "username" | "email" | "password">
  ): Promise<
    Response<{ user: Omit<UserEntity, "password"> } & AuthTokens>
  > => {
    try {
      const userExists = await userRepository.findUser({
        email: payload.email,
      });
      if (userExists)
        return {
          success: false,
          message: "User already exists",
          statusCode: STATUS_CODES.BAD_REQUEST,
        };

      const user = await userRepository.createUser(payload);

      const tokens = await sessionService.issueTokens(user._id);

      return {
        success: true,
        statusCode: STATUS_CODES.CREATED,
        message: "User created successfully",
        data: {
          user,
          ...tokens,
        },
      };
    } catch (error) {
      throw error;
    }
  };

  public login = async (
    payload: Pick<UserEntity, "email" | "password">
  ): Promise<
    Response<{ user: Omit<UserEntity, "password"> } & AuthTokens>
  > => {
    try {
      if (!payload.email || !payload.password) {
        return {
          success: false,
          message: "Email and password are required",
          statusCode: STATUS_CODES.BAD_REQUEST,
        };
      }

      const user = await userRepository.findUserWithPassword({
        email: payload.email,
      });

      if (!user) {
        return {
          success: false,
          message: "Invalid credentials",
          statusCode: STATUS_CODES.UNAUTHORIZED,
        };
      }

      const isMatch = await user.matchPassword?.(payload.password);

      if (!isMatch)
        return {
          success: false,
          message: "Invalid credentials",
          statusCode: STATUS_CODES.UNAUTHORIZED,
        };

      const tokens = await sessionService.issueTokens(user._id);

      return {
        success: true,
        statusCode: STATUS_CODES.OK,
        message: "Login successful",
        data: {
          user: excludePassword(user),
          ...tokens,
        },
      };
    } catch (error) {
      throw error;
    }
  };

  public refresh = async (
    refreshToken: unknown
  ): Promise<Response<AuthTokens>> => {
    if (typeof refreshToken !== "string" || !refreshToken)
      return {
        success: false,
        message: "Refresh token is required",
        statusCode: STATUS_CODES.BAD_REQUEST,
      };

    const result = await sessionService.refresh(refreshToken);

    if (!result.ok)
      return {
        success: false,
        message:
          result.reason === "rotated"
            ? "Refresh token already used"
            : "Session expired, please log in again",
        statusCode: STATUS_CODES.UNAUTHORIZED,
      };

    return {
      success: true,
      statusCode: STATUS_CODES.OK,
      message: "Token refreshed",
      data: result.tokens,
    };
  };

  public logout = async (refreshToken: unknown): Promise<Response<null>> => {
    if (typeof refreshToken === "string" && refreshToken)
      await sessionService.revoke(refreshToken);

    return {
      success: true,
      statusCode: STATUS_CODES.OK,
      message: "Logged out",
    };
  };

  public getMe = async (
    userId: string
  ): Promise<Response<{ user: Omit<UserEntity, "password"> }>> => {
    try {
      const user = await userRepository.findUser({ _id: userId });

      if (!user) {
        return {
          success: false,
          message: "User not found",
          statusCode: STATUS_CODES.NOT_FOUND,
        };
      }

      return {
        success: true,
        statusCode: STATUS_CODES.OK,
        message: "User found",
        data: { user: excludePassword(user as UserDocument) },
      };
    } catch (error) {
      throw error;
    }
  };

  public updateMe = async (
    payload: Partial<UserEntity>,
    userId: string,
    file?: Express.Multer.File
  ): Promise<Response<{ user: Omit<UserEntity, "password"> }>> => {
    try {
      const { username, email, profileImage } = payload;
      const user = await userRepository.findUser({ _id: userId });
      if (!user) {
        return {
          success: false,
          message: "User not found",
          statusCode: STATUS_CODES.NOT_FOUND,
        };
      }

      let uploadedProfileImageUrl = profileImage;

      if (file) {
        try {
          const uploadResult = await uploadToCloudinary(file.buffer, {
            folder: "ai-learning-assistant",
            use_filename: true,
            unique_filename: true,
          });
          uploadedProfileImageUrl = uploadResult.secure_url;
        } catch (error) {
          console.error("Profile image upload failed", error);
          // Cloudinary answers 400 when it cannot read the file as an image
          const isBadImage =
            (error as UploadApiErrorResponse).http_code ===
            STATUS_CODES.BAD_REQUEST;
          return {
            success: false,
            message: isBadImage
              ? "The profile image is damaged or not a supported image"
              : "Could not upload the profile image, please try again later",
            statusCode: isBadImage
              ? STATUS_CODES.BAD_REQUEST
              : STATUS_CODES.INTERNAL_SERVER_ERROR,
          };
        }
      }

      const updatedUser = await userRepository.updateUser(
        userId,
        Object.assign(user, {
          ...(username && { username }),
          ...(email && { email }),
          ...(uploadedProfileImageUrl && {
            profileImage: uploadedProfileImageUrl,
          }),
        })
      );

      return {
        success: true,
        statusCode: STATUS_CODES.OK,
        message: "User updated successfully",
        data: { user: updatedUser },
      };
    } catch (error) {
      throw error;
    }
  };

  public changePassword = async (
    payload: { currentPassword: string; newPassword: string },
    userId: string
  ): Promise<Response<AuthTokens>> => {
    try {
      const { currentPassword, newPassword } = payload;

      if (!currentPassword || !newPassword) {
        return {
          success: false,
          message: "Current password and new password are required",
          statusCode: STATUS_CODES.BAD_REQUEST,
        };
      }

      const user = await userRepository.findUserWithPassword({ _id: userId });
      if (!user) {
        return {
          success: false,
          message: "User not found",
          statusCode: STATUS_CODES.NOT_FOUND,
        };
      }

      const isMatch = await user.matchPassword?.(currentPassword);
      if (!isMatch) {
        return {
          success: false,
          message: "Invalid current password",
          statusCode: STATUS_CODES.UNAUTHORIZED,
        };
      }

      user.password = newPassword;
      await user.save();

      // Sign out every other device, then keep this one signed in.
      await sessionService.revokeAllForUser(userId);
      const tokens = await sessionService.issueTokens(userId);

      return {
        success: true,
        statusCode: STATUS_CODES.OK,
        message: "Password changed successfully",
        data: tokens,
      };
    } catch (error) {
      throw error;
    }
  };
}

export default new AuthService();
