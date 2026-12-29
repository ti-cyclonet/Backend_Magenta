-- AlterTable
ALTER TABLE "work_orders" ADD COLUMN     "kotizaPending" BOOLEAN NOT NULL DEFAULT false;

-- CreateIndex
CREATE INDEX "work_orders_kotizaPending_idx" ON "work_orders"("kotizaPending");
