-- Precios frecuentes del técnico
CREATE TABLE "cost_presets" (
    "id" TEXT NOT NULL,
    "technicianId" TEXT NOT NULL,
    "kind" "CostKind" NOT NULL,
    "description" TEXT NOT NULL,
    "quantity" DOUBLE PRECISION NOT NULL DEFAULT 1,
    "unitCost" DOUBLE PRECISION NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "cost_presets_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "cost_presets_technicianId_idx" ON "cost_presets"("technicianId");

ALTER TABLE "cost_presets" ADD CONSTRAINT "cost_presets_technicianId_fkey" FOREIGN KEY ("technicianId") REFERENCES "technicians"("id") ON DELETE CASCADE ON UPDATE CASCADE;
