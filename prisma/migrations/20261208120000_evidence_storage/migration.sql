-- Evidencias en Cloudinary: id del archivo e ítem del checklist que cumple la foto
ALTER TABLE "work_order_evidence" ADD COLUMN "publicId" TEXT;
ALTER TABLE "work_order_evidence" ADD COLUMN "checklistKey" TEXT;
