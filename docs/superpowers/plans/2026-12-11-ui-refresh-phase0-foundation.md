# UI Refresh Phase 0: Foundation + Nav Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add the design tokens, shared UI components, category emoji helper and an audit tool that every later phase builds on, and polish the bottom nav. No other screen changes.

**Architecture:** Tokens live in `web/src/app/globals.css`. Tailwind v4 `@theme inline` maps them to utility classes (`rounded-card`, `text-pos`, `bg-tint-red`, `text-caption` …) so components use real classes instead of `text-[var(--x)]`. Presentational components go in `web/src/components/ui/`. Pure helpers are tested with Node's built-in runner (Node 24 strips TS types natively), so no new dependencies are needed.

**Tech Stack:** Next.js 15.5 App Router, React 19, Tailwind v4, TypeScript 5, `node --test`.

**Spec:** `docs/superpowers/specs/2026-12-11-personal-ui-refresh-design.md` (sections 5, 6, and Phase 0 in section 7).

## Global Constraints

- No new runtime or dev dependencies.
- Nothing below 12px text in new or touched code.
- Radius scale: tile 10px · control 14px · card 20px · hero 24px; pills `9999px`.
- Type scale: caption 12/500 · body-sm 13/500 · body 15/500 · section 16/700 · hero clamp(1.75rem, 8vw, 2.25rem)/800, letter-spacing -0.02em.
- RTL-safe: logical properties only (`ms-/me-/ps-/pe-/start-/end-`, `text-start`). Amounts keep `amount` isolation.
- Keep iOS rules: no `backdrop-filter` on nav, chrome or toasts.
- Bottom nav: same 5 items, same order, same hrefs, same offline-blocking behavior.
- House code paths must still compile and are not restyled.
- `npm run lint` is broken before this work (`TypeError: nextVitals is not iterable`) and is out of scope. Verification uses `npx tsc --noEmit`, `npm run build` and `npm test`.

## Review Focus

- **Dark themes** (`dark`, `midnight`): every new token has a dark value. Check that tints and `pos/neg/warn` are readable on `--surface-bg` in both.
- **Arabic RTL:** `ListRow` trailing amount sits at the visual end, the chevron flips (`rtl:rotate-180`), and amounts don't reorder.
- **Hidden money** (`PrivateMoney` with `visible=false`): `Amount` must show the mask and no sign color hint.
- **Offline nav:** blocked tabs still show the dimmed state and `aria-disabled`, and the flash message still appears.
- **Compact / large-text prefs** (`data-compact`, `data-large-text`): new components mustn't fight these overrides. Use `surface`/`field`/`chip` where they apply.

---

## File map

| File | Responsibility |
|---|---|
| `web/package.json` | add `"test": "node --test \"src/**/*.test.ts\" \"scripts/**/*.test.mjs\""` |
| `web/scripts/ui-audit.mjs` (+ `.test.mjs`) | counts tiny text, ad-hoc radii and hard-coded palette colors per file; CLI for each phase's checks |
| `web/src/app/globals.css` | new tokens in `:root` + `dark` + `midnight`; `@theme inline` mappings |
| `web/src/lib/i18n.ts` (+ `src/lib/category-parts.test.ts`) | `categoryParts()` |
| `web/src/lib/tx-tone.ts` (+ `.test.ts`) | transaction → icon tint and amount tone |
| `web/src/components/ui/*.tsx`, `ui/index.ts` | shared components |
| `web/src/app/ui-preview/page.tsx` | dev-only gallery of components (404 in production) for screenshots |
| `web/src/components/BottomNav.tsx` | light polish |
| `web/src/components/BottomSheet.tsx`, `ConfirmDialog.tsx`, `Toast.tsx`, `Hint.tsx` | radius/tokens only |

---

### Task 1: Audit tool + test runner

**Files:**
- Create: `web/scripts/ui-audit.mjs`, `web/scripts/ui-audit.test.mjs`
- Modify: `web/package.json` (scripts)

**Interfaces:**
- Produces: `export function auditSource(text: string): { tinyText: number; adHocRadius: number; palette: number }`. CLI: `node scripts/ui-audit.mjs <files…>` prints one line per file, `file  tiny=N radius=N palette=N`, and exits 1 if any count > 0 when `--strict` is passed.
- Patterns: tiny = `text-\[(?:[0-9]|1[01])(?:\.\d+)?px\]` plus `text-\[0\.(?:[0-6]\d*)rem\]` (anything under 0.75rem); radius = `rounded-\[[^\]]+\]` and `rounded-(?:t|b|s|e|ss|se|es|ee)-\[`; palette = `(?:bg|text|border|ring|from|to|via)-(?:stone|emerald|red|sky|amber|indigo|slate|teal|rose|green|blue)-\d{2,3}`.

