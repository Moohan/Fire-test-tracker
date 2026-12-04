ALTER TABLE "TestRequirement" ADD COLUMN "name" TEXT;
ALTER TABLE "TestRequirement" ADD COLUMN "instructions" TEXT;
ALTER TABLE "TestRequirement" ADD COLUMN "testKey" TEXT;
CREATE UNIQUE INDEX "TestRequirement_testKey_key" ON "TestRequirement"("testKey");
ALTER TABLE "TestLog" ADD COLUMN "requirementKey" TEXT;
ALTER TABLE "TestLog" ADD COLUMN "testName" TEXT;
