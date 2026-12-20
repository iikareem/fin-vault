-- CreateTable
CREATE TABLE "VoxAlert" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "movie" TEXT NOT NULL,
    "cinema" TEXT NOT NULL,
    "day" TEXT NOT NULL,
    "start" TEXT NOT NULL,
    "end" TEXT NOT NULL,
    "claimedAt" TIMESTAMP(3),
    "notifiedAt" TIMESTAMP(3),
    "booking" TEXT,
    "matchedTime" TEXT,

    CONSTRAINT "VoxAlert_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "VoxAlert_notifiedAt_day_idx" ON "VoxAlert"("notifiedAt", "day");

-- CreateIndex
CREATE UNIQUE INDEX "VoxAlert_userId_movie_cinema_day_start_end_key" ON "VoxAlert"("userId", "movie", "cinema", "day", "start", "end");

-- AddForeignKey
ALTER TABLE "VoxAlert" ADD CONSTRAINT "VoxAlert_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
