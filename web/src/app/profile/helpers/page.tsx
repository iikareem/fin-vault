"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useI18n } from "@/components/I18nProvider";
import { SettingsPage } from "@/components/settings/SettingsChrome";
import { Tickets } from "./Tickets";

export default function DailyHelper() {
  const { locale, t } = useI18n();
  // The saved language is only available in the browser.
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  if (!mounted)
    return (
      <main aria-busy="true" className="page-shell space-y-4">
        <div className="mt-12 h-8 w-40 rounded-control bg-panel" />
        <div className="h-44 rounded-hero bg-[#0e4849]" />
      </main>
    );

  const ar = locale === "ar";

  return (
    <SettingsPage title={t("helpers")}>
      <Link
        href="/profile/helpers/movies"
        className="relative isolate block overflow-hidden rounded-hero bg-gradient-to-br from-[#0e4849] to-[#082234] p-5 text-white shadow-md transition active:scale-[0.99]"
      >
        <Tickets />
        <div className="relative w-[69%]">
          <h2 className="text-xl font-extrabold tracking-tight">
            {t("movieTools")}
          </h2>
          <p className="mt-1.5 text-body-sm leading-relaxed text-[#d6f4ed]">
            {ar
              ? "اختار الفيلم والسينما والموعد وهنبعت لك إشعار أول ما الحجز يفتح في VOX مصر."
              : "Get notified when VOX Egypt opens bookings for your movie, cinema and time."}
          </p>
        </div>
        <span className="mt-4 inline-flex min-h-11 items-center gap-2 rounded-full bg-[#b1f5df] px-5 text-sm font-bold text-[#083c39]">
          {ar ? "إدارة التنبيهات" : "Manage alerts"}
          <span aria-hidden className="rtl:rotate-180">→</span>
        </span>
      </Link>
    </SettingsPage>
  );
}
