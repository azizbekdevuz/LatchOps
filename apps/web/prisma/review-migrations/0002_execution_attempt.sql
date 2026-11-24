-- CreateTable
CREATE TABLE "ExecutionAttempt" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "incidentId" TEXT NOT NULL,
    "decisionId" TEXT,
    "actorId" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "heartbeatAt" DATETIME NOT NULL,
    "previousStatus" TEXT NOT NULL,
    "state" TEXT NOT NULL,
    "commandsStarted" BOOLEAN NOT NULL DEFAULT false,
    "executionId" TEXT,
    "errorMessage" TEXT,
    CONSTRAINT "ExecutionAttempt_incidentId_fkey" FOREIGN KEY ("incidentId") REFERENCES "ReviewIncident" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "ExecutionAttempt_incidentId_idx" ON "ExecutionAttempt"("incidentId");

-- CreateIndex
CREATE INDEX "ExecutionAttempt_state_idx" ON "ExecutionAttempt"("state");
