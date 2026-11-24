-- AlterTable
ALTER TABLE "ExecutionAttempt" ADD COLUMN "commandMarkedAt" DATETIME;

-- AlterTable
ALTER TABLE "ExecutionAttempt" ADD COLUMN "ownerToken" TEXT;
