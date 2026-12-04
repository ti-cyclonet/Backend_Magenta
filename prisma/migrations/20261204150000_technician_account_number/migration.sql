-- Número de cuenta del técnico (va en los códigos MGT-001-00001) y su
-- consecutivo de OT. Reemplaza la secuencia global work_order_code_seq de la
-- migración anterior, que ya no se usa.
-- AlterTable
ALTER TABLE "technicians" ADD COLUMN     "accountNumber" SERIAL NOT NULL,
ADD COLUMN     "workOrderSeq" INTEGER NOT NULL DEFAULT 0;

-- CreateIndex
CREATE UNIQUE INDEX "technicians_accountNumber_key" ON "technicians"("accountNumber");

-- La secuencia global de códigos (MGT-00001) queda sin uso.
DROP SEQUENCE IF EXISTS "work_order_code_seq";
