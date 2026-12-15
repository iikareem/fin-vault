"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import {
  ATTACHMENT_ACCEPT,
  ATTACHMENT_MAX_COUNT,
  formatFileSize,
  isImageMime,
  type AttachmentMeta,
  validateAttachmentFile,
} from "@/lib/attachments";
import type { MessageKey } from "@/lib/i18n";

export type PendingAttachment = {
  key: string;
  file: File;
};

type Props = {
  t: (key: MessageKey) => string;
  /** Local files waiting to upload. */
  pending: PendingAttachment[];
  onPendingChange: (next: PendingAttachment[]) => void;
  /** Saved attachments still kept (after filtering removals in parent). */
  existing?: AttachmentMeta[];
  onRemoveExisting?: (id: string) => void;
  onOpenExisting?: (id: string) => void;
  disabled?: boolean;
};

function newPendingKey() {
  return `p-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function FileThumb({
  mime,
  previewUrl,
}: {
  mime: string;
  previewUrl?: string | null;
}) {
  if (previewUrl && isImageMime(mime)) {
    return (
      <span className="relative h-14 w-14 shrink-0 overflow-hidden rounded-control bg-[color-mix(in_srgb,var(--line)_40%,transparent)]">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={previewUrl} alt="" className="h-full w-full object-cover" />
      </span>
    );
  }
  return (
    <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-control bg-[color-mix(in_srgb,var(--accent-b)_10%,transparent)] text-xl">
      {mime === "application/pdf" ? "📄" : "📎"}
    </span>
  );
}

export function AttachmentField({
  t,
  pending,
  onPendingChange,
  existing = [],
  onRemoveExisting,
  onOpenExisting,
  disabled,
}: Props) {
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [localError, setLocalError] = useState("");
  const [pendingPreviews, setPendingPreviews] = useState<
    Record<string, string>
  >({});

  const totalCount = existing.length + pending.length;
  const canAddMore = totalCount < ATTACHMENT_MAX_COUNT;

  useEffect(() => {
    const next: Record<string, string> = {};
    const created: string[] = [];
    for (const item of pending) {
      if (!isImageMime(item.file.type)) continue;
      const url = URL.createObjectURL(item.file);
      next[item.key] = url;
      created.push(url);
    }
    setPendingPreviews(next);
    return () => {
      for (const url of created) URL.revokeObjectURL(url);
    };
  }, [pending]);

  const slotsLeft = useMemo(
    () => Math.max(0, ATTACHMENT_MAX_COUNT - totalCount),
    [totalCount],
  );

  function addFiles(list: FileList | File[] | null) {
    setLocalError("");
    if (!list || list.length === 0) return;
    const incoming = Array.from(list);
    const accepted: PendingAttachment[] = [];
    for (const file of incoming) {
      if (existing.length + pending.length + accepted.length >= ATTACHMENT_MAX_COUNT) {
        setLocalError(t("attachmentTooMany"));
        break;
      }
      const check = validateAttachmentFile(file);
      if (check === "bad_mime") {
        setLocalError(t("attachmentBadType"));
        continue;
      }
      if (check === "too_large") {
        setLocalError(t("attachmentTooLarge"));
        continue;
      }
      accepted.push({ key: newPendingKey(), file });
    }
    if (accepted.length) {
      onPendingChange([...pending, ...accepted]);
    }
    if (inputRef.current) inputRef.current.value = "";
  }

  function removePending(key: string) {
    setLocalError("");
    onPendingChange(pending.filter((p) => p.key !== key));
  }

  function openPending(item: PendingAttachment) {
    const url = URL.createObjectURL(item.file);
    window.open(url, "_blank", "noopener,noreferrer");
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
  }

  const hasSomething = existing.length > 0 || pending.length > 0;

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
        multiple
        className="sr-only"
        disabled={disabled || !canAddMore}
        onChange={(e) => addFiles(e.target.files)}
      />

      {!hasSomething ? (
        <label
          htmlFor={inputId}
          className={`flex min-h-12 cursor-pointer items-center gap-2.5 rounded-tile bg-[var(--surface-bg)] px-3 py-2.5 ring-1 ring-line transition hover:bg-[color-mix(in_srgb,var(--surface-bg)_88%,var(--fg))] ${
            disabled ? "pointer-events-none opacity-60" : ""
          }`}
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
        <div className="space-y-2">
          <ul className="space-y-2">
            {existing.map((item) => (
              <li
                key={item.id}
                className="overflow-hidden rounded-tile bg-[var(--surface-bg)] ring-1 ring-line"
              >
                <button
                  type="button"
                  disabled={disabled || !onOpenExisting}
                  onClick={() => onOpenExisting?.(item.id)}
                  className="flex w-full items-center gap-3 px-2.5 py-2 text-start disabled:opacity-70"
                  aria-label={t("attachmentOpen")}
                >
                  <FileThumb mime={item.mimeType} />
                  <span className="min-w-0 flex-1">
                    <span
                      className="block truncate text-body-sm font-bold text-fg"
                      dir="auto"
                    >
                      {item.filename}
                    </span>
                    <span className="block text-caption text-muted" dir="ltr">
                      {formatFileSize(item.sizeBytes)}
                      {onOpenExisting ? ` · ${t("attachmentTapToOpen")}` : ""}
                    </span>
                  </span>
                </button>
                <div className="border-t border-line p-2">
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={() => onRemoveExisting?.(item.id)}
                    className="flex min-h-11 w-full items-center justify-center rounded-control bg-neg-soft text-body-sm font-bold text-neg ring-1 ring-[color-mix(in_srgb,var(--neg)_25%,transparent)] transition active:scale-[0.99] disabled:opacity-60"
                  >
                    {t("attachmentRemove")}
                  </button>
                </div>
              </li>
            ))}

            {pending.map((item) => (
              <li
                key={item.key}
                className="overflow-hidden rounded-tile bg-[var(--surface-bg)] ring-1 ring-line"
              >
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => openPending(item)}
                  className="flex w-full items-center gap-3 px-2.5 py-2 text-start disabled:opacity-70"
                  aria-label={t("attachmentOpen")}
                >
                  <FileThumb
                    mime={item.file.type}
                    previewUrl={pendingPreviews[item.key]}
                  />
                  <span className="min-w-0 flex-1">
                    <span
                      className="block truncate text-body-sm font-bold text-fg"
                      dir="auto"
                    >
                      {item.file.name}
                    </span>
                    <span className="block text-caption text-muted" dir="ltr">
                      {formatFileSize(item.file.size)} · {t("attachmentPending")}
                    </span>
                  </span>
                </button>
                <div className="border-t border-line p-2">
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={() => removePending(item.key)}
                    className="flex min-h-11 w-full items-center justify-center rounded-control bg-neg-soft text-body-sm font-bold text-neg ring-1 ring-[color-mix(in_srgb,var(--neg)_25%,transparent)] transition active:scale-[0.99] disabled:opacity-60"
                  >
                    {t("attachmentRemove")}
                  </button>
                </div>
              </li>
            ))}
          </ul>

          {canAddMore ? (
            <label
              htmlFor={inputId}
              className={`flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-tile bg-panel px-3 text-body-sm font-bold text-fg ring-1 ring-line transition active:scale-[0.99] ${
                disabled ? "pointer-events-none opacity-60" : ""
              }`}
            >
              <span aria-hidden>+</span>
              {t("attachmentAddAnother")}
              <span className="text-caption font-semibold text-muted">
                ({slotsLeft})
              </span>
            </label>
          ) : (
            <p className="px-1 text-caption text-muted">
              {t("attachmentMaxReached")}
            </p>
          )}
        </div>
      )}

      {localError ? (
        <p className="mt-1.5 text-sm font-medium text-neg">{localError}</p>
      ) : null}
    </div>
  );
}
