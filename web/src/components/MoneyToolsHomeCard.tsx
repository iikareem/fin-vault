"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { api } from "@/lib/api";
import { fill } from "@/lib/i18n";
import { useI18n } from "@/components/I18nProvider";
import { PrivateMoney } from "@/components/PrivateMoney";
import { householdPath } from "@/lib/space";
import { IconTile, SectionHeader } from "@/components/ui";
import type { Tone } from "@/lib/tx-tone";

export type ToolsSubsSnapshot = {
  unpaidCount: number;
  dueAmount: number;
  monthlyTotal: number;
  paidCount: number;
  subscriptions: { id: string }[];
};

type GoalsHome = {
  allocated: number;
  goals: { id: string }[];
};
type GoldHome = {
  totalValue: number;
  totalGainLoss: number | null;
  totalGainLossPct: number | null;
};
type OutsideHome = {
  owedToYou: number;
  youOwe?: number;
  open: { id: string }[];
};

type ToolChip = {
  key: string;
  href: string;
  title: string;
  detail: ReactNode;
  warn?: boolean;
  score: number;
  icon: string;
  tone: Tone;
};

type Props = {
  householdId: string;
  currency: string;
  moneyVisible: boolean;
  /** Already loaded on home — avoid a second subscriptions fetch. */
  subs: ToolsSubsSnapshot | null;
};

export function MoneyToolsHomeCard({
  householdId,
  currency,
  moneyVisible,
  subs,
}: Props) {
  const { t, locale } = useI18n();
  const [goals, setGoals] = useState<GoalsHome | null>(null);
  const [gold, setGold] = useState<GoldHome | null>(null);
  const [outside, setOutside] = useState<OutsideHome | null>(null);

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      api<GoalsHome>(householdPath(householdId, "/savings-goals")),
      api<GoldHome>(householdPath(householdId, "/gold")),
      api<OutsideHome>(householdPath(householdId, "/outside-loans")),
    ])
      .then(([g, go, o]) => {
        if (cancelled) return;
        setGoals(g);
        setGold(go);
        setOutside(o);
      })
      .catch(() => {
        /* Keep the hub link even if snapshots fail. */
      });
    return () => {
      cancelled = true;
    };
  }, [householdId]);

  const chips = useMemo((): ToolChip[] => {
    const next: ToolChip[] = [];

    const unpaid = subs?.unpaidCount ?? 0;
    if (subs && subs.subscriptions.length > 0) {
      next.push({
        key: "subs",
        href: "/commitments",
        title: t("navSubs"),
        detail:
          unpaid > 0
            ? unpaid === 1
              ? t("toolsDueSoonOne")
              : fill(t("toolsDueSoon"), { n: String(unpaid) })
            : t("toolsBadgeClear"),
        warn: unpaid > 0,
        score: unpaid > 0 ? 100 : 40,
        icon: "🗓️",
        tone: unpaid > 0 ? "amber" : "violet",
      });
    }

    if (goals && goals.goals.length > 0) {
      next.push({
        key: "goals",
        href: "/goals",
        title: t("navGoals"),
        detail: (
          <PrivateMoney
            amount={goals.allocated}
            currency={currency}
            locale={locale}
            visible={moneyVisible}
          />
        ),
        score: 55,
        icon: "🎯",
        tone: "green",
      });
    } else {
      next.push({
        key: "goals",
        href: "/goals",
        title: t("navGoals"),
        detail: t("monthLimitSet"),
        score: 20,
        icon: "🎯",
        tone: "green",
      });
    }

    if (gold && gold.totalValue > 0.001) {
      const pct = gold.totalGainLossPct;
      const up = (gold.totalGainLoss ?? 0) >= 0;
      next.push({
        key: "gold",
        href: "/gold",
        title: t("navGold"),
        detail:
          pct == null
            ? (
                <PrivateMoney
                  amount={gold.totalValue}
                  currency="EGP"
                  locale={locale}
                  visible={moneyVisible}
                />
              )
            : `${up ? "+" : ""}${pct.toFixed(1)}%`,
        score: 50,
        icon: "🪙",
        tone: "amber",
      });
    }

    const owedAmt = outside?.owedToYou ?? 0;
    const borrowAmt = outside?.youOwe ?? 0;
    if (owedAmt > 0.001 || borrowAmt > 0.001) {
      next.push({
        key: "outside",
        href: "/outside-loans",
        title: t("navOutsideLoans"),
        detail:
          borrowAmt > owedAmt ? t("outsideYouOwe") : t("outsideOwedToYou"),
        warn: true,
        score: 70,
        icon: "🤝",
        tone: "sky",
      });
    }

    return next.sort((a, b) => b.score - a.score).slice(0, 3);
  }, [subs, goals, gold, outside, currency, locale, moneyVisible, t]);

  return (
    <section className="mt-6">
      <SectionHeader
        title={t("toolsHomeTitle")}
        action={{ label: t("latestSeeAll"), href: "/tools" }}
      />
      <div className="-mx-1 mt-2.5 flex gap-2.5 overflow-x-auto px-1 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {chips.map((chip) => (
          <Link
            key={chip.key}
            href={chip.href}
            className={`surface min-w-[8.5rem] shrink-0 rounded-card px-3.5 py-3.5 transition hover:opacity-95 active:scale-[0.98] ${
              chip.warn
                ? "!border-[color-mix(in_srgb,var(--warn)_45%,transparent)]"
                : ""
            }`}
          >
            <IconTile tone={chip.tone} size={34}>
              {chip.icon}
            </IconTile>
            <span className="mt-2.5 block text-body-sm font-bold text-fg">
              {chip.title}
            </span>
            <span
              className={`mt-0.5 block truncate text-caption ${
                chip.warn ? "font-semibold text-warn" : "text-muted"
              }`}
            >
              {chip.detail}
            </span>
          </Link>
        ))}
        {chips.length === 0 ? (
          <Link
            href="/tools"
            className="surface min-w-[8.5rem] shrink-0 rounded-card px-3.5 py-3.5"
          >
            <IconTile tone="violet" size={34}>
              🧰
            </IconTile>
            <span className="mt-2.5 block text-body-sm font-bold text-fg">
              {t("toolsHomeTitle")}
            </span>
            <span className="mt-0.5 block text-caption text-muted">
              {t("toolsHomeHint")}
            </span>
          </Link>
        ) : null}
      </div>
    </section>
  );
}
