import express from "express";
import { getPublishedDiscussion } from "../discussions";

const router = express.Router();

/**
 * What The Regulars said about a chapter, as threads of posts with nested replies.
 * No threads until they're approved and DISCUSSIONS_ENABLED=true. (Not a 404: every
 * chapter page asks, and most won't have any while this is rolling out.)
 */
router.get("/chapters/:chapterId/discussion", async (req, res) => {
  return res.json({ threads: await getPublishedDiscussion(String(req.params.chapterId)) });
});

export default router;
