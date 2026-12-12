"use client";

import { PrivateMoney } from "@/components/PrivateMoney";

type AmountTone = "pos" | "neg" | "muted" | "auto" | "none";

const TONE: Record<Exclude<AmountTone, "auto">, string> = {
  pos: "text-pos",
  neg: "text-neg",
  muted: "text-muted",
  none: "",
};

/**
 * Money with tone + optional sign. Hidden money shows the mask with no tone,
 * so color can't leak whether it was income or spend.
 */
export function Amount({
  amount,
  currency,
  locale,
  visible = true,
  tone = "none",
  signed = false,
  className = "",
}: {
  amount: number;
  currency: string;
  locale: "ar" | "en";
  visible?: boolean;
  tone?: AmountTone;
  signed?: boolean;
  className?: string;
}) {
  const resolved = tone === "auto" ? (amount >= 0 ? "pos" : "neg") : tone;
  const toneClass = visible ? TONE[resolved] : "";
  const sign =
    signed && visible && amount !== 0
      ? resolved === "neg" || amount < 0
        ? "−"
        : "+"
      : undefined;
  return (
    <PrivateMoney
      amount={signed ? Math.abs(amount) : amount}
      currency={currency}
      locale={locale}
      visible={visible}
      extraSign={sign}
      className={`amount font-bold tabular-nums ${toneClass} ${className}`}
    />
  );
}
