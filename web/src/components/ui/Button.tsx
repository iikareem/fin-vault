import type { ButtonHTMLAttributes } from "react";

const VARIANT = {
  primary: "bg-[var(--cta-bg)] text-[var(--cta-fg)] shadow-sm",
  secondary: "surface text-fg",
  ghost: "bg-transparent text-[var(--accent-b-text)]",
  danger: "bg-neg text-[var(--background)]",
} as const;

const SIZE = {
  md: "min-h-11 px-4 text-body-sm",
  lg: "min-h-13 px-5 text-body",
} as const;

export type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: keyof typeof VARIANT;
  size?: keyof typeof SIZE;
  block?: boolean;
  loading?: boolean;
};

export function Button({
  variant = "primary",
  size = "md",
  block = false,
  loading = false,
  disabled,
  className = "",
  children,
  type = "button",
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={`inline-flex items-center justify-center gap-2 rounded-control font-bold transition-[opacity,transform] active:scale-[0.99] disabled:opacity-50 ${VARIANT[variant]} ${SIZE[size]} ${block ? "w-full" : ""} ${className}`}
      {...rest}
    >
      {loading ? (
        <span
          aria-hidden
          className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent"
        />
      ) : null}
      {children}
    </button>
  );
}
