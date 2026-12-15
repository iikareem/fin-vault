import { api } from "./api";
import { HOUSE_BOOKS_ENABLED } from "./features";

export type Space = {
  householdId: string;
  name: string;
  kind: "PERSONAL" | "HOUSE";
  currency: string;
  role: "ADMIN" | "MEMBER";
};

const KEY = "fb_space";

export function householdPath(householdId: string, path: string) {
  return `/households/${householdId}${path}`;
}

export function setActiveSpace(id: string) {
  localStorage.setItem(KEY, id);
}

export function personalSpace(spaces: Space[]) {
  return spaces.find((s) => s.kind === "PERSONAL") ?? null;
}

/** House books UI is off, or this member is personal-only (non-admin). */
export function isPersonalOnly(spaces: Space[]) {
  if (!HOUSE_BOOKS_ENABLED) return true;
  const house = spaces.find((s) => s.kind === "HOUSE");
  return !!house && house.role === "MEMBER";
}

export async function loadSpace() {
  const me = await api<{
    id: string;
    name: string;
    nameAr?: string;
    email?: string;
    isAppAdmin?: boolean;
    preferredCurrency?: string;
    theme?: string;
    budgetMonthStartDay?: number;
    showPersonalMonthSpend?: boolean;
    hideBalances?: boolean;
    reduceMotion?: boolean;
    compactUi?: boolean;
    largeText?: boolean;
    showHomeTools?: boolean;
    defaultAddType?: "EXPENSE" | "INCOME";
    skipAddConfirm?: boolean;
    notifyBillDue?: boolean;
    notifyDailyLog?: boolean;
    locale?: string;
    spaces: Space[];
  }>("/auth/me");
  const stored = localStorage.getItem(KEY);
  const house = me.spaces.find((s) => s.kind === "HOUSE");
  const personal = me.spaces.find((s) => s.kind === "PERSONAL");
  const remembered = me.spaces.find((s) => s.householdId === stored);
  const personalOnly = isPersonalOnly(me.spaces);

  let space: Space | undefined;
  if (personalOnly) {
    space =
      remembered?.kind === "PERSONAL"
        ? remembered
        : (personal ?? house ?? me.spaces[0]);
  } else {
    // Default to personal; still honor a remembered house choice when house UI is on.
    space = remembered ?? personal ?? house ?? me.spaces[0];
  }

  if (space) setActiveSpace(space.householdId);
  return {
    id: me.id,
    name: me.name,
    nameAr: me.nameAr ?? "",
    email: me.email ?? "",
    isAppAdmin: Boolean(me.isAppAdmin),
    preferredCurrency: me.preferredCurrency,
    theme: me.theme,
    budgetMonthStartDay: me.budgetMonthStartDay ?? 1,
    showPersonalMonthSpend: Boolean(me.showPersonalMonthSpend),
    hideBalances: Boolean(me.hideBalances),
    reduceMotion: Boolean(me.reduceMotion),
    compactUi: Boolean(me.compactUi),
    largeText: Boolean(me.largeText),
    showHomeTools: me.showHomeTools !== false,
    defaultAddType: me.defaultAddType === "INCOME" ? "INCOME" : "EXPENSE",
    skipAddConfirm: Boolean(me.skipAddConfirm),
    notifyBillDue: Boolean(me.notifyBillDue),
    notifyDailyLog: Boolean(me.notifyDailyLog),
    locale: me.locale === "ar" ? "ar" : "en",
    spaces: me.spaces,
    space,
    personalOnly,
  };
}
