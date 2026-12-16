-- CreateTable
CREATE TABLE "Chore" (
    "id" UUID NOT NULL,
    "householdId" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "intervalDays" INTEGER NOT NULL,
    "dueOn" DATE NOT NULL,
    "assigneeId" UUID,
    "turn" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Chore_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ChoreParticipant" (
    "choreId" UUID NOT NULL,
    "householdId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "position" INTEGER NOT NULL,

    CONSTRAINT "ChoreParticipant_pkey" PRIMARY KEY ("choreId","userId")
);

-- CreateTable
CREATE TABLE "ChoreCompletion" (
    "id" UUID NOT NULL,
    "choreId" UUID NOT NULL,
    "userId" UUID,
    "completedOn" DATE NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ChoreCompletion_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Chore_householdId_dueOn_idx" ON "Chore"("householdId", "dueOn");

-- CreateIndex
CREATE UNIQUE INDEX "Chore_id_householdId_key" ON "Chore"("id", "householdId");

-- CreateIndex
CREATE INDEX "ChoreParticipant_householdId_userId_idx" ON "ChoreParticipant"("householdId", "userId");

-- CreateIndex
CREATE INDEX "ChoreCompletion_choreId_createdAt_idx" ON "ChoreCompletion"("choreId", "createdAt");

-- AddForeignKey
ALTER TABLE "Chore" ADD CONSTRAINT "Chore_householdId_fkey" FOREIGN KEY ("householdId") REFERENCES "Household"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Chore" ADD CONSTRAINT "Chore_assigneeId_fkey" FOREIGN KEY ("assigneeId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChoreParticipant" ADD CONSTRAINT "ChoreParticipant_choreId_householdId_fkey" FOREIGN KEY ("choreId", "householdId") REFERENCES "Chore"("id", "householdId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChoreParticipant" ADD CONSTRAINT "ChoreParticipant_householdId_userId_fkey" FOREIGN KEY ("householdId", "userId") REFERENCES "Membership"("householdId", "userId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChoreCompletion" ADD CONSTRAINT "ChoreCompletion_choreId_fkey" FOREIGN KEY ("choreId") REFERENCES "Chore"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChoreCompletion" ADD CONSTRAINT "ChoreCompletion_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
