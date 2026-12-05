/*
  Warnings:

  - You are about to drop the column `role` on the `User` table. All the data in the column will be lost.

*/
-- CreateEnum
CREATE TYPE "SystemRole" AS ENUM ('ACADEMIC_HEAD', 'DIRECTOR', 'HOD', 'ACADEMIC_COORDINATOR', 'FACULTY', 'FACILITY_MANAGER', 'SST_MEMBER');

-- DropIndex
DROP INDEX "User_role_isActive_idx";

-- AlterTable
ALTER TABLE "User" DROP COLUMN "role",
ADD COLUMN     "roleDefinitionId" TEXT,
ADD COLUMN     "specialization" TEXT,
ADD COLUMN     "systemRole" "SystemRole" NOT NULL DEFAULT 'FACULTY';

-- DropEnum
DROP TYPE "Role";

-- CreateTable
CREATE TABLE "RoleDefinition" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "basePermission" "SystemRole" NOT NULL,
    "parentRoleId" TEXT,
    "departmentOrTrack" TEXT,
    "specialization" TEXT,
    "isSystem" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RoleDefinition_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "RoleDefinition_name_key" ON "RoleDefinition"("name");

-- CreateIndex
CREATE UNIQUE INDEX "RoleDefinition_code_key" ON "RoleDefinition"("code");

-- CreateIndex
CREATE INDEX "RoleDefinition_parentRoleId_idx" ON "RoleDefinition"("parentRoleId");

-- CreateIndex
CREATE INDEX "RoleDefinition_basePermission_idx" ON "RoleDefinition"("basePermission");

-- CreateIndex
CREATE INDEX "User_systemRole_isActive_idx" ON "User"("systemRole", "isActive");

-- AddForeignKey
ALTER TABLE "RoleDefinition" ADD CONSTRAINT "RoleDefinition_parentRoleId_fkey" FOREIGN KEY ("parentRoleId") REFERENCES "RoleDefinition"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "User" ADD CONSTRAINT "User_roleDefinitionId_fkey" FOREIGN KEY ("roleDefinitionId") REFERENCES "RoleDefinition"("id") ON DELETE SET NULL ON UPDATE CASCADE;
