import { Prisma } from '@prisma/client';

type Tx = Prisma.TransactionClient;

/**
 * Data purge rules (app-admin only):
 *
 * - Books where the user is the only member (their personal space, or a house
 *   nobody else is in) are deleted entirely.
 * - In houses shared with others, records *about* the user (their claims,
 *   covers, peer loans, payouts, charity gifts, gold, outside loans, goals,
 *   commitments) are deleted together with the wallet entries they created.
 * - Plain house entries the user only *recorded* (a grocery expense, a
 *   repayment they typed in) stay so the family's balances don't shift. On a
 *   full delete they are re-attributed to another member of that house.
 */

function compact(ids: (string | null | undefined)[]): string[] {
  return [...new Set(ids.filter((id): id is string => Boolean(id)))];
}

async function deleteTransactions(tx: Tx, ids: string[]) {
  if (!ids.length) return 0;
  const res = await tx.transaction.deleteMany({ where: { id: { in: ids } } });
  return res.count;
}

/** Deletes one household and every row inside it. */
export async function deleteHouseholdCompletely(tx: Tx, householdId: string) {
  const where = { householdId };

  // Rows that point at transactions / accounts / categories go first.
  await tx.subscription.deleteMany({ where }); // payments + skips cascade
  await tx.outsideLoan.deleteMany({ where }); // collections cascade
  await tx.charityGift.deleteMany({ where });
  await tx.housePayout.deleteMany({ where });
  await tx.houseClaim.deleteMany({ where }); // reimbursements cascade
  await tx.houseCover.deleteMany({ where }); // cover repayments cascade
  await tx.peerLoan.deleteMany({ where }); // loan repayments cascade

  // Repayments recorded into this household's accounts for claims/covers
  // that live elsewhere would block account deletion.
  await tx.reimbursement.deleteMany({ where: { account: { householdId } } });
  await tx.coverRepayment.deleteMany({ where: { account: { householdId } } });
  await tx.outsideLoanCollection.deleteMany({
    where: { account: { householdId } },
  });

  await tx.transaction.deleteMany({ where }); // attachments cascade
  await tx.travel.deleteMany({ where });
  await tx.monthSoftLimit.deleteMany({ where });
  await tx.savingsGoal.deleteMany({ where });
  await tx.goldHolding.deleteMany({ where });
  await tx.charityType.deleteMany({ where });

  await tx.category.updateMany({ where, data: { parentId: null } });
  await tx.category.deleteMany({ where });
  await tx.account.deleteMany({ where });
  await tx.membership.deleteMany({ where });
  await tx.household.delete({ where: { id: householdId } });
}

/** Households where `userId` is the only member. */
async function soloHouseholdIds(tx: Tx, userId: string): Promise<string[]> {
  const mine = await tx.membership.findMany({
    where: { userId },
    select: {
      householdId: true,
      household: { select: { _count: { select: { memberships: true } } } },
    },
  });
  return mine
    .filter((m) => m.household._count.memberships <= 1)
    .map((m) => m.householdId);
}

/**
 * Removes records that are about the user inside shared houses, plus the
 * wallet entries they created (on both sides).
 */
async function deleteSubjectRecords(tx: Tx, userId: string) {
  const loans = await tx.peerLoan.findMany({
    where: { OR: [{ fromUserId: userId }, { toUserId: userId }] },
    select: {
      id: true,
      fromPersonalTxId: true,
      toPersonalTxId: true,
      repayments: {
        select: { fromPersonalTxId: true, toPersonalTxId: true },
      },
    },
  });
  const claims = await tx.houseClaim.findMany({
    where: { memberId: userId },
    select: {
      id: true,
      personalTxId: true,
      reimbursements: {
        select: { transactionId: true, personalTxId: true },
      },
    },
  });
  const covers = await tx.houseCover.findMany({
    where: { memberId: userId },
    select: {
      id: true,
      houseTxId: true,
      repayments: { select: { houseTxId: true, personalTxId: true } },
    },
  });
  const gifts = await tx.charityGift.findMany({
    where: { memberId: userId },
    select: { id: true, personalTxId: true, houseTxId: true },
  });
  const payouts = await tx.housePayout.findMany({
    where: { toUserId: userId },
    select: { id: true, houseTxId: true, personalTxId: true },
  });
  const outside = await tx.outsideLoan.findMany({
    where: { userId },
    select: {
      id: true,
      lendTxId: true,
      collections: { select: { collectTxId: true } },
    },
  });
  const subs = await tx.subscription.findMany({
    where: { userId },
    select: { id: true },
  });

  const linkedTxIds = compact([
    ...loans.flatMap((l) => [
      l.fromPersonalTxId,
      l.toPersonalTxId,
      ...l.repayments.flatMap((r) => [r.fromPersonalTxId, r.toPersonalTxId]),
    ]),
    ...claims.flatMap((c) => [
      c.personalTxId,
      ...c.reimbursements.flatMap((r) => [r.transactionId, r.personalTxId]),
    ]),
    ...covers.flatMap((c) => [
      c.houseTxId,
      ...c.repayments.flatMap((r) => [r.houseTxId, r.personalTxId]),
    ]),
    ...gifts.flatMap((g) => [g.personalTxId, g.houseTxId]),
    ...payouts.flatMap((p) => [p.houseTxId, p.personalTxId]),
    ...outside.flatMap((o) => [
      o.lendTxId,
      ...o.collections.map((c) => c.collectTxId),
    ]),
  ]);

  // Parents first: these rows hold the FKs to the linked wallet entries.
  await tx.subscription.deleteMany({
    where: { id: { in: subs.map((s) => s.id) } },
  });
  await tx.outsideLoan.deleteMany({
    where: { id: { in: outside.map((o) => o.id) } },
  });
  await tx.peerLoan.deleteMany({
    where: { id: { in: loans.map((l) => l.id) } },
  });
  await tx.houseClaim.deleteMany({
    where: { id: { in: claims.map((c) => c.id) } },
  });
  await tx.houseCover.deleteMany({
    where: { id: { in: covers.map((c) => c.id) } },
  });
  await tx.charityGift.deleteMany({
    where: { id: { in: gifts.map((g) => g.id) } },
  });
  await tx.housePayout.deleteMany({
    where: { id: { in: payouts.map((p) => p.id) } },
  });
  await tx.goldHolding.deleteMany({ where: { userId } });
  await tx.savingsGoal.deleteMany({ where: { userId } });

  return deleteTransactions(tx, linkedTxIds);
}

