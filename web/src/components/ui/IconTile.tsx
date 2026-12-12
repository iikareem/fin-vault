import type { ReactNode } from "react";
import type { Tone } from "@/lib/tx-tone";

export const TONE_BG: Record<Tone, string> = {
  red: "bg-tint-red",
  green: "bg-tint-green",
  amber: "bg-tint-amber",
  sky: "bg-tint-sky",
  violet: "bg-tint-violet",
  neutral: "bg-panel",
};

const SIZE = {
  30: "h-[30px] w-[30px] text-sm",
  34: "h-[34px] w-[34px] text-base",
  40: "h-10 w-10 text-lg",
} as const;

/** Emoji or glyph on a soft tinted rounded square. */
export function IconTile({
  children,
  tone = "neutral",
  size = 34,
  className = "",
}: {
  children: ReactNode;
  tone?: Tone;
  size?: keyof typeof SIZE;
  className?: string;
}) {
  return (
    <span
      aria-hidden
      className={`grid shrink-0 place-items-center rounded-tile leading-none ${TONE_BG[tone]} ${SIZE[size]} ${className}`}
    >
      {children}
    </span>
  );
}
