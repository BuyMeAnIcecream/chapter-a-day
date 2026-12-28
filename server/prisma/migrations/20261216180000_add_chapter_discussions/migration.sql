-- CreateTable
CREATE TABLE "ChapterDiscussion" (
    "id" TEXT NOT NULL,
    "chapterId" TEXT NOT NULL,
    "posts" JSONB NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "model" TEXT NOT NULL,
    "generatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "approvedAt" TIMESTAMP(3),

    CONSTRAINT "ChapterDiscussion_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ChapterDiscussion_chapterId_key" ON "ChapterDiscussion"("chapterId");

-- AddForeignKey
ALTER TABLE "ChapterDiscussion" ADD CONSTRAINT "ChapterDiscussion_chapterId_fkey" FOREIGN KEY ("chapterId") REFERENCES "Chapter"("id") ON DELETE CASCADE ON UPDATE CASCADE;
