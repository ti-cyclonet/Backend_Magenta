-- CreateEnum
CREATE TYPE "PartOrderStatus" AS ENUM ('SENDING', 'ORDERED', 'READY', 'ON_THE_WAY', 'RECEIVED', 'CANCELLED');

-- CreateTable
CREATE TABLE "part_orders" (
    "id" TEXT NOT NULL,
    "workOrderId" TEXT NOT NULL,
    "buyerId" TEXT NOT NULL,
    "status" "PartOrderStatus" NOT NULL DEFAULT 'SENDING',
    "storeId" TEXT NOT NULL,
    "storeSlug" TEXT,
    "storeName" TEXT NOT NULL,
    "storeNit" TEXT,
    "storePhone" TEXT,
    "storeAddress" TEXT,
    "orderCode" TEXT,
    "trackingToken" TEXT,
    "fulfillment" TEXT NOT NULL,
    "paymentPlan" TEXT NOT NULL,
    "depositDeadline" TIMESTAMP(3),
    "balanceDue" DOUBLE PRECISION,
    "items" JSONB NOT NULL,
    "deliveryFee" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "total" DOUBLE PRECISION NOT NULL,
    "receivedAt" TIMESTAMP(3),
    "cancelledAt" TIMESTAMP(3),
    "checkedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "part_orders_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "part_orders_workOrderId_idx" ON "part_orders"("workOrderId");

-- CreateIndex
CREATE INDEX "part_orders_status_checkedAt_idx" ON "part_orders"("status", "checkedAt");

-- CreateIndex
CREATE INDEX "part_orders_buyerId_idx" ON "part_orders"("buyerId");

-- AddForeignKey
ALTER TABLE "part_orders" ADD CONSTRAINT "part_orders_workOrderId_fkey" FOREIGN KEY ("workOrderId") REFERENCES "work_orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "part_orders" ADD CONSTRAINT "part_orders_buyerId_fkey" FOREIGN KEY ("buyerId") REFERENCES "technicians"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

