"use client";

import { useEffect, useId, useRef, useState } from "react";
import {
  ATTACHMENT_ACCEPT,
  formatFileSize,
  isImageMime,
  type AttachmentMeta,
  validateAttachmentFile,
} from "@/lib/attachments";
import type { MessageKey } from "@/lib/i18n";

type Props = {
  t: (key: MessageKey) => string;
  /** Local file chosen for upload (add or replace). */
  file: File | null;
  onFileChange: (file: File | null) => void;
  /** Existing saved attachment metadata (history edit). */
  existing?: AttachmentMeta | null;
  /** True when user cleared an existing attachment without picking a replacement. */
  removed?: boolean;
  onRemoveExisting?: () => void;
  /** Optional preview URL for the existing attachment (blob:). */
  existingPreviewUrl?: string | null;
  onOpenExisting?: () => void;
  disabled?: boolean;
  /** Compact variant for history edit panel. */
  compact?: boolean;
};

export function AttachmentField({
  t,
  file,
  onFileChange,
  existing,
  removed,
  onRemoveExisting,
  existingPreviewUrl,
  onOpenExisting,
  disabled,
  compact,
}: Props) {
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [localPreview, setLocalPreview] = useState<string | null>(null);
  const [localError, setLocalError] = useState("");

  useEffect(() => {
    if (!file || !isImageMime(file.type)) {
      setLocalPreview(null);
      return;
    }
    const url = URL.createObjectURL(file);
    setLocalPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  const showingExisting = !!existing && !removed && !file;
  const hasSomething = !!file || showingExisting;

  function pickFile(next: File | null) {
    setLocalError("");
    if (!next) {
      onFileChange(null);
      return;
    }
    const check = validateAttachmentFile(next);
    if (check === "bad_mime") {
      setLocalError(t("attachmentBadType"));
      onFileChange(null);
      if (inputRef.current) inputRef.current.value = "";
      return;
    }
    if (check === "too_large") {
      setLocalError(t("attachmentTooLarge"));
      onFileChange(null);
      if (inputRef.current) inputRef.current.value = "";
      return;
    }
    onFileChange(next);
  }

  function clearAll() {
    setLocalError("");
    onFileChange(null);
    if (inputRef.current) inputRef.current.value = "";
    // Always mark existing as removed when clearing — don't rely on
    // current `file` prop (stale until parent re-renders after replace).
    if (existing) onRemoveExisting?.();
  }

  const previewUrl = localPreview || (showingExisting ? existingPreviewUrl : null);
  const labelName = file?.name || existing?.filename || "";
  const labelSize = file
    ? formatFileSize(file.size)
    : existing
      ? formatFileSize(existing.sizeBytes)
      : "";
  const mime = file?.type || existing?.mimeType || "";

  return (
    <div className="block">
      <span className="mb-1.5 block text-caption font-semibold text-muted">
        {t("attachmentOptional")}
      </span>

      <input
        ref={inputRef}
        id={inputId}
        type="file"
        accept={ATTACHMENT_ACCEPT}
        className="sr-only"
        disabled={disabled}
        onChange={(e) => {
          const next = e.target.files?.[0] ?? null;
          pickFile(next);
        }}
      />

      {!hasSomething ? (
        <label
          htmlFor={inputId}
          className={`flex cursor-pointer items-center gap-2.5 rounded-tile bg-[var(--surface-bg)] px-3 py-2.5 ring-1 ring-line transition hover:bg-[color-mix(in_srgb,var(--surface-bg)_88%,var(--fg))] ${
            disabled ? "pointer-events-none opacity-60" : ""
          } ${compact ? "min-h-11" : "min-h-12"}`}
        >
          <span
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-control bg-[color-mix(in_srgb,var(--accent-b)_14%,transparent)] text-base"
            aria-hidden
          >
            📎
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-body-sm font-semibold text-fg">
              {t("attachmentAdd")}
            </span>
            <span className="block text-caption text-muted">
              {t("attachmentHint")}
            </span>
          </span>
        </label>
      ) : (
        <div
          className={`overflow-hidden rounded-tile bg-[var(--surface-bg)] ring-1 ring-line ${
            compact ? "" : ""
          }`}
        >
          <div className="flex items-stretch gap-0">
            {previewUrl && isImageMime(mime) ? (
              <button
                type="button"
                className="relative h-[4.5rem] w-[4.5rem] shrink-0 overflow-hidden bg-[color-mix(in_srgb,var(--line)_40%,transparent)]"
                onClick={() => {
                  if (file) return;
                  onOpenExisting?.();
                }}
                disabled={disabled || !!file}
                aria-label={t("attachmentOpen")}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={previewUrl}
                  alt=""
                  className="h-full w-full object-cover"
                />
              </button>
            ) : (
              <div className="flex h-[4.5rem] w-[4.5rem] shrink-0 items-center justify-center bg-[color-mix(in_srgb,var(--accent-b)_10%,transparent)] text-2xl">
                {mime === "application/pdf" ? "📄" : "📎"}
              </div>
            )}
            <div className="flex min-w-0 flex-1 flex-col justify-center gap-1 px-3 py-2">
              <p className="truncate text-body-sm font-semibold text-fg" dir="auto">
                {labelName}
              </p>
              <p className="text-caption text-muted" dir="ltr">
                {labelSize}
                {file ? ` · ${t("attachmentPending")}` : ""}
              </p>
              <div className="mt-0.5 flex flex-wrap gap-2">
                {!file && showingExisting && onOpenExisting ? (
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={onOpenExisting}
                    className="text-caption font-semibold text-[var(--accent-b)] disabled:opacity-60"
                  >
                    {t("attachmentOpen")}
                  </button>
                ) : null}
                <label
                  htmlFor={inputId}
                  className={`text-caption font-semibold text-fg ${
                    disabled ? "pointer-events-none opacity-60" : "cursor-pointer"
                  }`}
                >
                  {t("attachmentReplace")}
                </label>
                <button
                  type="button"
                  disabled={disabled}
                  onClick={clearAll}
                  className="text-caption font-semibold text-neg disabled:opacity-60"
                >
                  {t("attachmentRemove")}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {localError ? (
        <p className="mt-1.5 text-sm font-medium text-neg">{localError}</p>
      ) : null}
    </div>
  );
}
