-- AlterTable
ALTER TABLE "SubscriptionReminder" ADD COLUMN "firstRenewsOn" TEXT NOT NULL DEFAULT '1970-01-01';

-- Existing rows keep a safe floor; new writes always store the chosen date.
ALTER TABLE "SubscriptionReminder" ALTER COLUMN "firstRenewsOn" DROP DEFAULT;
