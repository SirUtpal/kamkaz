-- AlterEnum
ALTER TYPE "AlertType" ADD VALUE 'EXTERNAL_TASK_APPROVAL';

-- AlterTable
ALTER TABLE "Task" ADD COLUMN     "pendingApproverId" TEXT,
ADD COLUMN     "requiresManagerApproval" BOOLEAN NOT NULL DEFAULT false;

-- CreateIndex
CREATE INDEX "Task_pendingApproverId_approvalStatus_idx" ON "Task"("pendingApproverId", "approvalStatus");

-- AddForeignKey
ALTER TABLE "Task" ADD CONSTRAINT "Task_pendingApproverId_fkey" FOREIGN KEY ("pendingApproverId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