- [ ] **Step 1: Write failing tests** in `ui-audit.test.mjs` (`node:test` + `node:assert/strict`):
  - `auditSource('text-[11px] text-[12px] text-[0.65rem]').tinyText === 2`
  - `auditSource('rounded-[1.75rem] rounded-2xl rounded-card').adHocRadius === 1`
  - `auditSource('text-stone-800 bg-emerald-50/60 text-[var(--muted)] text-pos').palette === 2`
  - `auditSource('').tinyText === 0`
- [ ] **Step 2:** Run `cd web && npm test`. Expected: FAIL (module not found).
- [ ] **Step 3:** Implement `auditSource` and the CLI (`fs.readFileSync` on each argv path; the CLI only runs when `import.meta.url === pathToFileURL(process.argv[1]).href`).
- [ ] **Step 4:** Run `npm test`. Expected: PASS. Also run `node scripts/ui-audit.mjs src/app/page.tsx`. Expected: a line with non-zero palette (baseline ≈131).
- [ ] **Step 5: Commit** `chore(web): add ui-audit script and node test runner`

### Task 2: Design tokens

**Files:**
- Modify: `web/src/app/globals.css` (top `@theme`, `:root` block lines 30-68, `dark` block 70-110, `midnight` block 436-474)

**Interfaces:**
- Produces (classes later tasks use): `rounded-tile|control|card|hero`; `text-caption|body-sm|body|section`; colors `pos neg warn pos-soft neg-soft warn-soft tint-red tint-green tint-amber tint-sky tint-violet surface line muted fg` usable as `text-*`, `bg-*`, `border-*`.
- Add a `@utility hero-amount` for the hero number scale.

- [ ] **Step 1:** In `@theme` add `--radius-tile:10px; --radius-control:14px; --radius-card:20px; --radius-hero:24px;` and `--text-caption:12px; --text-caption--line-height:1.35; --text-body-sm:13px; --text-body:15px; --text-section:16px; --text-section--font-weight:700`.
- [ ] **Step 2:** Add `@theme inline { --color-pos: var(--pos); … --color-surface: var(--surface-bg); --color-line: var(--surface-border); --color-muted: var(--muted); --color-fg: var(--foreground); }` covering every color listed under Interfaces.
- [ ] **Step 3:** Define the values. Light values go in `:root, html[data-theme="light"]` and are inherited by all light themes: `--pos:#047857; --neg:#b91c1c; --warn:#b45309; --pos-soft:#ecfdf5; --neg-soft:#fef2f2; --warn-soft:#fffbeb; --tint-red:#fee2e2; --tint-green:#d1fae5; --tint-amber:#fef3c7; --tint-sky:#e0f2fe; --tint-violet:#ede9fe`. Override in **both** `dark` and `midnight`: `--pos:#6ee7b7; --neg:#fca5a5; --warn:#fcd34d; --pos-soft:#0f2a22; --neg-soft:#2a1418; --warn-soft:#2a2112; --tint-red:#3a1a1f; --tint-green:#0f2a22; --tint-amber:#2a2112; --tint-sky:#0c2236; --tint-violet:#1e1b3a`.
- [ ] **Step 4:** Verify. Run `npx tsc --noEmit && npm run build`. Expected: both succeed. Then run `grep -c "rounded-card" .next/static/css/*.css`; it should be ≥0 (classes appear once components use them in Task 4, so this check only confirms the CSS compiles).
- [ ] **Step 5: Commit** `feat(web): add radius, type and semantic color tokens`

### Task 3: Category parts + transaction tone helpers

**Files:**
- Modify: `web/src/lib/i18n.ts` (next to `labelFor` at ~2930 and `categoryLabel` at ~2949)
- Create: `web/src/lib/category-parts.test.ts`, `web/src/lib/tx-tone.ts`, `web/src/lib/tx-tone.test.ts`

