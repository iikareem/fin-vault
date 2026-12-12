import type { ReactNode } from "react";

const PADDING = { none: "", sm: "p-3", md: "p-4" } as const;

/** Flat theme surface with the card radius. */
export function Card({
  children,
  padding = "md",
  as: Tag = "section",
  className = "",
}: {
  children: ReactNode;
  padding?: keyof typeof PADDING;
  as?: "section" | "div";
  className?: string;
}) {
  return (
    <Tag className={`surface rounded-card ${PADDING[padding]} ${className}`}>
      {children}
    </Tag>
  );
}
