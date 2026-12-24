import mongoose from "mongoose";
import { StudyDay } from "../models";

class StudyDayRepository {
  /** Saves that the user studied. A failure must not undo the study itself. */
  public record = async (userId: string, day: string): Promise<void> => {
    const entry = { userId: new mongoose.Types.ObjectId(userId), day };
    try {
      await StudyDay.updateOne(entry, { $setOnInsert: entry }, { upsert: true });
    } catch (error) {
      console.error("Could not save the study day", error);
    }
  };

  public getDays = async (userId: string): Promise<string[]> => {
    const days = await StudyDay.find({
      userId: new mongoose.Types.ObjectId(userId),
    })
      .select("day")
      .lean();
    return days.map(({ day }) => day);
  };
}

export default new StudyDayRepository();
