-- AlterTable
ALTER TABLE "technicians" ADD COLUMN     "signaturePublicId" TEXT,
ADD COLUMN     "signatureUrl" TEXT;

-- AlterTable
ALTER TABLE "collection_accounts" ADD COLUMN     "issuerSignatureUrl" TEXT;

