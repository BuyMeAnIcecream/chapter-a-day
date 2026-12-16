const PACIFIC_TZ = "America/Los_Angeles";

/** Returns YYYY-MM-DD for the given date in California (Pacific) time. */
export const getDateKey = (date: Date): string =>
  date.toLocaleDateString("en-CA", { timeZone: PACIFIC_TZ });

/** Returns a Date during the given day in Pacific (for DB storage). */
export const getStartOfDayPacific = (dateKey: string): Date =>
  new Date(`${dateKey}T12:00:00.000Z`);

/**
 * The day Matthew 1 is delivered (Pacific). The first run started 2026-01-01 and
 * finished Revelation 22 on 2026-09-17; the reading restarts at Matthew 1 on the
 * date below. Set CHAPTER_DELIVERY_START_DATE (YYYY-MM-DD) to move it without a
 * code change, e.g. to the day this is deployed.
 */
export const DEFAULT_CHAPTER_DELIVERY_START_DATE = "2026-12-16";

// Read on each call (not at import) so a value from server/.env is picked up
export const getChapterDeliveryStartDate = (): string => {
  const fromEnv = process.env.CHAPTER_DELIVERY_START_DATE;
  return fromEnv && /^\d{4}-\d{2}-\d{2}$/.test(fromEnv)
    ? fromEnv
    : DEFAULT_CHAPTER_DELIVERY_START_DATE;
};

/** Days from the chapter delivery start date to the given date, in Pacific time. */
export const getDaysSinceStart = (date: Date): number => {
  const currentKey = getDateKey(date);
  const start = new Date(`${getChapterDeliveryStartDate()}T12:00:00.000Z`);
  const current = new Date(`${currentKey}T12:00:00.000Z`);
  const diffTime = current.getTime() - start.getTime();
  const diffDays = Math.floor(diffTime / (1000 * 60 * 60 * 24));
  return Math.max(0, diffDays);
};

/**
 * 1-based chapter sequence for a given day: one chapter a day, and after the last
 * chapter (Revelation 22) it starts again at the first (Matthew 1).
 */
export const getTodayChapterIndex = (daysSinceStart: number, totalChapters: number): number =>
  (Math.max(0, daysSinceStart) % totalChapters) + 1;