**Interfaces:**
- Produces: `export function categoryParts(cat: { name: string; nameAr?: string | null }, locale: string, t: (key: MessageKey) => string): { emoji: string | null; label: string }`. `categoryLabel` output must not change.
- Produces: `export type Tone = "red" | "green" | "amber" | "sky" | "violet" | "neutral"`; `export function txTone(tx: { type: string; fromSavings?: boolean }): Tone`; `export function amountTone(type: string): "pos" | "neg" | "muted"`.
- Rules (spec §6): INCOME→green, EXPENSE→red, EXPENSE with `fromSavings`→amber, TRANSFER/WITHDRAW→sky, TRACK→neutral, unknown→neutral. `amountTone`: INCOME→pos, TRACK/TRANSFER/WITHDRAW→muted, else neg.
- Before implementing, grep `app/page.tsx` and `app/history/page.tsx` for the actual tx `type` strings and the savings flag name. If they differ, use the real names and update this block.

- [ ] **Step 1: Failing tests.**
  - `categoryParts({name:"Groceries"},"en",k=>k)` deep-equals `{emoji:"🛒",label:"Groceries"}`.
  - `categoryParts({name:"Unknown thing"},"en",k=>k)` deep-equals `{emoji:null,label:"Unknown thing"}`.
  - `categoryParts({name:"Groceries",nameAr:"بقالة"},"ar",k=>k).label === "بقالة"`.
  - For each of 5 sample names, `` `${p.emoji} ${p.label}` `` (or the bare label when emoji is null) equals `categoryLabel(...)`.
  - Assert every `txTone`/`amountTone` rule above.