/** Pick who inherits "recorded by" on rows left in a shared house. */
async function heirFor(
  tx: Tx,
  householdId: string,
  leavingUserId: string,
  fallbackUserId: string,
): Promise<string> {
  const heir = await tx.membership.findFirst({
    where: { householdId, userId: { not: leavingUserId } },
    orderBy: [{ role: 'asc' }, { createdAt: 'asc' }], // ADMIN sorts first
    select: { userId: true },
  });
  return heir?.userId ?? fallbackUserId;
}

/** Re-attributes rows the user merely recorded inside shared houses. */
async function reattributeRecorded(
  tx: Tx,
  userId: string,
  fallbackUserId: string,
) {
  await tx.peerLoan.updateMany({
    where: { recordedByUserId: userId },
    data: { recordedByUserId: null },
  });

  const households = await tx.household.findMany({
    where: {
      OR: [
        { txs: { some: { userId } } },
        { payouts: { some: { recordedByUserId: userId } } },
        {
          loans: {
            some: { repayments: { some: { recordedByUserId: userId } } },
          },
        },
        {
          claims: {
            some: { reimbursements: { some: { recordedByUserId: userId } } },
          },
        },
        {
          covers: {
            some: { repayments: { some: { recordedByUserId: userId } } },
          },
        },
      ],
    },
    select: { id: true },
  });

  for (const { id: householdId } of households) {
    const heir = await heirFor(tx, householdId, userId, fallbackUserId);
    const data = { recordedByUserId: heir };
    await tx.transaction.updateMany({
      where: { householdId, userId },
      data: { userId: heir },
    });
    await tx.housePayout.updateMany({
      where: { householdId, recordedByUserId: userId },
      data,
    });
    await tx.loanRepayment.updateMany({
      where: { recordedByUserId: userId, loan: { householdId } },
      data,
    });
    await tx.reimbursement.updateMany({
      where: { recordedByUserId: userId, claim: { householdId } },
      data,
    });
    await tx.coverRepayment.updateMany({
      where: { recordedByUserId: userId, cover: { householdId } },
      data,
    });
  }
}

export type PurgeResult = {
  householdsDeleted: number;
  linkedEntriesDeleted: number;
};

/**
 * Clears everything the user owns. Their login stays; the caller decides
 * whether to re-seed a fresh personal space or delete the user row.
 */
export async function purgeUserData(
  tx: Tx,
  userId: string,
): Promise<PurgeResult> {
  const solo = await soloHouseholdIds(tx, userId);
  const linkedEntriesDeleted = await deleteSubjectRecords(tx, userId);
  for (const householdId of solo) {
    await deleteHouseholdCompletely(tx, householdId);
  }
  await tx.pushDeliveryLog.deleteMany({ where: { userId } });
  await tx.subscriptionReminder.deleteMany({ where: { userId } });
  await tx.expiryReminder.deleteMany({ where: { userId } });
  await tx.currencyWatch.deleteMany({ where: { userId } });
  await tx.goldWatch.deleteMany({ where: { userId } });
  await tx.widgetToken.deleteMany({ where: { userId } });
  return { householdsDeleted: solo.length, linkedEntriesDeleted };
}

/** Full account removal: purge, hand off shared rows, then drop the user. */
export async function deleteUserCompletely(
  tx: Tx,
  userId: string,
  actingAdminId: string,
): Promise<PurgeResult> {
  const result = await purgeUserData(tx, userId);
  await reattributeRecorded(tx, userId, actingAdminId);
  await tx.user.delete({ where: { id: userId } }); // memberships, push cascade
  return result;
}
