"use client";

import { FormEvent, Suspense, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { api, apiForm, money, parseAmount, todayISO, yesterdayISO } from "@/lib/api";
import { BottomNav } from "@/components/BottomNav";
import { PageShell } from "@/components/PageShell";
import { useI18n } from "@/components/I18nProvider";
import { useBooks } from "@/components/BooksProvider";
import { householdPath, type Space } from "@/lib/space";
import { CategoryPicker } from "@/components/CategoryPicker";
import { DateField } from "@/components/DateField";
import {
  AttachmentField,
  type PendingAttachment,
} from "@/components/AttachmentField";
import { Money } from "@/components/Money";
import { ItemDate } from "@/components/ItemDate";
import {
  isCashWallet,
  isCurrentWallet,
  isSavingsWallet,
  sortCashWallets,
} from "@/lib/wallets";
import {
  HIDDEN_EXPENSE_CATEGORIES,
  HIDDEN_INCOME_CATEGORIES,
} from "@/lib/category-visibility";
import { categoryLabel, personLabel } from "@/lib/i18n";
import {
  enqueueTransaction,
  isLikelyOffline,
  isOfflineNetworkError,
  loadAddSnapshot,
  saveAddSnapshot,
} from "@/lib/offline-queue";
import { offlineAwareReplace } from "@/lib/offline-nav";
import { setNavFlash } from "@/components/Toast";

type Account = { id: string; name: string; type?: string; balance?: number };
type Category = {
  id: string;
  name: string;
  nameAr?: string | null;
  kind: "EXPENSE" | "INCOME" | "PEER";
  parentId?: string | null;
  color?: string | null;
};
type Person = { id: string; name: string; nameAr?: string | null };
type WalletKind = "EXPENSE" | "INCOME" | "GIVE";

const RECENT_CATS_KEY = "fb_recent_cats";
const LAST_WALLET_KEY = "fb_last_wallet";

function recentCatsKey(householdId: string) {
  return `${RECENT_CATS_KEY}:${householdId}`;
}

function lastWalletKey(householdId: string) {
  return `${LAST_WALLET_KEY}:${householdId}`;
}

function readRecentCategoryIds(householdId: string): string[] {
  try {
    const raw = localStorage.getItem(recentCatsKey(householdId));
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed)
      ? parsed.filter((id): id is string => typeof id === "string")
      : [];
  } catch {
    return [];
  }
}

function pushRecentCategory(householdId: string, categoryId: string) {
  const prev = readRecentCategoryIds(householdId).filter(
    (id) => id !== categoryId,
  );
  const next = [categoryId, ...prev].slice(0, 5);
  localStorage.setItem(recentCatsKey(householdId), JSON.stringify(next));
}

function writeLastWalletId(householdId: string, accountId: string) {
  localStorage.setItem(lastWalletKey(householdId), accountId);
}

