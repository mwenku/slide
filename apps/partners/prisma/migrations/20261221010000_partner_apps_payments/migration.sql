ALTER TYPE "PaymentType" RENAME VALUE 'disbursement' TO 'payout';
CREATE TYPE "JobType" AS ENUM ('submitPayment', 'deliverWebhook');
CREATE TYPE "JobStatus" AS ENUM ('queued', 'processing', 'completed', 'dead');
ALTER TABLE "Partner" ADD COLUMN "collateral" BIGINT NOT NULL DEFAULT 0, ADD COLUMN "reservedCollateral" BIGINT NOT NULL DEFAULT 0;
ALTER TABLE "Partner" ADD CONSTRAINT "Partner_collateral_check" CHECK ("collateral" >= 0 AND "reservedCollateral" >= 0);
ALTER TABLE "Application" ADD COLUMN "collectionWebhookUrl" TEXT, ADD COLUMN "payoutWebhookUrl" TEXT, ADD COLUMN "webhookSecretEncrypted" TEXT;
ALTER TABLE "ApiKey" ADD COLUMN "applicationId" UUID;
ALTER TABLE "ApiKey" ADD CONSTRAINT "ApiKey_applicationId_fkey" FOREIGN KEY ("applicationId") REFERENCES "Application"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE INDEX "ApiKey_applicationId_idx" ON "ApiKey"("applicationId");
CREATE UNIQUE INDEX "ApiKey_active_partner_key" ON "ApiKey"("partnerId") WHERE "active" = true AND "applicationId" IS NULL;
CREATE UNIQUE INDEX "ApiKey_active_application_key" ON "ApiKey"("applicationId") WHERE "active" = true AND "applicationId" IS NOT NULL;
DROP INDEX "Application_partnerId_createdAt_idx";
CREATE INDEX "Application_partnerId_createdAt_id_idx" ON "Application"("partnerId", "createdAt", "id");
ALTER TABLE "Payment" ADD COLUMN "partnerId" UUID, ADD COLUMN "sandbox" BOOLEAN NOT NULL DEFAULT false, ADD COLUMN "submissionAttempted" BOOLEAN NOT NULL DEFAULT false, ADD COLUMN "collateralReserved" BOOLEAN NOT NULL DEFAULT false, ADD COLUMN "collateralApplied" BOOLEAN NOT NULL DEFAULT false;
UPDATE "Payment" SET "partnerId" = "Application"."partnerId" FROM "Application" WHERE "Payment"."applicationId" = "Application"."id";
ALTER TABLE "Payment" ALTER COLUMN "partnerId" SET NOT NULL;
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_partnerId_fkey" FOREIGN KEY ("partnerId") REFERENCES "Partner"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_amount_check" CHECK ("amount" > 0 AND "amount" <= 9007199254740991), ADD CONSTRAINT "Payment_currency_check" CHECK ("currency" = 'ZMW');
DROP INDEX "Payment_providerReference_key";
CREATE UNIQUE INDEX "Payment_operator_providerReference_key" ON "Payment"("operator", "providerReference");
DROP INDEX "Payment_applicationId_type_createdAt_idx";
CREATE INDEX "Payment_applicationId_type_createdAt_id_idx" ON "Payment"("applicationId", "type", "createdAt", "id");
CREATE INDEX "Payment_status_updatedAt_idx" ON "Payment"("status", "updatedAt");
CREATE TABLE "Transaction" (
    "id" UUID NOT NULL,
    "partnerId" UUID NOT NULL,
    "applicationId" UUID NOT NULL,
    "paymentId" UUID NOT NULL,
    "type" "PaymentType" NOT NULL,
    "amount" BIGINT NOT NULL,
    "currency" TEXT NOT NULL,
    "reference" TEXT NOT NULL,
    "operator" "Operator" NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Transaction_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "Transaction_amount_check" CHECK ("amount" > 0 AND "amount" <= 9007199254740991),
    CONSTRAINT "Transaction_currency_check" CHECK ("currency" = 'ZMW'),
    CONSTRAINT "Transaction_partnerId_fkey" FOREIGN KEY ("partnerId") REFERENCES "Partner"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "Transaction_applicationId_fkey" FOREIGN KEY ("applicationId") REFERENCES "Application"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "Transaction_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "Payment"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "Transaction_paymentId_key" ON "Transaction"("paymentId");
CREATE INDEX "Transaction_applicationId_createdAt_id_idx" ON "Transaction"("applicationId", "createdAt", "id");
INSERT INTO "Transaction" ("id", "partnerId", "applicationId", "paymentId", "type", "amount", "currency", "reference", "operator", "createdAt") SELECT "id", "partnerId", "applicationId", "id", "type", "amount", "currency", "reference", "operator", "createdAt" FROM "Payment";
CREATE FUNCTION reject_transaction_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION 'Transaction records are immutable';
END;
$$;
CREATE TRIGGER "Transaction_immutable" BEFORE UPDATE OR DELETE ON "Transaction" FOR EACH ROW EXECUTE FUNCTION reject_transaction_mutation();
CREATE TABLE "OutboxJob" (
    "id" UUID NOT NULL,
    "paymentId" UUID NOT NULL,
    "type" "JobType" NOT NULL,
    "status" "JobStatus" NOT NULL DEFAULT 'queued',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "availableAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lockedAt" TIMESTAMP(3),
    "leaseToken" UUID,
    "destination" TEXT,
    "secretEncrypted" TEXT,
    "payload" JSONB,
    "lastError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "OutboxJob_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "OutboxJob_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "Payment"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "OutboxJob_delivery_check" CHECK ("type" = 'submitPayment' OR ("destination" IS NOT NULL AND "secretEncrypted" IS NOT NULL AND "payload" IS NOT NULL))
);
CREATE INDEX "OutboxJob_status_availableAt_idx" ON "OutboxJob"("status", "availableAt");
CREATE UNIQUE INDEX "OutboxJob_paymentId_type_key" ON "OutboxJob"("paymentId", "type");