- [ ] **Step 2:** Run `npm test`. Expected: FAIL.
- [ ] **Step 3:** Implement. Refactor `labelFor` into an internal `labelText()` plus the emoji lookup, have `categoryParts` return both, and keep `labelFor`'s output identical.
- [ ] **Step 4:** Run `npm test && npx tsc --noEmit`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(web): add categoryParts and transaction tone helpers`

### Task 4: Shared UI components

**Files:**
- Create in `web/src/components/ui/`: `Card.tsx`, `List.tsx` (ListGroup + ListRow), `IconTile.tsx`, `SectionHeader.tsx`, `PageHeader.tsx`, `Amount.tsx`, `StatTile.tsx`, `Button.tsx`, `Segmented.tsx`, `EmptyState.tsx`, `ProgressBar.tsx`, `Badge.tsx`, `index.ts` (re-exports all)
- Create: `web/src/app/ui-preview/page.tsx`

**Interfaces (Produces, all accept `className?: string`):**
- `Card({ padding?: "none"|"sm"|"md" = "md", as?: "section"|"div" = "section", children })`: `surface rounded-card`; sm = `p-3`, md = `p-4`.
- `ListGroup({ children })`: `surface rounded-card overflow-hidden divide-y divide-line`.
- `ListRow({ icon?: ReactNode; title: ReactNode; subtitle?: ReactNode; trailing?: ReactNode; href?: string; onClick?: () => void; chevron?: boolean })`: renders `Link` if href, `button` if onClick, else `div`; min-h-14, `px-3.5 py-3`, `active:bg-[var(--press)]`; the chevron uses `rtl:rotate-180`.
- `IconTile({ children; tone?: Tone = "neutral"; size?: 30|34|40 = 34 })`: `rounded-tile grid place-items-center`, bg from tone (`bg-tint-*`, neutral → `bg-[var(--panel-soft)]`). Import `Tone` from `@/lib/tx-tone`.
- `SectionHeader({ title: ReactNode; hint?: ReactNode; action?: { label: string; href: string } })`: `text-section` title; hint uses existing `Hint`; action is `text-body-sm font-bold text-[var(--accent-b-text)]`.
- `PageHeader({ title: ReactNode; subtitle?: ReactNode; backHref?: string; trailing?: ReactNode })`: `page-title` h1; back arrow `rtl:rotate-180`.
- `Amount({ amount: number; currency: string; locale: "ar"|"en"; visible?: boolean = true; tone?: "pos"|"neg"|"muted"|"auto"|"none" = "none"; signed?: boolean; className? })`: wraps `PrivateMoney`; `auto` = pos if amount ≥ 0 else neg; `signed` passes `extraSign` "+"/"−"; adds `amount font-bold tabular-nums`; when `visible=false` no tone class.
- `StatTile({ label: ReactNode; value: ReactNode; sub?: ReactNode; tone?: "pos"|"neg"|"warn"|"none" })`: `rounded-control bg-[var(--panel-soft)] p-3`; label `text-caption text-muted`; value `text-lg font-bold`.
- `Button({ variant?: "primary"|"secondary"|"ghost"|"danger" = "primary"; size?: "md"|"lg" = "md"; block?: boolean; loading?: boolean } & ButtonHTMLAttributes)`: `rounded-control font-bold min-h-11` (lg `min-h-13 text-body`); primary `bg-[var(--cta-bg)] text-[var(--cta-fg)]`; secondary `surface`; ghost transparent with `text-[var(--accent-b-text)]`; danger `bg-neg text-white`; `disabled:opacity-50`; loading shows a spinner and sets `aria-busy`.
- `Segmented<T extends string>({ value: T; onChange: (v: T) => void; options: { value: T; label: ReactNode; icon?: ReactNode }[]; ariaLabel: string })`: uses existing `seg`/`seg-item`/`seg-active` with `grid-cols-{n}` set inline via `style={{gridTemplateColumns:`repeat(${n},minmax(0,1fr))`}}`; each option has `aria-pressed`.
- `EmptyState({ icon: ReactNode; title: ReactNode; action?: ReactNode })`.
- `ProgressBar({ value: number; max: number; tone?: "accent"|"pos"|"warn"|"neg" = "accent" })`: h-2 track `bg-[var(--panel-soft)]`, fill width clamped 0–100%; has `role="progressbar"` with aria values.
- `Badge({ children; tone?: Tone = "neutral" })`: `rounded-full px-2 py-0.5 text-caption font-semibold` on tint.
- `ui-preview/page.tsx`: client page rendering every component in every variant with sample data, using `useI18n()` for locale. At the top of the module, `if (process.env.NODE_ENV === "production") notFound()` inside the component. Check `node_modules/next/dist/docs/` for `notFound` usage in this Next version before writing it.

- [ ] **Step 1:** Write the components. Each file stays under ~80 lines, and none fetches data.
- [ ] **Step 2:** Run `npx tsc --noEmit`. Expected: no errors.
- [ ] **Step 3:** Run `node scripts/ui-audit.mjs src/components/ui/*.tsx --strict`. Expected: every line shows 0/0/0, exit 0.
- [ ] **Step 4:** Run `npm run build`. Expected: success, and the `/ui-preview` route listed.
- [ ] **Step 5: Commit** `feat(web): add shared ui components and dev preview page`

### Task 5: Shared chrome polish (nav, sheet, dialog, toast, hint)

**Files:**
- Modify: `web/src/components/BottomNav.tsx:150-260`, `BottomSheet.tsx`, `ConfirmDialog.tsx`, `Toast.tsx`, `Hint.tsx`

**Interfaces:** Consumes Task 2 classes. Produces no new API; props are unchanged.

- [ ] **Step 1: BottomNav.** Make these changes:
  - `ul` becomes `rounded-hero`.
  - Tab labels go from `text-[0.65rem]` to `text-caption`.
  - Active tab gets a soft pill behind the icon (`bg-[color-mix(in_srgb,var(--accent-b)_14%,transparent)] rounded-control px-3 py-1`) in place of the 1px dot.
  - The ＋ button goes from `rounded-full h-14 w-14` to `rounded-card h-14 w-14` and keeps the `-mt-7` lift, `fab` colors and `shadow-md`.
  - Keep `isCurrent`, offline logic, aria attributes, hrefs and order unchanged.
- [ ] **Step 2: BottomSheet / ConfirmDialog / Toast / Hint.** Replace ad-hoc radii with `rounded-hero` (sheet top, dialog) or `rounded-card` (toast). Replace hard-coded palette colors with tokens (`text-neg` for destructive, `text-muted`). Raise any text under 12px to `text-caption`. No behavior changes.
- [ ] **Step 3:** Run `node scripts/ui-audit.mjs src/components/BottomNav.tsx src/components/BottomSheet.tsx src/components/ConfirmDialog.tsx src/components/Toast.tsx src/components/Hint.tsx --strict`. Expected: exit 0.
- [ ] **Step 4:** Run `npx tsc --noEmit && npm test && npm run build`. Expected: all pass.
- [ ] **Step 5: Commit** `feat(web): polish bottom nav and shared overlays with new tokens`

### Task 6: Visual check and hand-off

- [ ] **Step 1:** Start the app with `npm run db:up`, then `npm run api` and `npm run web` in the background. Copy `.env.example` files if no `.env` exists.
- [ ] **Step 2:** Open `/ui-preview` and Home at 390px wide in the light, dark, rose and midnight themes, in English and Arabic. Take screenshots.
- [ ] **Step 3:** Confirm each of these:
  - The nav's active state is visible in all 4 themes.
  - The ＋ button lines up with the tab row.
  - Arabic mirrors correctly: chevrons point the right way and amounts stay LTR.
  - Offline-blocked tabs are still dimmed (DevTools offline).
- [ ] **Step 4:** Show the screenshots to the user and wait for approval before Phase 1 (Home).
