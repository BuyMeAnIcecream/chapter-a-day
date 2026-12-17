import express from "express";
import { PrismaClient } from "@prisma/client";
import { optionalAuthMiddleware, authMiddleware, type AuthRequest } from "../middleware/auth";
import { getDateKey, getStartOfDayPacific, getDaysSinceStart, getTodayChapterIndex } from "../utils";
import {
  chapterPath,
  findChapterBySlug,
  getChapterText,
  getNeighbours,
  parseTranslation,
} from "../chapters";

const router = express.Router();
const prisma = new PrismaClient();

router.get("/today", optionalAuthMiddleware, async (req, res) => {
  const userId = (req as AuthRequest).userId;
  const today = new Date();
  const todayKey = getDateKey(today);

  const totalChapters = await prisma.chapter.count();
  if (totalChapters === 0) {
    return res.status(500).json({ error: "Chapter data not seeded" });
  }

  const daysSinceStart = getDaysSinceStart(today);
  const todayChapterIndex = getTodayChapterIndex(daysSinceStart, totalChapters);

  if (userId) {
    let progress = await prisma.progress.findUnique({
      where: { userId },
    });

    if (!progress) {
      progress = await prisma.progress.create({
        data: { userId },
      });
    }

    const lastKey = progress.lastDeliveredDate
      ? getDateKey(progress.lastDeliveredDate)
      : null;

    if (!lastKey || lastKey < todayKey) {
      await prisma.progress.update({
        where: { userId },
        data: {
          currentChapterIndex: todayChapterIndex,
          lastDeliveredDate: getStartOfDayPacific(todayKey),
        },
      });
    }
  }

  const chapter = await prisma.chapter.findUnique({
    where: { sequence: todayChapterIndex },
  });

  if (!chapter) {
    return res.status(404).json({ error: "Chapter not found" });
  }

  // The website asks for a translation (?translation=nkjv or kjv) and shows the
  // copyright notice and FUMS tracking API.Bible requires for the NKJV. Other
  // clients (the iOS app) don't show those yet, so without the parameter they
  // keep getting the KJV from the database.
  const text = await getChapterText(chapter, req.query.translation ? parseTranslation(req.query.translation) : "KJV");

  return res.json({
    date: todayKey,
    progress: {
      currentChapterIndex: todayChapterIndex,
      totalChapters,
    },
    chapter: {
      id: chapter.id,
      book: chapter.book,
      chapterNumber: chapter.chapterNumber,
      path: chapterPath(chapter),
      ...text,
    },
  });
});

/**
 * Any chapter by its page URL, e.g. /api/books/1-corinthians/chapters/13 for
 * /1-corinthians/13. The NKJV unless ?translation=kjv. Doesn't touch reading progress.
 */
router.get("/books/:book/chapters/:chapterNumber", async (req, res) => {
  const chapter = await findChapterBySlug(String(req.params.book), String(req.params.chapterNumber));
  if (!chapter) {
    return res.status(404).json({ error: "Chapter not found" });
  }

  const [text, neighbours] = await Promise.all([
    getChapterText(chapter, parseTranslation(req.query.translation)),
    getNeighbours(chapter),
  ]);

  return res.json({
    chapter: {
      id: chapter.id,
      book: chapter.book,
      chapterNumber: chapter.chapterNumber,
      path: chapterPath(chapter),
      ...text,
    },
    ...neighbours,
  });
});

router.get("/progress", authMiddleware, async (req, res) => {
  const userId = (req as AuthRequest).userId;
  const progress = await prisma.progress.findUnique({
    where: { userId },
  });

  const totalChapters = await prisma.chapter.count();

  return res.json({
    progress,
    totalChapters,
  });
});

export default router;
