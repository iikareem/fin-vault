"use client";

import Link from "next/link";
import { IconTile } from "@/components/ui";
import type { Tone } from "@/lib/tx-tone";
import { BottomNav } from "@/components/BottomNav";
import { PageShell } from "@/components/PageShell";
import { useBooks } from "@/components/BooksProvider";
import { useI18n } from "@/components/I18nProvider";
import { CURRENCY_OPTIONS } from "@/lib/currencies";
import { fill, type MessageKey } from "@/lib/i18n";
import { type ThemeId } from "@/lib/themes";
import { IosHomeScreenTip } from "@/components/IosHomeScreenTip";

const THEME_LABEL: Record<ThemeId, MessageKey> = {
  light: "themeLight",
  dark: "themeDark",
  midnight: "themeMidnight",
  blue: "themeBlue",
  mint: "themeMint",
  forest: "themeForest",
  sand: "themeSand",
  amber: "themeAmber",
  rose: "themeRose",
  grape: "themeGrape",
  slate: "themeSlate",
};

type Section = {
  href: string;
  titleKey: MessageKey;
  hintKey: MessageKey;
  summary?: string;
  tone: "info" | "good" | "warn";
};

const SECTION_ICON: Record<string, { icon: string; tone: Tone }> = {
  "/profile/appearance": { icon: "🎨", tone: "violet" },
  "/profile/money": { icon: "💵", tone: "green" },
  "/profile/privacy": { icon: "🔒", tone: "sky" },
  "/profile/habits": { icon: "⚡", tone: "amber" },
  "/profile/helpers": { icon: "✨", tone: "violet" },
  "/profile/notifications": { icon: "🔔", tone: "sky" },
  "/profile/categories": { icon: "🏷️", tone: "violet" },
  "/profile/security": { icon: "🔑", tone: "amber" },
  "/profile/admin": { icon: "🛠️", tone: "violet" },
  "/profile/activity": { icon: "📊", tone: "green" },
  "/profile/account": { icon: "👤", tone: "neutral" },
};

export default function ProfilePage() {
  const { t, locale } = useI18n();
  const {
    displayName,
    preferredCurrency,
    theme,
    budgetMonthStartDay,
    isAppAdmin,
  } = useBooks();

  const initial = (displayName?.trim()?.[0] || "?").toUpperCase();
  const currencyLabel =
    CURRENCY_OPTIONS.find((c) => c.code === preferredCurrency) ??
    CURRENCY_OPTIONS[0];
  const currencyText =
    locale === "ar" ? currencyLabel.labelAr : currencyLabel.labelEn;
  const paydayText = fill(t("settingsPaydaySummary"), {
    n: String(budgetMonthStartDay),
  });

  const sections: Section[] = [
    {
      href: "/profile/appearance",
      titleKey: "themeSection",
      hintKey: "themeSectionHint",
      summary: t(THEME_LABEL[theme]),
      tone: "info",
    },
    {
      href: "/profile/money",
      titleKey: "moneySection",
      hintKey: "moneySectionHint",
      summary: `${preferredCurrency} · ${paydayText}`,
      tone: "good",
    },
    {
      href: "/profile/privacy",
      titleKey: "privacySection",
      hintKey: "privacySectionHint",
      tone: "info",
    },
    {
      href: "/profile/habits",
      titleKey: "habitsSection",
      hintKey: "habitsSectionHint",
      tone: "good",
    },
    {
      href: "/profile/notifications",
      titleKey: "notifySection",
      hintKey: "notifySectionHint",
      tone: "info",
    },
    {
      href: "/profile/helpers",
      titleKey: "helpers",
      hintKey: "helpersHint",
      tone: "info",
    },
    {
      href: "/profile/categories",
      titleKey: "myCategories",
      hintKey: "myCategoriesLinkHint",
      tone: "info",
    },
    {
      href: "/profile/security",
      titleKey: "securitySection",
      hintKey: "securitySectionHint",
      tone: "warn",
    },
    {
      href: "/profile/account",
      titleKey: "accountSection",
      hintKey: "accountSectionHint",
      tone: "info",
    },
  ];

  if (isAppAdmin) {
    sections.splice(
      sections.length - 1,
      0,
      {
        href: "/profile/admin",
        titleKey: "adminSection",
        hintKey: "adminSectionHint",
        tone: "good",
      },
      {
        href: "/profile/activity",
        titleKey: "activitySection",
        hintKey: "activitySectionHint",
        tone: "good",
      },
    );
  }

  return (
    <PageShell>
      <header>
        <h1 className="text-[1.65rem] font-extrabold leading-tight tracking-tight text-fg">
          {t("profileTitle")}
        </h1>
        <p className="mt-1 text-sm text-[var(--muted)]">{t("profileHint")}</p>
      </header>

      <section className="surface mt-4 flex items-center gap-3.5 rounded-card px-4 py-4">
        <span
          className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full text-xl font-bold"
          style={{
            background: "var(--accent-b-soft)",
            color: "var(--accent-b-text)",
          }}
          aria-hidden
        >
          {initial}
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-lg font-bold text-[var(--foreground)]">
            {displayName || t("profileTitle")}
          </p>
          <p className="mt-0.5 truncate text-sm text-[var(--muted)]">
            {currencyText}
            {" · "}
            {paydayText}
          </p>
        </div>
      </section>

      <IosHomeScreenTip />

      <section className="mt-5">
        <h2 className="mb-2.5 text-section text-fg">{t("settingsTitle")}</h2>
        <ul className="space-y-2.5">
          {sections.map((section) => (
            <li key={section.href}>
              <Link
                href={section.href}
                className="surface flex min-h-[4.5rem] items-center gap-3 rounded-card px-4 py-3.5 transition hover:bg-[var(--panel-soft)] active:scale-[0.99]"
              >
                <IconTile
                  tone={SECTION_ICON[section.href]?.tone ?? "neutral"}
                  size={40}
                >
                  {SECTION_ICON[section.href]?.icon ?? "•"}
                </IconTile>
                <span className="min-w-0 flex-1">
                  <span className="flex items-start justify-between gap-3">
                    <span className="min-w-0">
                      <span className="block truncate text-body font-bold text-[var(--foreground)]">
                        {t(section.titleKey)}
                      </span>
                      <span className="mt-0.5 block text-caption text-muted">
                        {section.summary || t(section.hintKey)}
                      </span>
                    </span>
                    <span
                      className="shrink-0 text-lg text-muted opacity-60 rtl:-scale-x-100"
                      aria-hidden
                    >
                      →
                    </span>
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </section>

      <BottomNav />
    </PageShell>
  );
}
