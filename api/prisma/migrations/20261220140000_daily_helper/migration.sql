-- CreateEnum
CREATE TYPE "WatchDirection" AS ENUM ('AT_OR_ABOVE', 'AT_OR_BELOW');

-- CreateTable
CREATE TABLE "SubscriptionReminder" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "renewalDay" INTEGER NOT NULL,
    "leadDays" INTEGER NOT NULL,
    "subscriptionId" TEXT,
    "claimedAt" TIMESTAMP(3),
    "notifiedPeriod" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SubscriptionReminder_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ExpiryReminder" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "expiresOn" TEXT NOT NULL,
    "leadDays" INTEGER NOT NULL,
    "claimedAt" TIMESTAMP(3),
    "notifiedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ExpiryReminder_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CurrencyWatch" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "currency" TEXT NOT NULL,
    "direction" "WatchDirection" NOT NULL,
    "targetEgp" DECIMAL(14,4) NOT NULL,
    "claimedAt" TIMESTAMP(3),
    "notifiedAt" TIMESTAMP(3),
    "lastQuote" DECIMAL(14,4),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CurrencyWatch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GoldWatch" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "karat" INTEGER NOT NULL,
    "direction" "WatchDirection" NOT NULL,
    "targetEgp" DECIMAL(14,4) NOT NULL,
    "claimedAt" TIMESTAMP(3),
    "notifiedAt" TIMESTAMP(3),
    "lastQuote" DECIMAL(14,4),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "GoldWatch_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "SubscriptionReminder_userId_name_renewalDay_leadDays_key" ON "SubscriptionReminder"("userId", "name", "renewalDay", "leadDays");

-- CreateIndex
CREATE INDEX "SubscriptionReminder_userId_idx" ON "SubscriptionReminder"("userId");

-- CreateIndex
CREATE INDEX "SubscriptionReminder_notifiedPeriod_idx" ON "SubscriptionReminder"("notifiedPeriod");

-- CreateIndex
CREATE UNIQUE INDEX "ExpiryReminder_userId_label_expiresOn_leadDays_key" ON "ExpiryReminder"("userId", "label", "expiresOn", "leadDays");

-- CreateIndex
CREATE INDEX "ExpiryReminder_userId_notifiedAt_expiresOn_idx" ON "ExpiryReminder"("userId", "notifiedAt", "expiresOn");

-- CreateIndex
CREATE UNIQUE INDEX "CurrencyWatch_userId_currency_direction_targetEgp_key" ON "CurrencyWatch"("userId", "currency", "direction", "targetEgp");

-- CreateIndex
CREATE INDEX "CurrencyWatch_userId_notifiedAt_idx" ON "CurrencyWatch"("userId", "notifiedAt");

-- CreateIndex
CREATE UNIQUE INDEX "GoldWatch_userId_karat_direction_targetEgp_key" ON "GoldWatch"("userId", "karat", "direction", "targetEgp");

-- CreateIndex
CREATE INDEX "GoldWatch_userId_notifiedAt_idx" ON "GoldWatch"("userId", "notifiedAt");

-- AddForeignKey
ALTER TABLE "SubscriptionReminder" ADD CONSTRAINT "SubscriptionReminder_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SubscriptionReminder" ADD CONSTRAINT "SubscriptionReminder_subscriptionId_fkey" FOREIGN KEY ("subscriptionId") REFERENCES "Subscription"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExpiryReminder" ADD CONSTRAINT "ExpiryReminder_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CurrencyWatch" ADD CONSTRAINT "CurrencyWatch_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GoldWatch" ADD CONSTRAINT "GoldWatch_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
