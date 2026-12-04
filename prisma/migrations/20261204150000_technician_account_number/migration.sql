-- Número de cuenta del técnico (va en los códigos MGT-001-00001) y su
-- consecutivo de OT. Reemplaza la secuencia global work_order_code_seq, que
-- nunca llegó a producción.
-- AlterTable
ALTER TABLE "technicians" ADD COLUMN     "accountNumber" SERIAL NOT NULL,
ADD COLUMN     "workOrderSeq" INTEGER NOT NULL DEFAULT 0;

-- CreateIndex
CREATE UNIQUE INDEX "technicians_accountNumber_key" ON "technicians"("accountNumber");

