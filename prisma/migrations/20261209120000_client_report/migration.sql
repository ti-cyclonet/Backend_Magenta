-- Informe para el cliente por enlace y su calificación
ALTER TABLE "work_orders" ADD COLUMN "reportToken" TEXT;
ALTER TABLE "work_orders" ADD COLUMN "reportTokenExpiresAt" TIMESTAMP(3);
ALTER TABLE "work_orders" ADD COLUMN "clientRating" INTEGER;
ALTER TABLE "work_orders" ADD COLUMN "clientRatingComment" TEXT;
ALTER TABLE "work_orders" ADD COLUMN "clientRatedAt" TIMESTAMP(3);

CREATE UNIQUE INDEX "work_orders_reportToken_key" ON "work_orders"("reportToken");
