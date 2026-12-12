# Personal space UI refresh — design

Date: 2026-12-11 · Branch: `iikareem/enhance-ui` · Status: awaiting approval

## 1. Why

Fin Vault works well, but the screens were built one feature at a time and it shows:

- **Colors ignore the theme.** Home has ~130 hard-coded Tailwind colors (`text-stone-800`, `bg-emerald-50`, `text-red-800` …) against 53 theme tokens; Add and Gold are similar. Dark mode only works through a long patch list in `globals.css` (`html.dark .text-stone-900 {…}`), and the other 9 themes (Rose, Sand, Grape, Midnight …) get no patches at all, so cards and text clash with the theme.
- **Text too small.** ~100 places use 9–11px text (most in Analytics and Gold). Hard to read on a phone.
- **No shared shapes.** ~10 different corner radii (`rounded-2xl`, `rounded-[1.35rem]`, `rounded-[1.75rem]`, `rounded-[1.15rem]` …). Shared utilities exist (`list-row`, `soft-card`) but are used 3 times and once; every page hand-builds its own cards.

Goal: a **modern, calm, colorful-where-it-matters** look that is consistent on every Personal screen and correct in all 11 themes, in English and Arabic (RTL).

## 2. Rules (goals, non-goals, anti-goals)

**Goals**
- One visual language across all Personal screens: same cards, lists, headers, buttons, numbers.
- Every color comes from theme tokens → every theme and dark mode look intentional.
- Minimum readable text: nothing below 12px.
- Feels modern: big clear balance, colorful theme-driven balance card, clean grouped lists with colored icon tiles, clear active states.

**Non-goals**
- No new features, no removed features, no API changes.
- No change to section order on any screen. (Home order stays: balance → month limit → Spend/Income/Move → active trip → Money tools → Latest.)
- No change to the order of anything **inside** a section either: every field, button, row and label stays where it is today. Each element is only restyled in place (colors, spacing, shape, text size). No new sections, no merged or split cards, no moved items.
- No change to navigation: bottom nav keeps the same 5 items in the same order; routes unchanged.
- House-only UI (`between`, `with-house`, `family`, `more`, house branches inside shared pages) is out of scope. `HOUSE_BOOKS_ENABLED` stays `false`. House branches must keep compiling, but they are not restyled.

**Anti-goals** (a failure even if it "works")
- Any theme looking broken (unreadable text, white cards on dark, clashing accent).
- Arabic/RTL layout regressions (numbers flipping, icons on the wrong side).
- Users losing something they had: a field, a button, a hint, a link, the hide-money eye, offline behavior.
- iOS scroll/jank regressions (keep the existing "no backdrop-filter" rules on chrome/nav).

## 3. Approaches considered

| | Approach | Trade-off |
|---|---|---|
| **1 ✅ chosen** | **Foundation first, then screen by screen.** New tokens + shared components, then move each screen onto them. | Most work, but every screen ends consistent and theme-correct; each step ships on its own. |
| 2 | Redesign only Home, Add, Days, Analytics. | Fast visible win, but the rest looks older beside them; hard-coded colors stay elsewhere. |
| 3 | Reskin via `globals.css` only. | Cheapest, but cannot fix hard-coded colors, small text or crowded layouts. |

The user picked **1**.

## 4. Visual direction (approved in mockups)

Chosen: **"A · Calm & clean" + B's colorful balance card + colored icon tiles.** Mockups: `.superpowers/brainstorm/25124-1797021587/content/visual-style-v2.html`, `tools-and-add.html`, `home-full-order.html` (local only, git-ignored).

- **Balance card (hero):** keeps the theme gradient (`--wallet-b`, already defined per theme), white text, one soft decorative circle, big 30px/800 number, two frosted sub-tiles (Current, Savings), eye button top-right.
- **Surfaces:** flat cards — `--surface-bg`, 1px `--surface-border`, a very soft shadow. No gradients except the hero.
- **Lists:** one grouped card with hairline dividers between rows (iOS-settings style), not a stack of separate floating boxes.
- **Icon tiles:** 34px rounded square, emoji on a soft tinted background. Tint follows meaning (see tones).
- **Numbers:** tabular figures, income green `+`, spend red `−`, track-only muted. Bold weight, never tiny.
- **Section headers:** title left (15–17px, 700), small accent "See all / All tools" link right.
- **Primary buttons:** solid `--cta-bg`; secondary: surface card with border; the one main action per screen is clearly the strongest.
- **Segmented controls:** one rounded bar, active option a solid pill (Add type switch, Paid from, period pickers).
- **Bottom nav (light polish only):** same tabs/order. Active tab: accent color + small underline bar; ＋ becomes a solid rounded-square CTA; shape matches the cards.

