ALTER TABLE "Equipment" ADD COLUMN "isGroup" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Equipment" ADD COLUMN "requirementsProvisional" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Equipment" ADD COLUMN "sourceGroupId" TEXT REFERENCES "Equipment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE INDEX "Equipment_sourceGroupId_idx" ON "Equipment"("sourceGroupId");
