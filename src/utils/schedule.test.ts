import assert from "node:assert/strict";
import { test } from "node:test";
import {
  addDays,
  compareDue,
  countStreak,
  getToday,
  isDue,
  RATINGS,
  scheduleReview,
} from "./schedule";

const TODAY = "2026-12-30";
const NEW_CARD = { interval: 0, ease: 2.5 };

test("spaces out a card that is remembered every time", () => {
  let card = NEW_CARD;
  const intervals = [1, 2, 3, 4].map(() => {
    card = scheduleReview(card, "good", TODAY);
    return card.interval;
  });
  assert.deepEqual(intervals, [1, 3, 8, 20]);
  assert.equal(scheduleReview(NEW_CARD, "easy", TODAY).dueDay, "2027-01-03");
});

test("brings a forgotten card back today and lets it grow slower", () => {
  const next = scheduleReview({ interval: 20, ease: 2.5 }, "again", TODAY);
  assert.deepEqual(next, { interval: 0, ease: 2.3, dueDay: TODAY });
});

test("waits longer for a better rating, within the limits", () => {
  for (const interval of [0, 1, 2, 5, 40])
    for (const ease of [1.3, 2.5]) {
      const [again, hard, good, easy] = RATINGS.map(
        (rating) => scheduleReview({ interval, ease }, rating, TODAY).interval
      ) as [number, number, number, number];
      assert.ok(again < hard && hard <= good && good < easy, `${interval} ${ease}`);
    }
  const longest = scheduleReview({ interval: 365, ease: 3 }, "easy", TODAY);
  assert.deepEqual([longest.interval, longest.ease], [365, 3]);
  assert.equal(scheduleReview({ interval: 1, ease: 1.3 }, "again", TODAY).ease, 1.3);
});

test("uses the student's own day", () => {
  const lateEvening = new Date("2026-12-22T18:00:00Z");
  assert.equal(getToday("Asia/Ho_Chi_Minh", lateEvening), "2026-12-23");
  assert.equal(getToday("America/New_York", lateEvening), "2026-12-22");
  assert.equal(getToday("Not/AZone", lateEvening), "2026-12-22");
  assert.equal(addDays("2026-12-31", 1), "2027-01-01");
});

test("knows which cards are due", () => {
  assert.equal(isDue({}, TODAY), true);
  assert.equal(isDue({ dueDay: null }, TODAY), true);
  assert.equal(isDue({ dueDay: TODAY }, TODAY), true);
  assert.equal(isDue({ dueDay: "2026-12-31" }, TODAY), false);
});

test("counts days in a row, up to today or yesterday", () => {
  assert.equal(countStreak([], TODAY), 0);
  assert.equal(countStreak(["2026-12-30", "2026-12-29", "2026-12-27"], TODAY), 2);
  assert.equal(countStreak(["2026-12-29", "2026-12-28"], TODAY), 2);
  assert.equal(countStreak(["2026-12-28"], TODAY), 0);
});

test("reviews overdue cards first and new cards last", () => {
  const cards = [{ dueDay: null }, { dueDay: TODAY }, {}, { dueDay: "2026-12-20" }];
  assert.deepEqual(
    cards.sort(compareDue).map(({ dueDay }) => dueDay ?? null),
    ["2026-12-20", TODAY, null, null]
  );
});
