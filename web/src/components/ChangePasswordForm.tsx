"use client";

import { FormEvent, useState } from "react";
import { api } from "@/lib/api";
import { useI18n } from "@/components/I18nProvider";
import { useToast } from "@/components/Toast";

export function ChangePasswordForm() {
  const { t } = useI18n();
  const toast = useToast();
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api("/auth/change-password", {
        method: "POST",
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      setCurrentPassword("");
      setNewPassword("");
      toast.success(`${t("passwordChanged")} ${t("passwordChangedHint")}`);
    } catch (err) {
      const msg = err instanceof Error && err.message ? err.message : "";
      setError(
        msg.includes("Wrong current password")
          ? t("wrongCurrentPassword")
          : msg.includes("at least 8")
            ? t("newPasswordTooShort")
            : t("changePasswordFailed"),
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="surface space-y-3 rounded-control p-4">
      <p className="text-lg font-semibold">🔐 {t("changePassword")}</p>
      <label className="block">
        <span className="mb-1.5 block font-medium">{t("currentPassword")}</span>
        <input
          type="password"
          className="field text-lg"
          value={currentPassword}
          onChange={(e) => setCurrentPassword(e.target.value)}
          autoComplete="current-password"
          required
        />
      </label>
      <label className="block">
        <span className="mb-1.5 block font-medium">{t("newPassword")}</span>
        <input
          type="password"
          className="field text-lg"
          value={newPassword}
          onChange={(e) => setNewPassword(e.target.value)}
          autoComplete="new-password"
          minLength={8}
          required
        />
      </label>
      {error ? <p className="text-neg">{error}</p> : null}
      <button
        disabled={busy}
        className="w-full rounded-control bg-[var(--accent-b)] px-4 py-3 text-lg font-semibold text-[var(--accent-b-fg)] shadow-md transition hover:opacity-95 disabled:opacity-60"
      >
        {busy ? t("saving") : t("changePassword")}
      </button>
    </form>
  );
}
