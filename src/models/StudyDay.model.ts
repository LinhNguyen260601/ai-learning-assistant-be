import { model, Schema } from "mongoose";

/** One entry for each day a user reviewed a flashcard or finished a quiz */
const studyDaySchema = new Schema({
  userId: {
    type: Schema.Types.ObjectId,
    ref: "User",
    required: [true, "User ID is required"],
  },
  // YYYY-MM-DD in the user's own time zone
  day: {
    type: String,
    required: [true, "Day is required"],
  },
});

studyDaySchema.index({ userId: 1, day: -1 }, { unique: true });

const StudyDay = model("StudyDay", studyDaySchema);

export default StudyDay;