function AddForm() {
  const router = useRouter();
  const search = useSearchParams();
  const { t, locale } = useI18n();
  const { active, preferredCurrency, defaultAddType, skipAddConfirm } =
    useBooks();
  const [space, setSpace] = useState<Space | null>(null);
  const [mode, setMode] = useState<
    "wallet" | "claim" | "cover" | "transfer" | "withdraw"
  >("wallet");
  const [type, setType] = useState<WalletKind>("EXPENSE");
  const [amount, setAmount] = useState("");
  const [currentAmt, setCurrentAmt] = useState("");
  const [savingsAmt, setSavingsAmt] = useState("");
  const [accountId, setAccountId] = useState("");
  const [toAccountId, setToAccountId] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [toUserId, setToUserId] = useState("");
  const [occurredOn, setOccurredOn] = useState(todayISO());
  const [note, setNote] = useState("");
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [people, setPeople] = useState<Person[]>([]);
  const [recentCategoryIds, setRecentCategoryIds] = useState<string[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [trackOnly, setTrackOnly] = useState(false);
  /** Opt-in: move shortfall from Savings in the same withdraw save. Off until the user checks it. */
  const [withdrawUseSavings, setWithdrawUseSavings] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [usingOfflineData, setUsingOfflineData] = useState(false);
  const [pendingAttachments, setPendingAttachments] = useState<
    PendingAttachment[]
  >([]);

  const houseAdmin = space?.kind === "HOUSE" && space.role === "ADMIN";
  const personalBooks = space?.kind === "PERSONAL";
  const giveMode = mode === "wallet" && type === "GIVE";
  const coverMode = mode === "cover";
  const claimMode = mode === "claim";
  const transferMode = mode === "transfer";
  const withdrawMode = mode === "withdraw";
  const personalPaid =
    personalBooks && mode === "wallet" && type === "EXPENSE";

  useEffect(() => {
    if (!active) return;
    setSpace(active);
    const isHouseMember = active.kind === "HOUSE" && active.role === "MEMBER";
    const wantClaim = search.get("mode") === "claim";
    const wantCover = search.get("mode") === "cover";
    const wantTransfer = search.get("mode") === "transfer";
    const wantWithdraw = search.get("mode") === "withdraw";
    const wantType = (search.get("type") || "").toLowerCase();
    if (isLikelyOffline()) {
      // Offline contract: wallet spend only.
      setMode("wallet");
      setType("EXPENSE");
    } else if (isHouseMember || wantClaim) {
      setMode("claim");
      setType("EXPENSE");
    } else if (wantCover && active.role === "ADMIN") {
      setMode("cover");
      setType("EXPENSE");
    } else if (wantTransfer && active.kind === "PERSONAL") {
      setMode("transfer");
      setType("EXPENSE");
    } else if (wantWithdraw && active.kind === "PERSONAL") {
      setMode("withdraw");
      setType("EXPENSE");
    } else {
      setMode("wallet");
      if (search.get("mode") === "give" && !isHouseMember) {
        setType("GIVE");
      } else if (wantType === "income" || wantType === "salary") {
        setType("INCOME");
      } else if (wantType === "expense" || wantType === "spend") {
        setType("EXPENSE");
      } else {
        setType(defaultAddType);
      }
    }
    setUsingOfflineData(false);
    const applyAccountsAndCategories = (
      a: Account[],
      c: Category[],
      offline: boolean,
    ) => {
      setAccounts(a);
      setCategories(c);
      setUsingOfflineData(offline);
      const current = a.find(isCurrentWallet) ?? a[0];
      const savings = a.find(isSavingsWallet);
      const walletByKey = (key: string | null) => {
        if (key === "savings") return savings ?? null;
        if (key === "current") return current ?? null;
        return null;
      };
      const fromWanted = walletByKey(search.get("from"));
      const toWanted = walletByKey(search.get("to"));
      if (wantTransfer && active.kind === "PERSONAL") {
        const fromAcc: Account | undefined = fromWanted ?? current ?? a[0];
        let toAcc: Account | null = toWanted ?? savings ?? a[1] ?? null;
        if (toAcc && fromAcc && toAcc.id === fromAcc.id) {
          toAcc = a.find((x) => x.id !== fromAcc.id) ?? null;
        }
        if (fromAcc) setAccountId(fromAcc.id);
        if (toAcc) setToAccountId(toAcc.id);
      } else {
        // Personal spend defaults to Current (not last-used wallet).
        const fromQuery = walletByKey(search.get("from"));
        if (fromQuery) setAccountId(fromQuery.id);
        else if (current) setAccountId(current.id);
        if (savings) setToAccountId(savings.id);
        else if (a[1]) setToAccountId(a[1].id);
        setTrackOnly(false);
      }
      if (active.kind === "PERSONAL") {
        setRecentCategoryIds(readRecentCategoryIds(active.householdId));
      } else {
        setRecentCategoryIds([]);
      }
    };

    const jobs: Promise<unknown>[] = [
      api<Account[]>(householdPath(active.householdId, "/accounts")),
      api<Category[]>(householdPath(active.householdId, "/categories")),
    ];
    if (active.kind === "HOUSE") {
      jobs.push(api<Person[]>(householdPath(active.householdId, "/users")));
    }
    Promise.all(jobs)
      .then((result) => {
        const a = sortCashWallets(
          (result[0] as Account[]).filter(isCashWallet),
        );
        const c = result[1] as Category[];
        applyAccountsAndCategories(a, c, false);
        void saveAddSnapshot(active.householdId, a, c);
        if (active.kind === "HOUSE") {
          const users = result[2] as Person[];
          setPeople(users);
          if (users[0]) setToUserId(users[0].id);
        }
      })
      .catch(async (e) => {
        if (!isOfflineNetworkError(e) && !isLikelyOffline()) {
          setError(e instanceof Error ? e.message : String(e));
          return;
        }
        const snapshot = await loadAddSnapshot(active.householdId);
        if (!snapshot) {
          setError(e instanceof Error ? e.message : String(e));
          return;
        }
        const a = sortCashWallets(
          (snapshot.accounts as Account[]).filter(isCashWallet),
        );
        applyAccountsAndCategories(a, snapshot.categories as Category[], true);
      });
  }, [active?.householdId, active?.kind, active?.role, search, defaultAddType]);

  const expenseCats = useMemo(
    () =>
      categories.filter(
        (c) => c.kind === "EXPENSE" && !HIDDEN_EXPENSE_CATEGORIES.has(c.name),
      ),
    [categories],
  );
  const walletCats = useMemo(
    () =>
      categories.filter(
        (c) =>
          c.kind === type &&
          !(type === "EXPENSE" && HIDDEN_EXPENSE_CATEGORIES.has(c.name)) &&
          !(type === "INCOME" && HIDDEN_INCOME_CATEGORIES.has(c.name)),
      ),
    [categories, type],
  );

  const recentCats = useMemo(() => {
    const list =
      mode === "claim" || mode === "cover" ? expenseCats : walletCats;
    const byId = new Map(list.map((c) => [c.id, c]));
    return recentCategoryIds
      .map((id) => byId.get(id))
      .filter((c): c is Category => Boolean(c))
      .slice(0, 5);
  }, [recentCategoryIds, expenseCats, walletCats, mode]);

  useEffect(() => {
    if (transferMode || withdrawMode) return;
    const list =
      mode === "claim" || mode === "cover" ? expenseCats : walletCats;
    if (!list.length) return;
    const recentPick = recentCategoryIds
      .map((id) => list.find((c) => c.id === id))
      .find(Boolean);
    const preferred =
      type === "INCOME" && mode === "wallet"
        ? "Salary"
        : personalBooks
          ? "Dining & cafés"
          : "Home food";
    const pick =
      recentPick ??
      list.find((c) => c.name === preferred) ??
      list.find((c) => c.name === "Consumables") ??
      list[0];
    if (pick) setCategoryId(pick.id);
  }, [
    mode,
    type,
    expenseCats,
    walletCats,
    transferMode,
    withdrawMode,
    personalBooks,
    recentCategoryIds,
  ]);

  function withdrawShortfallFor(value: number) {
    const current = accounts.find(isCurrentWallet);
    // Keep negative Current in the math — need enough from Savings to cover the hole + withdraw.
    const currentBal = current?.balance ?? 0;
    return Math.max(0, Math.round((value - currentBal) * 100) / 100);
  }

  function validateBeforeSave(): boolean {
    setError("");
    if (transferMode) {
      const value = parseAmount(amount);
      if (!accountId || !toAccountId || !(value > 0)) {
        setError(t("amountHint"));
        return false;
      }
      const from = accounts.find((a) => a.id === accountId);
      const fromBal = from?.balance ?? 0;
      if (value > fromBal + 0.001) {
        setError(t("transferNotEnough"));
        return false;
      }
      return true;
    }
    if (withdrawMode) {
      const value = parseAmount(amount);
      if (!(value > 0)) {
        setError(t("amountHint"));
        return false;
      }
      const current = accounts.find(isCurrentWallet);
      const savings = accounts.find(isSavingsWallet);
      const currentBal = current?.balance ?? 0;
      if (value <= currentBal + 0.001) return true;
      const shortfall = withdrawShortfallFor(value);
      const savingsBal = savings?.balance ?? 0;
      if (withdrawUseSavings && shortfall > 0 && shortfall <= savingsBal + 0.001) {
        return true;
      }
      if (withdrawUseSavings && shortfall > savingsBal + 0.001) {
        setError(t("cashWithdrawNeedMoreSavings"));
        return false;
      }
      setError(t("cashWithdrawNotEnough"));
      return false;
    }
    if (type === "INCOME" && !claimMode && !coverMode) {
      const intoCurrent = parseAmount(currentAmt);
      const intoSavings = parseAmount(savingsAmt);
      if (intoCurrent <= 0 && intoSavings <= 0) {
        setError(t("amountHint"));
        return false;
      }
      return true;
    }
    if (!(parseAmount(amount) > 0)) {
      setError(t("amountHint"));
      return false;
    }
    return true;
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!space) return;
    if (!validateBeforeSave()) return;
    if (skipAddConfirm) {
      void confirmSave();
      return;
    }
    setConfirmOpen(true);
  }

  async function confirmSave() {
    if (!space) return;
    setBusy(true);
    setError("");

    const finishOfflineSave = () => {
      setNavFlash("savedOffline");
      setConfirmOpen(false);
      offlineAwareReplace("/");
    };

    const canQueueOffline =
      mode === "wallet" &&
      (type === "EXPENSE" || (personalPaid && trackOnly));

    if (
      isLikelyOffline() &&
      !(mode === "wallet" && type === "EXPENSE")
    ) {
      setError(t("offlineSpendOnly"));
      setBusy(false);
      return;
    }

    const postOrQueue = async (path: string, body: unknown) => {
      if (isLikelyOffline()) {
        if (!canQueueOffline) {
          throw new Error(t("offlineSpendOnly"));
        }
        await enqueueTransaction(path, body);
        return { status: "queued" as const, id: null as string | null };
      }
      try {
        const created = await api<{ id: string }>(path, {
          method: "POST",
          body: JSON.stringify(body),
        });
        return { status: "sent" as const, id: created.id };
      } catch (error) {
        if (isOfflineNetworkError(error) && canQueueOffline) {
          await enqueueTransaction(path, body);
          return { status: "queued" as const, id: null as string | null };
        }
        throw error;
      }
    };

    const uploadAttachmentsFor = async (txId: string | null) => {
      if (!txId || pendingAttachments.length === 0) return;
      let failed = false;
      for (const item of pendingAttachments) {
        const form = new FormData();
        form.append("file", item.file);
        try {
          await apiForm(
            householdPath(
              space.householdId,
              `/transactions/${txId}/attachments`,
            ),
            form,
          );
        } catch {
          failed = true;
        }
      }
      if (failed) setNavFlash("attachmentUploadFailed");
    };

    try {
      if (transferMode) {
        const value = parseAmount(amount);
        await api(householdPath(space.householdId, "/accounts/transfer"), {
          method: "POST",
          body: JSON.stringify({
            fromAccountId: accountId,
            toAccountId: toAccountId,
            amount: value,
            occurredOn,
            note,
          }),
        });
        setNavFlash("transferSaved");
      } else if (withdrawMode) {
        const value = parseAmount(amount);
        const current = accounts.find(isCurrentWallet);
        const savings = accounts.find(isSavingsWallet);
        const shortfall = withdrawShortfallFor(value);
        const toppedUp =
          withdrawUseSavings &&
          shortfall > 0.001 &&
          !!current &&
          !!savings;
        if (toppedUp) {
          await api(householdPath(space.householdId, "/accounts/transfer"), {
            method: "POST",
            body: JSON.stringify({
              fromAccountId: savings.id,
              toAccountId: current.id,
              amount: shortfall,
              occurredOn,
              note: note.trim() || undefined,
            }),
          });
        }
        await api(
          householdPath(space.householdId, "/accounts/cash-withdraw"),
          {
            method: "POST",
            body: JSON.stringify({
              amount: value,
              occurredOn,
              note,
            }),
          },
        );
        setNavFlash(
          toppedUp ? "cashWithdrawWithTransferSaved" : "cashWithdrawSaved",
        );
      } else if (mode === "claim") {
        await api(householdPath(space.householdId, "/claims"), {
          method: "POST",
          body: JSON.stringify({
            categoryId,
            amount: parseAmount(amount),
            occurredOn,
            note,
          }),
        });
        setNavFlash("claimSaved");
      } else if (mode === "cover") {
        await api(householdPath(space.householdId, "/covers"), {
          method: "POST",
          body: JSON.stringify({
            toUserId,
            categoryId,
            accountId,
            amount: parseAmount(amount),
            occurredOn,
            note,
          }),
        });
        setNavFlash("housePaidForSaved");
      } else if (type === "GIVE") {
        await api(householdPath(space.householdId, "/payouts"), {
          method: "POST",
          body: JSON.stringify({
            toUserId,
            accountId,
            amount: parseAmount(amount),
            occurredOn,
            note,
            kind: "Allowance",
          }),
        });
      } else if (type === "INCOME") {
        const current = accounts.find(isCurrentWallet);
        const savings = accounts.find(isSavingsWallet);
        const intoCurrent = parseAmount(currentAmt);
        const intoSavings = parseAmount(savingsAmt);
        const txPath = householdPath(space.householdId, "/transactions");
        const payloads: unknown[] = [];
        if (current && intoCurrent > 0) {
          payloads.push({
            type: "INCOME",
            amount: intoCurrent,
            accountId: current.id,
            categoryId,
            occurredOn,
            note,
          });
        }
        if (savings && intoSavings > 0) {
          payloads.push({
            type: "INCOME",
            amount: intoSavings,
            accountId: savings.id,
            categoryId,
            occurredOn,
            note,
          });
        }
        if (payloads.length === 0) {
          setError(t("amountHint"));
          setBusy(false);
          return;
        }
        let firstId: string | null = null;
        for (const body of payloads) {
          const created = await api<{ id: string }>(txPath, {
            method: "POST",
            body: JSON.stringify(body),
          });
          if (!firstId) firstId = created.id;
        }
        await uploadAttachmentsFor(firstId);
        if (personalBooks && typeof window !== "undefined") {
          pushRecentCategory(space.householdId, categoryId);
        }
      } else {
        const txPath = householdPath(space.householdId, "/transactions");
        const body = {
          type: personalPaid && trackOnly ? "TRACK" : type,
          amount: parseAmount(amount),
          ...(personalPaid && trackOnly ? {} : { accountId }),
          categoryId,
          occurredOn,
          note,
        };
        const result = await postOrQueue(txPath, body);
        if (personalBooks && typeof window !== "undefined") {
          pushRecentCategory(space.householdId, categoryId);
          if (!(personalPaid && trackOnly) && accountId) {
            writeLastWalletId(space.householdId, accountId);
          }
        }
        if (result.status === "queued") {
          finishOfflineSave();
          return;
        }
        await uploadAttachmentsFor(result.id);
      }
      setConfirmOpen(false);
      router.replace("/");
    } catch (e) {
      const msg = e instanceof Error ? e.message : "";
      if (msg === t("offlineSpendOnly")) {
        setError(t("offlineSpendOnly"));
      } else if (msg === "Not enough money in current") {
        setError(t("cashWithdrawNotEnough"));
      } else if (msg === "Not enough money in that wallet") {
        setError(t("transferNotEnough"));
      } else {
        setError(t("couldNotSave"));
      }
    } finally {
      setBusy(false);
    }
  }

  const today = todayISO();
  const yesterday = yesterdayISO();
  const currentWallet = accounts.find(isCurrentWallet);
  const savingsWallet = accounts.find(isSavingsWallet);
  const paidFromCurrent =
    personalPaid && !trackOnly && !!currentWallet && accountId === currentWallet.id;
  const paidFromSavings =
    personalPaid && !trackOnly && !!savingsWallet && accountId === savingsWallet.id;
  const modeHint = withdrawMode
    ? t("cashWithdrawHint")
    : transferMode
      ? t("transferWalletsHint")
      : coverMode
        ? t("housePaidForHint")
        : claimMode
          ? t("paidFromMyMoneyHint")
          : type === "GIVE"
            ? t("giveFromHouseHint")
            : type === "INCOME"
              ? t("moneyInHint")
              : t("paidHint");

  function setPaidFrom(source: "current" | "savings" | "track") {
    if (source === "track") {
      setTrackOnly(true);
      return;
    }
    setTrackOnly(false);
    const wallet = source === "savings" ? savingsWallet : currentWallet;
    if (!wallet) return;
    setAccountId(wallet.id);
    if (space) writeLastWalletId(space.householdId, wallet.id);
  }

  const modeChip = (active: boolean) =>
    `chip min-w-0 gap-1.5 !rounded-control text-body-sm ${active ? "chip-active" : ""}`;

  const selectedCategory = categories.find((c) => c.id === categoryId);
  const selectedPerson = people.find((p) => p.id === toUserId);
  const fromWallet = accounts.find((a) => a.id === accountId);
  const toWallet = accounts.find((a) => a.id === toAccountId);
  const fromBal = fromWallet?.balance ?? 0;
  const toBal = toWallet?.balance ?? 0;
  const transferValue = parseAmount(amount);
  const transferOver =
    transferMode && transferValue > 0 && transferValue > fromBal + 0.001;
  const afterFrom = fromBal - transferValue;
  const afterTo = toBal + transferValue;
  const withdrawCurrentBal = currentWallet?.balance ?? 0;
  const withdrawSavingsBal = savingsWallet?.balance ?? 0;
  const withdrawOver =
    withdrawMode &&
    transferValue > 0 &&
    transferValue > withdrawCurrentBal + 0.001;
  const withdrawShortfall =
    withdrawMode && transferValue > 0
      ? Math.max(
          0,
          Math.round((transferValue - withdrawCurrentBal) * 100) / 100,
        )
      : 0;
  const withdrawCanCoverFromSavings =
    withdrawShortfall > 0.001 &&
    withdrawShortfall <= withdrawSavingsBal + 0.001;
  const withdrawNeedsTransfer =
    withdrawMode &&
    withdrawSavingsBal > 0.001 &&
    (withdrawOver || withdrawCurrentBal <= 0.001);
  const withdrawSaveBlocked =
    withdrawMode &&
    transferValue > 0 &&
    transferValue > withdrawCurrentBal + 0.001 &&
    !(withdrawUseSavings && withdrawCanCoverFromSavings);
  const intoCurrent = parseAmount(currentAmt);
  const intoSavings = parseAmount(savingsAmt);
  const confirmAmount = transferMode || withdrawMode || type !== "INCOME" || claimMode || coverMode
    ? parseAmount(amount)
    : intoCurrent + intoSavings;

  function walletLabel(a: Account | undefined) {
    if (!a) return "";
    return isSavingsWallet(a) ? t("savingsWallet") : t("currentWallet");
  }

  function walletIcon(a: Account | undefined) {
    if (!a) return "";
    return isSavingsWallet(a) ? "💰" : "💵";
  }

  function walletToneBox(a: Account | undefined, role: "from" | "to") {
    const savings = a && isSavingsWallet(a);
    const strong = role === "from";
    if (savings) {
      return strong
        ? "bg-warn-soft text-fg ring-2 ring-[color-mix(in_srgb,var(--warn)_55%,transparent)]"
        : "bg-warn-soft/60 text-fg ring-1 ring-[color-mix(in_srgb,var(--warn)_25%,transparent)]";
    }
    return strong
      ? "bg-pos-soft text-fg ring-2 ring-[color-mix(in_srgb,var(--pos)_55%,transparent)]"
      : "bg-pos-soft/60 text-fg ring-1 ring-[color-mix(in_srgb,var(--pos)_25%,transparent)]";
  }

  function swapTransferDirection() {
    setAccountId(toAccountId);
    setToAccountId(accountId);
  }

  const showWalletHighlight =
    personalPaid ||
    (!claimMode &&
      !transferMode &&
      !withdrawMode &&
      type !== "INCOME" &&
      !!fromWallet) ||
    coverMode ||
    giveMode;
  const walletTone = personalPaid && trackOnly
    ? "track"
    : fromWallet && isSavingsWallet(fromWallet)
      ? "savings"
      : fromWallet && isCurrentWallet(fromWallet)
        ? "current"
        : "muted";
  const walletToneClass =
    walletTone === "savings"
      ? "bg-warn-soft text-fg ring-[color-mix(in_srgb,var(--warn)_30%,transparent)]"
      : walletTone === "current"
        ? "bg-pos-soft text-fg ring-[color-mix(in_srgb,var(--pos)_30%,transparent)]"
        : walletTone === "track"
          ? "bg-panel text-fg ring-[var(--input-border)]"
          : "bg-[var(--panel-soft)] text-[var(--foreground)] ring-[var(--input-border)]";

  return (
    <PageShell>
      <h1 className="text-2xl font-extrabold tracking-tight">➕ {t("navAdd")}</h1>
      <p className="mt-1 text-body-sm text-muted">{t("whatHappened")}</p>

      {houseAdmin ? (
        <div className="mt-4 grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => {
              setMode("wallet");
              setType("EXPENSE");
              setTrackOnly(false);
            }}
            className={modeChip(!claimMode && !coverMode && type === "EXPENSE")}
          >
            🧾 {t("paid")}
          </button>
          <button
            type="button"
            onClick={() => {
              setMode("wallet");
              setType("INCOME");
              setTrackOnly(false);
            }}
            className={modeChip(!claimMode && !coverMode && type === "INCOME")}
          >
            📈 {t("moneyIn")}
          </button>
          <button
            type="button"
            onClick={() => {
              setMode("wallet");
              setType("GIVE");
              setTrackOnly(false);
            }}
            className={modeChip(!claimMode && !coverMode && type === "GIVE")}
          >
            💵 {t("giveFromHouse")}
          </button>
          <button
            type="button"
            onClick={() => {
              setMode("cover");
              setTrackOnly(false);
            }}
            className={modeChip(coverMode)}
          >
            🏠 {t("housePaidForTitle")}
          </button>
          <button
            type="button"
            onClick={() => {
              setMode("claim");
              setTrackOnly(false);
            }}
            className={modeChip(claimMode)}
          >
            👛 {t("paidFromMyMoneyTitle")}
          </button>
        </div>
      ) : claimMode ? null : (
        <div className="mt-4 grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => {
              setMode("wallet");
              setType("EXPENSE");
            }}
            className={modeChip(
              !transferMode && !withdrawMode && type === "EXPENSE",
            )}
          >
            🧾 {t("paid")}
          </button>
          <button
            type="button"
            onClick={() => {
              setMode("wallet");
              setType("INCOME");
              setTrackOnly(false);
            }}
            className={modeChip(
              !transferMode && !withdrawMode && type === "INCOME",
            )}
          >
            📈 {t("moneyIn")}
          </button>
          {personalBooks ? (
            <>
              <button
                type="button"
                onClick={() => {
                  setMode("transfer");
                  setTrackOnly(false);
                  const current = accounts.find(isCurrentWallet) ?? accounts[0];
                  const savings = accounts.find(isSavingsWallet);
                  if (current) setAccountId(current.id);
                  if (savings && savings.id !== current?.id) {
                    setToAccountId(savings.id);
                  } else {
                    const other = accounts.find((x) => x.id !== current?.id);
                    if (other) setToAccountId(other.id);
                  }
                }}
                className={modeChip(transferMode)}
              >
                🔁 {t("transferWallets")}
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode("withdraw");
                  setTrackOnly(false);
                }}
                className={modeChip(withdrawMode)}
              >
                💵 {t("cashWithdraw")}
              </button>
            </>
          ) : null}
        </div>
      )}
      <p className="mt-2.5 text-body-sm leading-snug text-muted">{modeHint}</p>

      <form onSubmit={onSubmit} className="mt-4 space-y-3.5">
        {transferMode ? (
          <section className="surface space-y-3 rounded-card p-4">
            <div className="space-y-2">
              <div
                className={`rounded-control px-3.5 py-3 ${walletToneBox(fromWallet, "from")}`}
              >
                <p className="text-caption font-medium opacity-75">
                  {t("transferFrom")}
                </p>
                <div className="mt-1 flex items-end justify-between gap-3">
                  <p className="text-base font-bold leading-snug">
                    {walletIcon(fromWallet)} {walletLabel(fromWallet)}
                  </p>
                  <p className="text-lg font-bold tabular-nums leading-none">
                    <Money
                      amount={fromBal}
                      currency={preferredCurrency}
                      locale={locale}
                    />
                  </p>
                </div>
              </div>

              <div className="flex justify-center">
                <button
                  type="button"
                  onClick={swapTransferDirection}
                  disabled={!accountId || !toAccountId}
                  className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-[var(--surface-bg)] text-lg font-semibold shadow-sm text-[var(--foreground)] ring-1 ring-[var(--input-border)] transition hover:opacity-90 active:scale-95 disabled:opacity-40"
                  aria-label={t("transferSwap")}
                >
                  ⇅
                </button>
              </div>

              <div
                className={`rounded-control px-3.5 py-3 ${walletToneBox(toWallet, "to")}`}
              >
                <p className="text-caption font-medium opacity-75">
                  {t("transferTo")}
                </p>
                <div className="mt-1 flex items-end justify-between gap-3">
                  <p className="text-base font-bold leading-snug">
                    {walletIcon(toWallet)} {walletLabel(toWallet)}
                  </p>
                  <p className="text-lg font-bold tabular-nums leading-none">
                    <Money
                      amount={toBal}
                      currency={preferredCurrency}
                      locale={locale}
                    />
                  </p>
                </div>
              </div>
            </div>

            <label className="block">
              <span className="mb-1.5 block text-caption font-semibold text-muted">
                {t("amount")}
              </span>
              <input
                inputMode="decimal"
                dir="ltr"
                className="amount-input field !rounded-card !py-4 !text-center !text-4xl !font-extrabold !tracking-tight"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder={t("payBackAmount")}
                required
                autoFocus
              />
              <p
                className={`mt-1.5 text-xs font-medium ${
                  transferOver
                    ? "text-neg"
                    : "text-muted"
                }`}
              >
                {transferOver
                  ? t("transferNotEnough")
                  : t("transferAvailable", {
                      amount: money(fromBal, preferredCurrency, locale),
                    })}
              </p>
            </label>

            {transferValue > 0 && !transferOver ? (
              <div className="rounded-control bg-panel px-3.5 py-3 ring-1 ring-[var(--input-border)]">
                <p className="text-caption font-medium text-muted">
                  {t("transferAfterMove")}
                </p>
                <div className="mt-2 space-y-2">
                  <div className="flex items-center justify-between gap-3 text-sm">
                    <span className="font-semibold">
                      {walletIcon(fromWallet)} {walletLabel(fromWallet)}
                    </span>
                    <span className="tabular-nums text-[var(--muted)]">
                      <Money
                        amount={fromBal}
                        currency={preferredCurrency}
                        locale={locale}
                      />
                      <span className="mx-1.5 opacity-50">→</span>
                      <span className="font-semibold text-[var(--foreground)]">
                        <Money
                          amount={afterFrom}
                          currency={preferredCurrency}
                          locale={locale}
                        />
                      </span>
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-3 text-sm">
                    <span className="font-semibold">
                      {walletIcon(toWallet)} {walletLabel(toWallet)}
                    </span>
                    <span className="tabular-nums text-[var(--muted)]">
                      <Money
                        amount={toBal}
                        currency={preferredCurrency}
                        locale={locale}
                      />
                      <span className="mx-1.5 opacity-50">→</span>
                      <span className="font-semibold text-[var(--foreground)]">
                        <Money
                          amount={afterTo}
                          currency={preferredCurrency}
                          locale={locale}
                        />
                      </span>
                    </span>
                  </div>
                </div>
              </div>
            ) : null}
          </section>
        ) : null}

        {withdrawMode ? (
          <div className="space-y-3">
            <label className="block">
              <span className="mb-1.5 block text-caption font-semibold text-muted">
                {t("amount")}
              </span>
              <input
                inputMode="decimal"
                dir="ltr"
                className="amount-input field !rounded-card !py-4 !text-center !text-4xl !font-extrabold !tracking-tight"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="0"
                required
              />
              <p
                className={`mt-1.5 text-xs font-medium ${
                  withdrawOver ? "text-neg" : "text-muted"
                }`}
              >
                {withdrawSaveBlocked
                  ? t("cashWithdrawNotEnough")
                  : t("transferAvailable", {
                      amount: money(
                        withdrawCurrentBal,
                        preferredCurrency,
                        locale,
                      ),
                    })}
              </p>
            </label>

            {withdrawNeedsTransfer ? (
              <div className="rounded-control bg-warn-soft px-3.5 py-3 ring-1 ring-[color-mix(in_srgb,var(--warn)_35%,transparent)]">
                <p className="text-sm leading-snug text-fg">
                  {withdrawCurrentBal <= 0.001
                    ? t("cashWithdrawSmartTipEmpty", {
                        savings: money(
                          withdrawSavingsBal,
                          preferredCurrency,
                          locale,
                        ),
                      })
                    : t("cashWithdrawSmartTip", {
                        current: money(
                          withdrawCurrentBal,
                          preferredCurrency,
                          locale,
                        ),
                        savings: money(
                          withdrawSavingsBal,
                          preferredCurrency,
                          locale,
                        ),
                      })}
                </p>
                {withdrawCanCoverFromSavings ? (
                  <label className="mt-2.5 flex cursor-pointer items-start gap-2.5 rounded-tile bg-[var(--surface-bg)] px-3 py-2.5 ring-1 ring-[color-mix(in_srgb,var(--warn)_35%,transparent)]">
                    <input
                      type="checkbox"
                      className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--warn)]"
                      checked={withdrawUseSavings}
                      onChange={(e) => setWithdrawUseSavings(e.target.checked)}
                    />
                    <span className="text-sm font-semibold leading-snug text-fg">
                      {t("cashWithdrawUseSavings", {
                        amount: money(
                          withdrawShortfall,
                          preferredCurrency,
                          locale,
                        ),
                      })}
                    </span>
                  </label>
                ) : transferValue > 0 ? (
                  <p className="mt-2 text-caption font-medium text-neg">
                    {t("cashWithdrawNeedMoreSavings")}
                  </p>
                ) : null}
              </div>
            ) : null}

            <Link
              href="/cash-withdrawals"
              className="inline-flex min-h-10 items-center text-sm font-semibold text-[var(--accent-b-text)]"
            >
              {t("cashWithdrawalsPastLink")} →
            </Link>
          </div>
        ) : null}

        {!transferMode && !withdrawMode && (giveMode || coverMode) ? (
          <label className="block">
            <span className="mb-1.5 block text-caption font-semibold text-muted">
              {t("giveTo")}
            </span>
            <select
              className="field text-base"
              value={toUserId}
              onChange={(e) => setToUserId(e.target.value)}
              required
            >
              {people.map((p) => (
                <option key={p.id} value={p.id}>
                  {personLabel(p, locale)}
                </option>
              ))}
            </select>
          </label>
        ) : null}

        {!transferMode &&
        !withdrawMode &&
        (claimMode || coverMode || type !== "INCOME") ? (
          <label className="block">
            <span className="mb-1.5 block text-caption font-semibold text-muted">
              {t("amount")}
            </span>
            <input
              inputMode="decimal"
              dir="ltr"
              className="amount-input field !rounded-card !py-4 !text-center !text-4xl !font-extrabold !tracking-tight"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="0"
              required
              autoFocus
            />
          </label>
        ) : null}

        {personalPaid ? (
          <div>
            <p className="mb-1.5 text-caption font-semibold text-muted">
              {t("addPaidFrom")}
            </p>
            <div className="seg grid-cols-3">
              <button
                type="button"
                onClick={() => setPaidFrom("current")}
                className={`seg-item ${paidFromCurrent ? "seg-active" : ""}`}
                aria-pressed={paidFromCurrent}
              >
                <span className="seg-ico" aria-hidden>
                  💵
                </span>
                {t("currentWallet")}
              </button>
              <button
                type="button"
                onClick={() => setPaidFrom("savings")}
                className={`seg-item ${paidFromSavings ? "seg-active" : ""}`}
                aria-pressed={paidFromSavings}
              >
                <span className="seg-ico" aria-hidden>
                  💰
                </span>
                {t("savingsWallet")}
              </button>
              <button
                type="button"
                onClick={() => setPaidFrom("track")}
                className={`seg-item ${trackOnly ? "seg-active" : ""}`}
                aria-pressed={!!trackOnly}
              >
                <span className="seg-ico" aria-hidden>
                  📋
                </span>
                {t("spendTrackOnly")}
              </button>
            </div>
          </div>
        ) : null}

        {!transferMode &&
        !withdrawMode &&
        !claimMode &&
        !coverMode &&
        type === "INCOME" ? (
          <section className="surface space-y-3 rounded-card p-4">
            <p className="text-xs font-medium text-[var(--muted)]">
              {t("splitIncomeHint")}
            </p>
            <label className="block">
              <span className="mb-1 block text-sm font-semibold">
                💵 {t("incomeToCurrent")}
              </span>
              <input
                inputMode="decimal"
                dir="ltr"
                className="amount-input field !text-center !text-2xl !font-bold"
                value={currentAmt}
                onChange={(e) => setCurrentAmt(e.target.value)}
                placeholder="0"
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-sm font-semibold">
                💰 {t("incomeToSavings")}
              </span>
              <input
                inputMode="decimal"
                dir="ltr"
                className="amount-input field !text-center !text-2xl !font-bold"
                value={savingsAmt}
                onChange={(e) => setSavingsAmt(e.target.value)}
                placeholder="0"
              />
            </label>
          </section>
        ) : null}

        {!transferMode && !withdrawMode && !giveMode ? (
          <div className="space-y-2.5">
            {recentCats.length > 0 ? (
              <div>
                <p className="mb-1.5 text-caption font-semibold text-muted">
                  {t("addRecentCategories")}
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {recentCats.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => setCategoryId(c.id)}
                      className={`chip !min-h-9 !px-3 !py-1 text-body-sm transition ${
                        categoryId === c.id ? "chip-active" : ""
                      }`}
                    >
                      {categoryLabel(c, locale, t)}
                    </button>
                  ))}
                </div>
              </div>
            ) : null}
            <CategoryPicker
              categories={claimMode || coverMode ? expenseCats : walletCats}
              value={categoryId}
              onChange={setCategoryId}
            />
          </div>
        ) : null}

        {!transferMode &&
        !withdrawMode &&
        !personalPaid &&
        !(claimMode || (!coverMode && type === "INCOME")) ? (
          <div>
            <p className="mb-1.5 text-caption font-semibold text-muted">
              {t("pickWalletSpend")}
            </p>
            <div className="seg grid-cols-2">
              {accounts.map((a) => (
                <button
                  key={a.id}
                  type="button"
                  onClick={() => {
                    setAccountId(a.id);
                    if (personalBooks && space) {
                      writeLastWalletId(space.householdId, a.id);
                    }
                  }}
                  className={`seg-item ${accountId === a.id ? "seg-active" : ""}`}
                  aria-pressed={accountId === a.id}
                >
                  <span className="seg-ico" aria-hidden>
                    {isSavingsWallet(a) ? "💰" : "💵"}
                  </span>
                  {isSavingsWallet(a)
                    ? t("savingsWallet")
                    : t("currentWallet")}
                </button>
              ))}
            </div>
          </div>
        ) : null}

        <div className="surface rounded-card p-4">
          <div className="flex gap-1.5">
            <button
              type="button"
              onClick={() => setOccurredOn(today)}
              className={`chip flex-1 ${occurredOn === today ? "chip-active" : ""}`}
            >
              {t("today")}
            </button>
            <button
              type="button"
              onClick={() => setOccurredOn(yesterday)}
              className={`chip flex-1 ${
                occurredOn === yesterday ? "chip-active" : ""
              }`}
            >
              {t("yesterday")}
            </button>
          </div>
          <DateField className="mt-2" value={occurredOn} onChange={setOccurredOn} />
        </div>

        <label className="block">
          <span className="mb-1.5 block text-caption font-semibold text-muted">
            {t("noteOptional")}
          </span>
          <input
            className="field text-base"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder={t("notePlaceholder")}
          />
        </label>

        {mode === "wallet" && (type === "EXPENSE" || type === "INCOME") ? (
          <AttachmentField
            t={t}
            pending={pendingAttachments}
            onPendingChange={setPendingAttachments}
            disabled={busy || usingOfflineData}
          />
        ) : null}

        {usingOfflineData ? (
          <p className="text-sm text-[var(--muted)]">{t("usingOfflineData")}</p>
        ) : null}
        {error ? <p className="text-sm font-medium text-neg">{error}</p> : null}

        <button
          disabled={busy || withdrawSaveBlocked}
          className="min-h-13 w-full rounded-control bg-[var(--accent-b)] px-4 py-3.5 text-body font-bold text-[var(--accent-b-fg)] shadow-[0_8px_20px_color-mix(in_srgb,var(--accent-b)_30%,transparent)] transition active:scale-[0.99] disabled:opacity-60"
        >
          {busy ? t("saving") : `✅ ${t("save")}`}
        </button>
      </form>

      {confirmOpen ? (
        <div
          className="fixed inset-0 z-[60] flex items-end justify-center bg-black/45 p-3 sm:items-center"
          role="dialog"
          aria-modal="true"
          aria-labelledby="add-confirm-title"
          onClick={() => {
            if (!busy) setConfirmOpen(false);
          }}
        >
          <div
            className="surface w-full max-w-md overflow-hidden rounded-hero shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="border-b border-line px-4 py-3.5">
              <p
                id="add-confirm-title"
                className="text-base font-semibold text-[var(--foreground)]"
              >
                {t("addConfirmTitle")}
              </p>
              <p className="mt-0.5 text-xs leading-snug text-[var(--muted)]">
                {t("addConfirmHint")}
              </p>
            </div>

            <div className="space-y-3 px-4 py-4">
              <div className="text-center">
                <p className="text-xs font-medium text-[var(--muted)]">
                  {t("amount")}
                </p>
                <p className="mt-1 text-4xl font-extrabold tracking-tight tabular-nums text-fg">
                  <Money
                    amount={confirmAmount}
                    currency={preferredCurrency}
                    locale={locale}
                  />
                </p>
              </div>

              {type === "INCOME" &&
              !claimMode &&
              !coverMode &&
              !transferMode &&
              !withdrawMode ? (
                <div className="grid grid-cols-2 gap-2">
                  {intoCurrent > 0 ? (
                    <div className="rounded-control bg-pos-soft px-3 py-2.5 ring-1 ring-[color-mix(in_srgb,var(--pos)_30%,transparent)]">
                      <p className="text-caption font-medium text-muted">
                        {t("addConfirmInto")}
                      </p>
                      <p className="mt-0.5 text-sm font-bold text-pos">
                        💵 {t("currentWallet")}
                      </p>
                      <p className="mt-1 text-sm font-semibold tabular-nums">
                        <Money
                          amount={intoCurrent}
                          currency={preferredCurrency}
                          locale={locale}
                        />
                      </p>
                    </div>
                  ) : null}
                  {intoSavings > 0 ? (
                    <div className="rounded-control bg-warn-soft px-3 py-2.5 ring-1 ring-[color-mix(in_srgb,var(--warn)_30%,transparent)]">
                      <p className="text-caption font-medium text-muted">
                        {t("addConfirmInto")}
                      </p>
                      <p className="mt-0.5 text-sm font-bold text-warn">
                        💰 {t("savingsWallet")}
                      </p>
                      <p className="mt-1 text-sm font-semibold tabular-nums">
                        <Money
                          amount={intoSavings}
                          currency={preferredCurrency}
                          locale={locale}
                        />
                      </p>
                    </div>
                  ) : null}
                </div>
              ) : null}

              {transferMode ? (
                <div className="space-y-2">
                  <div className="rounded-control bg-panel px-3 py-3 ring-1 ring-[var(--input-border)]">
                    <p className="text-caption font-medium text-muted">
                      {t("addConfirmMove")}
                    </p>
                    <p className="mt-1 text-sm font-bold leading-snug">
                      {walletIcon(fromWallet)} {walletLabel(fromWallet)}
                      <span className="mx-2 opacity-50">→</span>
                      {walletIcon(toWallet)} {walletLabel(toWallet)}
                    </p>
                  </div>
                  {transferValue > 0 ? (
                    <div className="rounded-control bg-panel px-3 py-3 ring-1 ring-[var(--input-border)]">
                      <p className="text-caption font-medium text-muted">
                        {t("transferAfterMove")}
                      </p>
                      <div className="mt-2 space-y-2 text-sm">
                        <div className="flex items-center justify-between gap-3">
                          <span className="font-semibold">
                            {walletIcon(fromWallet)} {walletLabel(fromWallet)}
                          </span>
                          <span className="tabular-nums text-[var(--muted)]">
                            <Money
                              amount={fromBal}
                              currency={preferredCurrency}
                              locale={locale}
                            />
                            <span className="mx-1.5 opacity-50">→</span>
                            <span className="font-semibold text-[var(--foreground)]">
                              <Money
                                amount={afterFrom}
                                currency={preferredCurrency}
                                locale={locale}
                              />
                            </span>
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-3">
                          <span className="font-semibold">
                            {walletIcon(toWallet)} {walletLabel(toWallet)}
                          </span>
                          <span className="tabular-nums text-[var(--muted)]">
                            <Money
                              amount={toBal}
                              currency={preferredCurrency}
                              locale={locale}
                            />
                            <span className="mx-1.5 opacity-50">→</span>
                            <span className="font-semibold text-[var(--foreground)]">
                              <Money
                                amount={afterTo}
                                currency={preferredCurrency}
                                locale={locale}
                              />
                            </span>
                          </span>
                        </div>
                      </div>
                    </div>
                  ) : null}
                </div>
              ) : null}

              {withdrawMode ? (
                <div className="space-y-2">
                  <div className="rounded-control bg-pos-soft px-3 py-3 ring-1 ring-[color-mix(in_srgb,var(--pos)_30%,transparent)]">
                    <p className="text-caption font-medium text-muted">
                      {t("addConfirmSource")}
                    </p>
                    <p className="mt-0.5 text-base font-bold text-pos">
                      💵 {t("currentWallet")}
                    </p>
                    <p className="mt-1 text-caption text-muted">
                      {t("cashWithdrawHint")}
                    </p>
                  </div>
                  {withdrawUseSavings &&
                  withdrawCanCoverFromSavings &&
                  withdrawShortfall > 0.001 ? (
                    <div className="rounded-control bg-warn-soft px-3 py-3 ring-1 ring-[color-mix(in_srgb,var(--warn)_30%,transparent)]">
                      <p className="text-sm font-semibold text-fg">
                        🔁{" "}
                        {t("cashWithdrawUseSavings", {
                          amount: money(
                            withdrawShortfall,
                            preferredCurrency,
                            locale,
                          ),
                        })}
                      </p>
                    </div>
                  ) : null}
                </div>
              ) : null}

              {showWalletHighlight && !transferMode && !withdrawMode ? (
                <div className={`rounded-control px-3 py-3 ring-1 ${walletToneClass}`}>
                  <p className="text-caption font-medium opacity-75">
                    {personalPaid && trackOnly
                      ? t("addConfirmNoCash")
                      : t("addConfirmSource")}
                  </p>
                  <p className="mt-0.5 text-base font-bold">
                    {personalPaid && trackOnly
                      ? `📋 ${t("spendTrackOnly")}`
                      : fromWallet && isSavingsWallet(fromWallet)
                        ? `💰 ${t("savingsWallet")}`
                        : `💵 ${t("currentWallet")}`}
                  </p>
                  <p className="mt-1 text-xs leading-snug opacity-80">
                    {personalPaid && trackOnly
                      ? t("spendTrackOnlyHint")
                      : fromWallet && isSavingsWallet(fromWallet)
                        ? t("spendFromSavingsHint")
                        : t("currentHint")}
                  </p>
                </div>
              ) : null}

              <dl className="space-y-2 text-sm">
                {selectedCategory &&
                !transferMode &&
                !withdrawMode &&
                !giveMode ? (
                  <div className="flex items-center justify-between gap-3">
                    <dt className="text-[var(--muted)]">{t("forWhat")}</dt>
                    <dd className="font-semibold text-end">
                      {categoryLabel(selectedCategory, locale, t)}
                    </dd>
                  </div>
                ) : null}
                {selectedPerson && (giveMode || coverMode) ? (
                  <div className="flex items-center justify-between gap-3">
                    <dt className="text-[var(--muted)]">{t("giveTo")}</dt>
                    <dd className="font-semibold text-end">
                      {personLabel(selectedPerson, locale)}
                    </dd>
                  </div>
                ) : null}
                <div className="flex items-center justify-between gap-3">
                  <dt className="text-[var(--muted)]">{t("day")}</dt>
                  <dd>
                    <ItemDate value={occurredOn} locale={locale} />
                  </dd>
                </div>
                {note.trim() ? (
                  <div className="flex items-start justify-between gap-3">
                    <dt className="shrink-0 text-[var(--muted)]">
                      {t("noteOptional")}
                    </dt>
                    <dd className="text-end font-medium leading-snug">
                      {note.trim()}
                    </dd>
                  </div>
                ) : null}
              </dl>

              {error ? (
                <p className="text-sm font-medium text-neg">{error}</p>
              ) : null}
            </div>

            <div className="flex gap-2 border-t border-line px-4 py-3">
              <button
                type="button"
                disabled={busy || withdrawSaveBlocked}
                onClick={() => confirmSave()}
                className="flex min-h-12 flex-1 items-center justify-center rounded-control bg-[var(--accent-b)] text-base font-bold text-[var(--accent-b-fg)] disabled:opacity-60"
              >
                {busy ? t("saving") : `✅ ${t("addConfirmAction")}`}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => setConfirmOpen(false)}
                className="min-h-12 rounded-control bg-panel px-4 text-sm font-semibold text-fg disabled:opacity-60"
              >
                {t("subsCancel")}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      <BottomNav />
    </PageShell>
  );
}

export default function AddPage() {
  return (
    <Suspense fallback={null}>
      <AddForm />
    </Suspense>
  );
}
