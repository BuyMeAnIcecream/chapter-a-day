import {
  DEFAULT_CHAPTER_DELIVERY_START_DATE,
  getChapterDeliveryStartDate,
  getDaysSinceStart,
  getTodayChapterIndex,
} from '../utils';

describe('getTodayChapterIndex', () => {
  it('delivers one chapter a day from the first', () => {
    expect(getTodayChapterIndex(0, 260)).toBe(1); // Matthew 1
    expect(getTodayChapterIndex(1, 260)).toBe(2);
    expect(getTodayChapterIndex(259, 260)).toBe(260); // Revelation 22
  });

  it('starts again at the first chapter after the last', () => {
    expect(getTodayChapterIndex(260, 260)).toBe(1);
    expect(getTodayChapterIndex(261, 260)).toBe(2);
    expect(getTodayChapterIndex(260 * 3 + 5, 260)).toBe(6);
  });

  it('treats days before the start date as day one', () => {
    expect(getTodayChapterIndex(-3, 260)).toBe(1);
  });
});

describe('getDaysSinceStart', () => {
  const original = process.env.CHAPTER_DELIVERY_START_DATE;
  afterEach(() => {
    if (original === undefined) delete process.env.CHAPTER_DELIVERY_START_DATE;
    else process.env.CHAPTER_DELIVERY_START_DATE = original;
  });

  it('counts days from CHAPTER_DELIVERY_START_DATE in Pacific time', () => {
    process.env.CHAPTER_DELIVERY_START_DATE = '2026-12-16';
    // 2026-12-18 07:00 UTC is still Dec 17 in California
    expect(getDaysSinceStart(new Date('2026-12-18T07:00:00Z'))).toBe(1);
    expect(getDaysSinceStart(new Date('2026-12-18T20:00:00Z'))).toBe(2);
  });

  it('ignores a malformed CHAPTER_DELIVERY_START_DATE', () => {
    process.env.CHAPTER_DELIVERY_START_DATE = 'tomorrow';
    expect(getChapterDeliveryStartDate()).toBe(DEFAULT_CHAPTER_DELIVERY_START_DATE);
  });
});
