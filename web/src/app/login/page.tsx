"use client";

import { FormEvent, useEffect, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AUTH_REQUIRED, api } from "@/lib/api";
import { useI18n } from "@/components/I18nProvider";
import { LanguageSwitch } from "@/components/LanguageSwitch";
import { Hint } from "@/components/Hint";

export default function LoginPage() {
  const router = useRouter();
  const { t } = useI18n();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [checking, setChecking] = useState(true);

  useEffect(() => {
    let cancelled = false;
    api("/auth/me")
      .then(() => {
        if (!cancelled) router.replace("/");
      })
      .catch(() => {
        if (!cancelled) setChecking(false);
      });
    return () => {
      cancelled = true;
    };
  }, [router]);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const email = (
      form.elements.namedItem("email") as HTMLInputElement | null
    )?.value.trim();
    const password = (
      form.elements.namedItem("password") as HTMLInputElement | null
    )?.value;
    if (!email || !password) {
      setError(t("loginFailed"));
      return;
    }
    setBusy(true);
    setError("");
    try {
      await api("/auth/login", {
        method: "POST",
        body: JSON.stringify({ email, password }),
      });
      localStorage.removeItem("fb_space");
      router.replace("/");
    } catch (err) {
      const code = err instanceof Error ? err.message : "";
      if (code === "LOGIN_TIMEOUT") setError(t("loginTimeout"));
      else if (code === "LOGIN_NETWORK") setError(t("loginNetwork"));
      else if (code === AUTH_REQUIRED) setError(t("loginFailed"));
      else setError(code || t("loginFailed"));
    } finally {
      setBusy(false);
    }
  }

  if (checking) {
    return (
      <main className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center px-4">
        <Image
          src="/icon-192.png"
          alt="Fin Vault"
          width={64}
          height={64}
          priority
          className="rounded-card shadow-md"
        />
        <p className="mt-4 text-muted">{t("loggingIn")}</p>
      </main>
    );
  }

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-4 py-5 pb-[max(1.25rem,env(safe-area-inset-bottom,0px))]">
      <LanguageSwitch />
      <div className="surface mt-6 rounded-hero p-6">
        <Image
          src="/icon-192.png"
          alt="Fin Vault"
          width={72}
          height={72}
          priority
          className="rounded-card shadow-md"
        />
        <h1 className="page-title mt-3">{t("appTitle")}</h1>
        <p className="mt-2 text-lg text-muted">{t("appSubtitle")}</p>
        <form noValidate onSubmit={onSubmit} className="mt-8 space-y-4">
          <label className="block">
            <span className="mb-1.5 block text-body-sm font-semibold">{t("email")}</span>
            <input
              className="field text-lg"
              type="text"
              name="email"
              inputMode="email"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              dir="ltr"
              lang="en"
              autoComplete="username"
              required
            />
            <Hint>{t("emailHint")}</Hint>
          </label>
          <label className="block">
            <span className="mb-1.5 block text-body-sm font-semibold">{t("password")}</span>
            <input
              className="field text-lg"
              type="password"
              name="password"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              dir="ltr"
              lang="en"
              autoComplete="current-password"
              required
            />
            <Hint>{t("passwordHint")}</Hint>
          </label>
          {error ? <p className="rounded-control bg-neg-soft px-3.5 py-2.5 text-sm font-medium text-neg">{error}</p> : null}
          <button
            type="submit"
            disabled={busy}
            className="w-full rounded-control bg-[var(--accent-b)] px-4 py-4 text-lg font-bold text-[var(--accent-b-fg)] shadow-[0_8px_20px_color-mix(in_srgb,var(--accent-b)_30%,transparent)] transition hover:opacity-95 active:scale-[0.99] disabled:opacity-60"
          >
            {busy ? t("loggingIn") : `🔑 ${t("login")}`}
          </button>
        </form>
        <p className="mt-5 text-center text-sm text-muted">
          {t("loginNeedAccount")}{" "}
          <Link
            href="/register"
            className="font-bold text-[var(--accent-b-text)] underline-offset-2 hover:underline"
          >
            {t("register")}
          </Link>
        </p>
      </div>
    </main>
  );
}
