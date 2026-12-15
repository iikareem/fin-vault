-- DropIndex
DROP INDEX IF EXISTS "TransactionAttachment_transactionId_key";

-- CreateIndex
CREATE INDEX "TransactionAttachment_transactionId_idx" ON "TransactionAttachment"("transactionId");
