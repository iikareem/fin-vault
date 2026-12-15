import { isoLocal } from "./calendar";

const BASE = process.env.NEXT_PUBLIC_API_URL ?? "/api";
const TIMEOUT_MS = 20000;

export const AUTH_REQUIRED = "Please log in";

function goLogin() {
  if (typeof window === "undefined") return;
  const path = window.location.pathname;
  if (path === "/login" || path === "/register") return;
  window.location.href = "/login";
}

async function request(
  path: string,
  init?: RequestInit,
  opts?: { jsonContentType?: boolean; timeoutMs?: number },
): Promise<Response> {
  const headers = new Headers(init?.headers);
  if (
    opts?.jsonContentType !== false &&
    init?.body &&
    !(init.body instanceof FormData) &&
    !headers.has("Content-Type")
  ) {
    headers.set("Content-Type", "application/json");
  }
  const timed = new AbortController();
  const timer = setTimeout(
    () => timed.abort(),
    opts?.timeoutMs ?? TIMEOUT_MS,
  );
  let res: Response;
  try {
    res = await fetch(`${BASE}${path}`, {
      ...init,
      method: init?.method ?? "GET",
      cache: "no-store",
      credentials: "include",
      headers,
      signal: timed.signal,
    });
  } catch (e) {
    const onAuthPage =
      typeof window !== "undefined" &&
      (window.location.pathname === "/login" ||
        window.location.pathname === "/register");
    const timedOut =
      (e instanceof DOMException && e.name === "AbortError") ||
      (e instanceof Error && e.name === "AbortError");
    if (onAuthPage) {
      throw new Error(timedOut ? "LOGIN_TIMEOUT" : "LOGIN_NETWORK");
    }
    // Keep the session: network blips must not force a new login.
    throw new Error(timedOut ? "REQUEST_TIMEOUT" : "NETWORK_ERROR");
  } finally {
    clearTimeout(timer);
  }
  if (res.status === 401) {
    goLogin();
    throw new Error(AUTH_REQUIRED);
  }
  return res;
}

function errorFromBody(body: { message?: string | string[] }) {
  const message = Array.isArray(body.message)
    ? body.message.join(", ")
    : body.message || "Request failed";
  return new Error(message);
}

export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await request(path, init);
  if (!res.ok) {
    const body = await res.json().catch(() => ({ message: "Request failed" }));
    throw errorFromBody(body);
  }
  if (res.status === 204) return undefined as T;
  return res.json();
}

/** Multipart upload — do not set Content-Type (browser sets boundary). */
export async function apiForm<T>(
  path: string,
  form: FormData,
  init?: Omit<RequestInit, "body">,
): Promise<T> {
  const res = await request(
    path,
    { ...init, method: init?.method ?? "POST", body: form },
    { jsonContentType: false, timeoutMs: 60000 },
  );
  if (!res.ok) {
    const body = await res.json().catch(() => ({ message: "Request failed" }));
    throw errorFromBody(body);
  }
  if (res.status === 204) return undefined as T;
  return res.json();
}

/** Authenticated binary download (attachment preview/open). */
export async function apiBlob(path: string): Promise<Blob> {
  const res = await request(path, undefined, { jsonContentType: false });
  if (!res.ok) {
    const body = await res.json().catch(() => ({ message: "Request failed" }));
    throw errorFromBody(body);
  }
  return res.blob();
}

function digits(amount: number) {
  return new Intl.NumberFormat("en-US", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(Math.abs(Number(amount) || 0));
}

function currencyLabel(currency: string, locale: "ar" | "en") {
  if (locale === "ar") {
    if (currency === "EGP") return "ج.م.";
    if (currency === "SAR") return "ر.س.";
    if (currency === "USD") return "دولار";
    if (currency === "LYD") return "د.ل.";
    if (currency === "AED") return "د.إ.";
    if (currency === "EUR") return "يورو";
    if (currency === "GBP") return "جنيه";
    if (currency === "KWD") return "د.ك.";
    if (currency === "QAR") return "ر.ق.";
    if (currency === "BHD") return "د.ب.";
    if (currency === "TRY") return "ل.ت.";
  }
  return currency;
}

export type MoneySign = "+" | "−" | "-";

export function moneyParts(
  amount: number,
  currency = "EGP",
  locale: "ar" | "en" = "en",
  extraSign?: MoneySign,
) {
  const value = Number(amount) || 0;
  const n = digits(value);
  const sign =
    extraSign === "+"
      ? "+"
      : extraSign === "−" || extraSign === "-" || value < 0
        ? "-"
        : "";
  return { n, sign, symbol: currencyLabel(currency, locale), locale };
}

/** String form for sentences. Prefer <Money /> in the UI. */
export function money(
  amount: number,
  currency = "EGP",
  locale: "ar" | "en" = "en",
  extraSign?: MoneySign,
) {
  const { n, sign, symbol } = moneyParts(amount, currency, locale, extraSign);
  const LRI = "\u2066";
  const PDI = "\u2069";
  if (locale === "ar") {
    return `${LRI}${n}${sign}${PDI}\u00A0${symbol}`;
  }
  return `${LRI}${sign}${n} ${symbol}${PDI}`;
}

export function parseAmount(raw: string) {
  const normalized = raw
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 1632))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 1776))
    .replace(/٫/g, ".")
    .replace(/٬/g, "")
    .replace(/,/g, "")
    .replace(/[−–—]/g, "-")
    .trim();
  return Number(normalized);
}

export function todayISO() {
  return isoLocal(new Date());
}

export function yesterdayISO() {
  const d = new Date();
  d.setDate(d.getDate() - 1);
  return isoLocal(d);
}
