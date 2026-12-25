"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { useConfirm } from "@/components/ConfirmDialog";
import { useI18n } from "@/components/I18nProvider";
import { useToast } from "@/components/Toast";

type Status = { active: boolean; createdAt: string | null };

/** Creates and revokes the read-only key used by the iPhone widget. */
export function WidgetTokenCard() {
  const { t, locale } = useI18n();
  const toast = useToast();
  const { confirm } = useConfirm();
  const [status, setStatus] = useState<Status | null>(null);
  /** Held in memory only, so it is gone after leaving the page. */
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let live = true;
    api<Status>("/widget-token")
      .then((s) => live && setStatus(s))
      .catch(() => live && setError(t("widgetLoadFailed")));
    return () => {
      live = false;
    };
  }, [t]);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await action();
    } catch {
      setError(t("widgetActionFailed"));
    } finally {
      setBusy(false);
    }
  }

  async function create() {
    if (
      status?.active &&
      !(await confirm({
        title: t("widgetReplaceTitle"),
        message: t("widgetReplaceMessage"),
        confirmLabel: t("widgetReplace"),
      }))
    ) {
      return;
    }
    await run(async () => {
      const made = await api<{ token: string; createdAt: string }>(
        "/widget-token",
        { method: "POST" },
      );
      setToken(made.token);
      setStatus({ active: true, createdAt: made.createdAt });
    });
  }

  async function revoke() {
    const ok = await confirm({
      title: t("widgetRevokeTitle"),
      message: t("widgetRevokeMessage"),
      confirmLabel: t("widgetRevoke"),
      tone: "danger",
    });
    if (!ok) return;
    await run(async () => {
      setStatus(await api<Status>("/widget-token", { method: "DELETE" }));
      setToken("");
      toast.success(t("widgetRevoked"));
    });
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(token);
      toast.success(t("widgetCopied"));
    } catch {
      setError(t("widgetCopyFailed"));
    }
  }

  const created = status?.createdAt
    ? new Date(status.createdAt).toLocaleDateString(
        locale === "ar" ? "ar-EG" : "en-GB",
        { day: "numeric", month: "long", year: "numeric" },
      )
    : "";

  return (
    <div className="space-y-3">
      <div>
        <p className="text-lg font-semibold">📱 {t("widgetTitle")}</p>
        <p className="mt-1 text-body-sm text-muted">{t("widgetHint")}</p>
      </div>
      {status ? (
        <p className="text-body-sm font-medium">
          {status.active
            ? `${t("widgetActiveSince")} ${created}`
            : t("widgetInactive")}
        </p>
      ) : null}
      {token ? (
        <div className="space-y-2 rounded-control bg-panel p-3">
          <p className="text-body-sm font-semibold text-warn">
            {t("widgetShownOnce")}
          </p>
          <code dir="ltr" className="block select-all break-all text-body-sm">
            {token}
          </code>
          <button
            type="button"
            onClick={copy}
            className="min-h-11 w-full rounded-control border border-line px-4 font-semibold"
          >
            {t("widgetCopy")}
          </button>
        </div>
      ) : null}
      {error ? (
        <p role="alert" className="text-neg">
          {error}
        </p>
      ) : null}
      {status ? (
        <button
          type="button"
          disabled={busy}
          onClick={create}
          className="w-full rounded-control bg-[var(--accent-b)] px-4 py-3 text-lg font-semibold text-[var(--accent-b-fg)] shadow-md transition hover:opacity-95 disabled:opacity-60"
        >
          {status.active ? t("widgetReplace") : t("widgetCreate")}
        </button>
      ) : null}
      {status?.active ? (
        <button
          type="button"
          disabled={busy}
          onClick={revoke}
          className="min-h-11 w-full rounded-control px-4 font-semibold text-neg disabled:opacity-60"
        >
          {t("widgetRevoke")}
        </button>
      ) : null}
    </div>
  );
}
