-- CreateEnum
CREATE TYPE "LabMode" AS ENUM ('LEARNING', 'ASSESSMENT');

-- CreateEnum
CREATE TYPE "LabSessionStatus" AS ENUM ('IN_PROGRESS', 'SUBMITTED');

-- CreateTable
CREATE TABLE "LabSession" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "experimentSlug" TEXT,
    "mode" "LabMode" NOT NULL DEFAULT 'LEARNING',
    "status" "LabSessionStatus" NOT NULL DEFAULT 'IN_PROGRESS',
    "document" JSONB NOT NULL,
    "schemaVersion" INTEGER NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "partCount" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LabSession_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "LabSession_userId_updatedAt_idx" ON "LabSession"("userId", "updatedAt");

-- CreateIndex
CREATE INDEX "LabSession_userId_experimentSlug_idx" ON "LabSession"("userId", "experimentSlug");

-- AddForeignKey
ALTER TABLE "LabSession" ADD CONSTRAINT "LabSession_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
