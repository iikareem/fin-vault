"use client";

import { useState } from "react";
import { Hint } from "@/components/Hint";
import { useBooks, type ThemeMode } from "@/components/BooksProvider";
import { useI18n } from "@/components/I18nProvider";
import { useToast } from "@/components/Toast";
import {
  SettingsCard,
  SettingsPage,
} from "@/components/settings/SettingsChrome";
import { fill, type MessageKey } from "@/lib/i18n";
import { THEME_OPTIONS, type ThemeId } from "@/lib/themes";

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

export default function AppearanceSettingsPage() {
  const { t, locale } = useI18n();
  const toast = useToast();
  const { theme, setPreferences } = useBooks();
  const [themeBusy, setThemeBusy] = useState(false);
  const [localeBusy, setLocaleBusy] = useState(false);
  const [error, setError] = useState("");

  async function onTheme(next: ThemeMode) {
    setThemeBusy(true);
    setError("");
    try {
      await setPreferences({ theme: next });
      toast.success(t("prefsSaved"));
    } catch (err) {
      setError(err instanceof Error ? err.message : t("couldNotSave"));
    } finally {
      setThemeBusy(false);
    }
  }

  async function onLocale(next: "en" | "ar") {
    if (localeBusy || next === locale) return;
    setLocaleBusy(true);
    setError("");
    try {
      await setPreferences({ locale: next });
      toast.success(t("prefsSaved"));
    } catch (err) {
      setError(err instanceof Error ? err.message : t("couldNotSave"));
    } finally {
      setLocaleBusy(false);
    }
  }

  return (
    <SettingsPage title={t("themeSection")} hint={t("themeSectionHint")}>
      {error ? (
        <p className="rounded-control bg-[var(--soft-red)] px-4 py-3 text-sm text-neg">
          {error}
        </p>
      ) : null}

      <SettingsCard>
        <div className="flex items-center justify-between gap-2">
          <span className="text-body font-bold">{t("themePref")}</span>
          <span className="text-xs font-semibold text-[var(--accent-b-text)]">
            {fill(t("settingsCurrentTheme"), {
              name: t(THEME_LABEL[theme]),
            })}
          </span>
        </div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {THEME_OPTIONS.map((opt) => {
            const active = theme === opt.id;
            const [bg, a, b] = opt.swatch;
            return (
              <button
                key={opt.id}
                type="button"
                disabled={themeBusy}
                onClick={() => onTheme(opt.id)}
                aria-pressed={active}
                className={`overflow-hidden rounded-control text-start ring-2 transition active:scale-[0.99] ${
                  active
                    ? "ring-[var(--accent-b)]"
                    : "ring-transparent hover:ring-[var(--input-border)]"
                }`}
              >
                <span
                  className="relative block h-12 w-full"
                  style={{ backgroundColor: bg }}
                  aria-hidden
                >
                  <span
                    className="absolute bottom-2 start-2 h-4 w-4 rounded-full ring-1 ring-black/10"
                    style={{ backgroundColor: a }}
                  />
                  <span
                    className="absolute bottom-2 start-5 h-4 w-4 rounded-full ring-1 ring-black/10"
                    style={{ backgroundColor: b }}
                  />
                  {opt.dark ? (
                    <span className="absolute end-2 top-2 rounded-full bg-black/35 px-1.5 py-0.5 text-caption font-bold text-white">
                      {t("themeDark")}
                    </span>
                  ) : null}
                </span>
                <span
                  className={`block px-3 py-2.5 text-sm font-bold leading-tight ${
                    active
                      ? "bg-[var(--accent-b)] text-[var(--accent-b-fg)]"
                      : "bg-[var(--surface-bg)] text-[var(--foreground)]"
                  }`}
                >
                  {t(THEME_LABEL[opt.id])}
                </span>
              </button>
            );
          })}
        </div>
        <Hint>{t("themePrefHint")}</Hint>
      </SettingsCard>

      <SettingsCard>
        <span className="block text-body font-bold">
          {t("languagePref")}
        </span>
        <div className="grid grid-cols-2 gap-2">
          {(
            [
              { id: "en" as const, label: t("langEn") },
              { id: "ar" as const, label: t("langAr") },
            ] as const
          ).map((opt) => {
            const active = locale === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                disabled={localeBusy}
                onClick={() => void onLocale(opt.id)}
                aria-pressed={active}
                className={`min-h-12 rounded-control px-3 text-base font-bold transition active:scale-[0.99] disabled:opacity-60 ${
                  active
                    ? "bg-[var(--accent-b)] text-[var(--accent-b-fg)]"
                    : "bg-[var(--panel-soft)] text-[var(--foreground)] ring-1 ring-[var(--input-border)]"
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
        <Hint>{t("languagePrefHint")}</Hint>
      </SettingsCard>
    </SettingsPage>
  );
}
