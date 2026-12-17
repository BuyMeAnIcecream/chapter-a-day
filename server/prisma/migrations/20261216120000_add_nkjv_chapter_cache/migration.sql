-- CreateTable
CREATE TABLE "NkjvChapter" (
    "id" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "copyright" TEXT NOT NULL,
    "fumsToken" TEXT,
    "fetchedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "NkjvChapter_pkey" PRIMARY KEY ("id")
);
