-- AlterTable
ALTER TABLE "commission_rules" ADD COLUMN     "monthlyCap" DOUBLE PRECISION;

-- AlterTable
ALTER TABLE "commission_charges" ADD COLUMN     "uncappedAmount" DOUBLE PRECISION;
