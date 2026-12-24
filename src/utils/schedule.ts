/** A calendar day in the student's own time zone, as YYYY-MM-DD */
export type Day = string;

export const RATINGS = ["again", "hard", "good", "easy"] as const;
export type Rating = (typeof RATINGS)[number];

export const isRating = (value: unknown): value is Rating =>
  RATINGS.includes(value as Rating);

export interface CardSchedule {
  /** Days between the last review and the next one */
  interval: number;
  /** How fast the interval grows */
  ease: number;
}

const MIN_EASE = 1.3;
const MAX_EASE = 3;
const MAX_INTERVAL = 365;

/** Today's date for the student. An unknown time zone counts as UTC. */
export const getToday = (timeZone?: string, now = new Date()): Day => {
  const format = (zone: string) =>
    // Swedish dates are written YYYY-MM-DD
    new Intl.DateTimeFormat("sv-SE", {
      timeZone: zone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(now);

  try {
    return format(timeZone || "UTC");
  } catch {
    return format("UTC");
  }
};

export const addDays = (day: Day, count: number): Day => {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + count);
  return date.toISOString().slice(0, 10);
};

/**
 * Plans the next review, based on the SM-2 method: each time the student
 * remembers, the wait grows; forgetting brings the card back today.
 */
export const scheduleReview = (
  { interval, ease }: CardSchedule,
  rating: Rating,
  today: Day
): CardSchedule & { dueDay: Day } => {
  const hardInterval = Math.max(1, Math.round(interval * 1.2));
  const goodInterval =
    interval === 0 ? 1 : Math.max(hardInterval + 1, Math.round(interval * ease));
  const easyInterval =
    interval === 0 ? 4 : Math.max(goodInterval + 1, Math.round(interval * ease * 1.3));

  const next = {
    again: { interval: 0, ease: ease - 0.2 },
    hard: { interval: hardInterval, ease: ease - 0.15 },
    good: { interval: goodInterval, ease },
    easy: { interval: easyInterval, ease: ease + 0.15 },
  }[rating];

  const nextInterval = Math.min(next.interval, MAX_INTERVAL);
  return {
    interval: nextInterval,
    ease: Math.min(MAX_EASE, Math.max(MIN_EASE, next.ease)),
    dueDay: addDays(today, nextInterval),
  };
};

/** A card that was never rated is due straight away */
export const isDue = (
  { dueDay }: { dueDay?: Day | null },
  today: Day
): boolean => !dueDay || dueDay <= today;

/** Orders cards for review: longest overdue first, cards never rated last */
export const compareDue = (
  a: { dueDay?: Day | null },
  b: { dueDay?: Day | null }
): number => {
  if (a.dueDay === b.dueDay) return 0;
  if (!a.dueDay) return b.dueDay ? 1 : 0;
  if (!b.dueDay) return -1;
  return a.dueDay < b.dueDay ? -1 : 1;
};

/**
 * Counts study days in a row. A streak still stands when the student has not
 * studied yet today.
 */
export const countStreak = (days: Day[], today: Day): number => {
  const studied = new Set(days);
  let day = studied.has(today) ? today : addDays(today, -1);
  let streak = 0;
  while (studied.has(day)) {
    streak++;
    day = addDays(day, -1);
  }
  return streak;
};
