-- Puente con Shotra: precio acordado y estado de la entrega
ALTER TABLE "work_orders" ADD COLUMN "shotraAgreedPrice" DOUBLE PRECISION;
ALTER TABLE "work_orders" ADD COLUMN "shotraDeliveredAt" TIMESTAMP(3);
ALTER TABLE "work_orders" ADD COLUMN "shotraSyncError" TEXT;