## 5. Foundation (design tokens)

All added to every theme block in `web/src/app/globals.css` (light-ish themes get light values, `dark`/`midnight` get dark values).

**Radius scale** (replaces all ad-hoc `rounded-[…]`):
| token | value | use |
|---|---|---|
| `--r-sm` | 10px | icon tiles, badges |
| `--r-md` | 14px | inputs, buttons, chips, inner tiles |
| `--r-lg` | 20px | cards, list groups |
| `--r-xl` | 24px | balance card, bottom sheets |
Pills stay `9999px`.

**Type scale** (Tailwind classes via `@utility` or plain classes):
| role | size / weight |
|---|---|
| caption (dates, hints, labels) | 12px / 500 — the minimum |
| body-sm | 13px / 500 |
| body | 15px / 500 |
| section title | 16px / 700 |
| page title | existing `page-title` (clamp 1.35–1.85rem / 800) |
| hero number | clamp(1.75rem, 8vw, 2.25rem) / 800, `letter-spacing: -0.02em` |

**Semantic colors** (new, per theme):
- `--pos` (income/gain), `--neg` (spend/loss), `--warn` (needs attention), `--pos-soft`, `--neg-soft`, `--warn-soft`.
- Tone tints for icon tiles: `--tint-red`, `--tint-green`, `--tint-amber`, `--tint-sky`, `--tint-violet` (light tints on light themes; deep low-saturation tints on dark).
- Existing tokens stay (`--accent-b`, `--cta-*`, `--muted`, `--panel-soft`, `--wallet-b` …).

**Clean-up:** once screens stop using hard-coded `stone/emerald/red/sky/amber` classes, delete the `html.dark .text-stone-* / .bg-white …` patch list. Only delete a rule after a grep shows no remaining Personal-screen user (house branches that still use them keep the rule).

## 6. Shared components (new, in `web/src/components/ui/`)

Small, presentational, no data fetching. Each accepts `className` and works in RTL (logical `ms/me/ps/pe/start/end` only).

| Component | What it is |
|---|---|
| `Card` | surface + `--r-lg` + padding variants (`sm`/`md`/`none`). |
| `ListGroup` + `ListRow` | grouped card with dividers. Row slots: `icon`, `title`, `subtitle`, `trailing` (amount/chevron), optional `href`/`onClick` (renders `Link`/`button` with press state). |
| `IconTile` | emoji/svg in a tinted rounded square; `tone: red\|green\|amber\|sky\|violet\|neutral`; sizes 30/34/40. |
| `SectionHeader` | title + optional hint + optional action link. |
| `PageHeader` | page title + subtitle + optional back link / trailing action. Replaces ad-hoc `h1`s. |
| `Amount` | wraps existing `Money`/`PrivateMoney`; `tone: pos\|neg\|muted\|auto` + sign; tabular. |
| `StatTile` | label + big value + optional delta/sub line (used in Analytics, Gold, Goals summaries, Tools rail). |
| `Button` | `primary` / `secondary` / `ghost` / `danger`, sizes `md`/`lg`, full-width option, loading state. |
| `Segmented` | thin wrapper over existing `seg`/`seg-item`/`seg-active` styles with the new radius. |
| `EmptyState` | icon + one line + optional action. |
| `ProgressBar` | track + fill, tone aware (month limit, goals, travel limit, bills). |
| `Badge` | small pill (e.g., "Track only", "Savings", "On trip"). Min 12px text. |

Existing components get restyled to the tokens, not rewritten: `BottomNav`, `BottomSheet`, `ConfirmDialog`, `Toast`, `Hint`, `LimitBar`, `CategoryPicker`, `DateField`, `MonthSoftLimitCard`, `MoneyToolsHomeCard`, `ActiveTravelHomeCard`, `CashWithdrawalChart`, `GoldPriceChart`, `settings/SettingsChrome`.

