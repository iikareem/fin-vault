/**
 * Spend logged as investment (gold and similar) still left a wallet, so it
 * stays inside Out. Analytics highlights it separately from everyday spend.
 */
const INVESTMENT_LABELS = new Set([
  'investment',
  'investments',
  'invest',
  'استثمار',
  'استثمارات',
  'الاستثمار',
]);

function labelKey(value?: string | null): string {
  return (value ?? '').trim().toLowerCase();
}

export function isInvestmentLabel(value?: string | null): boolean {
  const key = labelKey(value);
  if (!key) return false;
  if (INVESTMENT_LABELS.has(key)) return true;
  // Custom labels such as "Gold investment" or "استثمار ذهب".
  return key.includes('investment') || key.includes('استثمار');
}

export function isInvestmentSpend(cat: {
  name?: string | null;
  nameAr?: string | null;
  seedKey?: string | null;
  parent?: {
    name?: string | null;
    nameAr?: string | null;
    seedKey?: string | null;
  } | null;
}): boolean {
  if (
    isInvestmentLabel(cat.name) ||
    isInvestmentLabel(cat.nameAr) ||
    isInvestmentLabel(cat.seedKey)
  ) {
    return true;
  }
  const parent = cat.parent;
  if (!parent) return false;
  return (
    isInvestmentLabel(parent.name) ||
    isInvestmentLabel(parent.nameAr) ||
    isInvestmentLabel(parent.seedKey)
  );
}
