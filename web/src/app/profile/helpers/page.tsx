"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useI18n } from "@/components/I18nProvider";
import { SettingsPage } from "@/components/settings/SettingsChrome";
import { Tickets } from "./Tickets";

const tools = [
  {
    href: "/profile/helpers/subscriptions",
    icon: "↻",
    tone: "bg-tint-violet text-[var(--accent-b-text)]",
    title: { en: "Subscription Reminder", ar: "تذكير الاشتراك" },
    hint: {
      en: "A reminder before each monthly renewal.",
      ar: "تذكير قبل كل تجديد شهري.",
    },
  },
  {
    href: "/profile/helpers/expiry",
    icon: "▣",
    tone: "bg-tint-amber text-warn",
    title: { en: "Expiry Reminder", ar: "تذكير الانتهاء" },
    hint: {
      en: "A short label and date, nothing more.",
      ar: "اسم قصير وتاريخ فقط.",
    },
  },
  {
    href: "/profile/helpers/currency",
    icon: "$",
    tone: "bg-tint-sky text-[var(--accent-b-text)]",
    title: { en: "Currency Watch", ar: "مراقبة العملة" },
    hint: {
      en: "USD, EUR and SAR daily reference rates.",
      ar: "أسعار مرجعية يومية للدولار واليورو والريال.",
    },
  },
  {
    href: "/profile/helpers/gold",
    icon: "Au",
    tone: "bg-tint-green text-pos",
    title: { en: "Gold Watch", ar: "مراقبة الذهب" },
    hint: {
      en: "18K, 21K and 24K in EGP per gram.",
      ar: "عيار 18 و21 و24 بالجنيه للجرام.",
    },
  },
] as const;

export default function DailyHelper() {
  const { locale, t } = useI18n();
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
    <SettingsPage
      title={t("helpers")}
      hint={
        ar
          ? "أدوات يومية خفيفة. كل أداة تُحمَّل عند فتحها فقط."
          : "Light daily tools. Each tool loads only when you open it."
      }
    >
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
          <span aria-hidden className="rtl:rotate-180">
            →
          </span>
        </span>
      </Link>
      <div className="grid grid-cols-1 gap-3 min-[360px]:grid-cols-2">
        {tools.map((tool) => (
          <Link
            key={tool.href}
            href={tool.href}
            className="surface flex min-h-[8.5rem] flex-col rounded-card p-4 transition active:scale-[0.99]"
          >
            <span
              aria-hidden
              className={
                "inline-flex h-9 w-9 items-center justify-center rounded-tile text-sm font-extrabold " +
                tool.tone
              }
            >
              {tool.icon}
            </span>
            <h2 className="mt-3 text-base font-extrabold leading-tight">
              {ar ? tool.title.ar : tool.title.en}
            </h2>
            <p className="mt-1 text-caption leading-relaxed text-muted">
              {ar ? tool.hint.ar : tool.hint.en}
            </p>
          </Link>
        ))}
      </div>
    </SettingsPage>
  );
}