**Category icons:** `labelFor` in `web/src/lib/i18n.ts` already prefixes category names with an emoji. Add a sibling helper `categoryParts(cat, locale, t) → { emoji, label }` so rows can put the emoji in an `IconTile` and the text in the title. `categoryLabel` stays unchanged for every existing caller.

**Icon tint rule (transactions):** income → green, spend → red, savings spend → amber, transfer/withdraw → sky, track-only → neutral. Tools: Goals green, Bills amber, Gold amber, Outside loans sky, Travels violet, Charity red, Cash withdrawals sky.

## 7. Screens and order of work

Each phase is one or more commits and is checked by the user before moving on.

| Phase | Scope |
|---|---|
| **0 · Foundation** | tokens in all 11 themes, type/radius utilities, `components/ui/*`, `categoryParts`. Bottom nav polish. No screen changes yet except nav. |
| **1 · Home** (`app/page.tsx`, Personal branch) | hero card, month limit card, Spend/Income/Move, active trip card, Money tools rail (colored icon tiles + status line), Latest grouped list, month cashflow sheet. Same order. |
| **2 · Add** (`app/add/page.tsx`, Personal modes) | 4-type segmented bar, big centered amount, Paid from segmented, category picker styling, date/note and every other existing field restyled, solid Save. All fields kept, Move/Withdraw "from/to" pickers included. |
| **3 · Days** (`app/history/page.tsx`) | day header, grouped day list with icon tiles, totals as stat tiles. |
| **4 · Analytics** (`app/analytics/*` incl. `category-log`, `savings-log`) | stat tiles, chart wells on tokens, no text under 12px, period split cards. |
| **5 · Money tools** | `tools`, `goals`, `gold`, `commitments`, `outside-loans`, `travels`, `travels/[id]`, `charity`, `cash-withdrawals`, `net`, `income`. |
| **6 · Profile & settings** | `profile` + `account`, `appearance`, `money`, `categories`, `habits`, `privacy`, `security`, `activity`; `SettingsChrome`. |
| **7 · Auth & clean-up** | `login`, `register`; remove dead dark-mode patches; final grep for hard-coded palette classes and sub-12px text in Personal code. |

## 8. Constraints

- Next.js 15.5 App Router + React 19 + Tailwind v4 (`@theme`, `@utility` in `globals.css`). Per `web/AGENTS.md`, check `node_modules/next/dist/docs/` before using any Next API that's unfamiliar. This work is mostly CSS and presentational components, so there's little Next API surface.
- No new runtime dependencies (no UI kit, no icon library). Emoji + existing inline SVGs only.
- Keep `PrivateMoney` behavior (hide money) everywhere an amount shows today.
- Keep offline mode behavior on Home and Add (`offlineMode` branches).
- RTL: use logical properties; amounts keep `amount`/`money-row` isolation so numbers never flip.
- Keep the iOS notes in `globals.css` (opaque chrome, no backdrop-filter on nav/toasts).

## 9. How each phase is verified

- `npm run lint` and `npm run build` in `web/` pass (deps must be installed first; `node_modules` is absent in this worktree).
- Grep checks for the screens touched in that phase: no `text-[9px|10px|11px]`, no `rounded-[…]` ad-hoc radii, no hard-coded `stone|emerald|red|sky|amber|indigo` color classes in the Personal branch.
- Visual check: run `npm run db:up`, `npm run api`, `npm run web`, and look at each changed screen at 390px width in **Light, Dark, Rose, Midnight**, in **English and Arabic**. Screenshots are shared with the user before the next phase starts.
- Behavior spot-check per screen: every button, link, sheet and form submit still does what it did.

## 10. Left to the builder

- Exact padding values inside components, provided they're consistent and on a 4px grid.
- Exact tint hex values per theme, provided text on them passes WCAG AA (4.5:1) and they read as the intended hue.
- Splitting very large page files into local sub-components while restyling is allowed when it makes the change clearer, but it is not required. No behavior changes.
- Whether a screen-specific piece becomes a shared `ui/` component (only if used on 2+ screens).
