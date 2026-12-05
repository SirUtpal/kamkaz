-- CreateEnum
CREATE TYPE "TaskType" AS ENUM ('TEACHING', 'QUESTION_PAPER', 'INVIGILATION', 'TECH_RELATED', 'STUDENT_QUERY', 'OTHERS');

-- CreateEnum
CREATE TYPE "TaskApprovalStatus" AS ENUM ('PENDING_APPROVAL', 'APPROVED', 'REJECTED');

-- AlterEnum
ALTER TYPE "AlertType" ADD VALUE 'LEVEL_2_ESCALATION';

-- AlterTable
ALTER TABLE "Alert" ADD COLUMN     "actorId" TEXT,
ADD COLUMN     "escalatedToUserId" TEXT,
ADD COLUMN     "justification" TEXT;

-- AlterTable
ALTER TABLE "Task" ADD COLUMN     "approvalStatus" "TaskApprovalStatus" NOT NULL DEFAULT 'APPROVED',
ADD COLUMN     "approvedAt" TIMESTAMP(3),
ADD COLUMN     "approvedById" TEXT,
ADD COLUMN     "criticalJustification" TEXT,
ADD COLUMN     "taskType" "TaskType" NOT NULL DEFAULT 'OTHERS';

-- CreateTable
CREATE TABLE "AutoApprovalRule" (
    "id" TEXT NOT NULL,
    "managerId" TEXT NOT NULL,
    "taskType" "TaskType" NOT NULL,
    "autoApprove" BOOLEAN NOT NULL DEFAULT false,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AutoApprovalRule_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "AutoApprovalRule_managerId_taskType_key" ON "AutoApprovalRule"("managerId", "taskType");

-- CreateIndex
CREATE INDEX "Task_approvalStatus_status_idx" ON "Task"("approvalStatus", "status");

-- AddForeignKey
ALTER TABLE "Task" ADD CONSTRAINT "Task_approvedById_fkey" FOREIGN KEY ("approvedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AutoApprovalRule" ADD CONSTRAINT "AutoApprovalRule_managerId_fkey" FOREIGN KEY ("managerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Alert" ADD CONSTRAINT "Alert_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Alert" ADD CONSTRAINT "Alert_escalatedToUserId_fkey" FOREIGN KEY ("escalatedToUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
