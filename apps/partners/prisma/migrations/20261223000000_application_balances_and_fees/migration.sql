DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM "Payment")
        OR EXISTS (SELECT 1 FROM "Transaction")
        OR EXISTS (SELECT 1 FROM "Partner" WHERE "collateral" <> 0 OR "reservedCollateral" <> 0)
    THEN
        RAISE EXCEPTION 'Existing financial records require review and explicit application balance allocation before this migration';
    END IF;
END $$;

ALTER TABLE "Application"
    ADD COLUMN "collateral" BIGINT NOT NULL DEFAULT 0,
    ADD COLUMN "reservedCollateral" BIGINT NOT NULL DEFAULT 0,
    ADD COLUMN "collectionFee" BIGINT NOT NULL DEFAULT 0,
    ADD COLUMN "payoutFee" BIGINT NOT NULL DEFAULT 0,
    ADD CONSTRAINT "Application_collateral_nonnegative" CHECK ("collateral" >= 0),
    ADD CONSTRAINT "Application_reservedCollateral_nonnegative" CHECK ("reservedCollateral" >= 0),
    ADD CONSTRAINT "Application_collectionFee_valid" CHECK ("collectionFee" BETWEEN 0 AND 9007199254740991),
    ADD CONSTRAINT "Application_payoutFee_valid" CHECK ("payoutFee" BETWEEN 0 AND 9007199254740991);

ALTER TABLE "Payment"
    ADD COLUMN "feeAmount" BIGINT NOT NULL DEFAULT 0,
    ADD COLUMN "feeApplied" BOOLEAN NOT NULL DEFAULT FALSE,
    ADD CONSTRAINT "Payment_feeAmount_valid" CHECK ("feeAmount" BETWEEN 0 AND 9007199254740991),
    ADD CONSTRAINT "Payment_feeApplied_successful" CHECK (NOT "feeApplied" OR "status" = 'successful');

ALTER TABLE "Transaction"
    ADD COLUMN "feeAmount" BIGINT NOT NULL DEFAULT 0,
    ADD CONSTRAINT "Transaction_feeAmount_valid" CHECK ("feeAmount" BETWEEN 0 AND 9007199254740991);

ALTER TABLE "Partner" DROP COLUMN "collateral", DROP COLUMN "reservedCollateral";
