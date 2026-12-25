# iPhone widget summary endpoint: short design

Status: approved by Kareem on 2026-12-25.

## Intent

Kareem wants to glance at the phone and know what is safe to spend today, see
the next bill, and log a spend in one tap. Another AI builds the iOS side, so
the JSON contract supplied on 2026-12-25 is fixed: names, types, structure,
limits and errors stay exactly as written.

Goals: one read-only endpoint, one revocable token, honest numbers.
Non-goals: iOS code, the family space, writing data from the widget.
Anti-goals: showing money the user does not have; a widget refresh changing data.

## Approaches

1. **Dedicated `widget` module that calculates from read-only queries (picked).**
   One extra calculation to maintain, but it can never write.
2. Reuse `MonthSoftLimitsService.getStatus`. Rejected: it runs the month-start
   sweep, which moves money from Current to Savings.
3. Let the client combine existing endpoints. Rejected: it needs a full login
   token on the phone and does not meet the contract.

## Calculation

Scope: the token owner's personal space, current budget month, Africa/Cairo day.

- everydayToday = today's outflow from Current, excluding commitment payments
- pool = income - save target - (month outflow to date - everydayToday) - unpaid bills
- daysLeft = days to the end of the budget month, including today
- goal = max(0, pool / daysLeft); value = goal - everydayToday (may be negative)
- Income and outflow use the month plan's existing category and wallet rules.
- Cash withdrawals from Current count as spending on the day they are taken out,
  as in the month plan. TRACK entries do not count, so cash is not counted twice.
- Entries dated after today are ignored.
- Unpaid bills: current-month commitments that are due or overdue. Excludes paid,
  skipped, scheduled and closed ones, and any charged to Savings.
- No save target counts as 0.
- No income logged: value 0, goal null, status warning.
- Amounts are rounded to 2 decimals.

## Fields

- title: "Safe to spend". unit: "left today". format: currency.
  currency: the personal space's currency. Text follows the user's en/ar locale.
- change: everyday spend over the last 7 full days vs the previous 7.
  good = did not rise. null when the previous 7 days total 0.
- status, first match wins: no income = warning; pool less today's everyday
  spending below 0 = critical; a bill overdue = warning; today's allowance
  exceeded = warning; otherwise ok.
- trend: everyday spend for 7 days ending today, oldest first.
- items: unpaid bills overdue or due within 3 days, soonest first, at most 5.
  Overdue = critical, today or tomorrow = warning, otherwise ok. Bills charged to
  Savings are listed even though they do not reduce the main number.
- items[].url: /commitments. open_url: /add. Both absolute, built from WEB_ORIGIN.
- Text is cut to the contract's character limits.

## Token

- New additive table WidgetToken: userId (unique), SHA-256 hash (unique),
  createdAt. The raw token is 32 random bytes with an fvw_ prefix.
- One active token per user; creating a new one replaces the old one.
- Create, status and revoke routes need the normal signed-in session.
- UI: an iPhone widget card in Profile > Security. The token is shown once.
- Not a JWT, so every other endpoint rejects it. The widget endpoint accepts
  nothing but a widget token.
- Deleted with the user, and also by the admin "delete data only" action.

## Behaviour

- Public URL /api/v1/widget-summary; the web proxy maps it to the API's
  /v1/widget-summary.
- The token is checked in the database before the cache, so revoking is immediate.
- Cache: in memory, 5 minutes, keyed by token hash. Limit: 60 requests per hour
  per token, cached responses included. Both assume one API instance and reset on
  restart.
- Responses to the client carry Cache-Control: private, no-store.
- Errors use the contract's shape on this endpoint only. 403 is returned when the
  owner has no personal space.
- The proxy must forward Retry-After and Cache-Control, and return the contract's
  500 shape for this path when the API is unreachable.
- The token is never logged.

## Tests

Valid, missing, malformed and revoked tokens; login JWT rejected here and widget
token rejected elsewhere; no data; account isolation, including the cache; rate
limit and Retry-After; skipped, paid, scheduled and Savings bills; paying a bill
today leaves the value unchanged; no income; overspent; custom budget start day;
Cairo midnight; Arabic text limits; no writes during a request.

## Release

Additive migration, deployed with the API before the web change. WEB_ORIGIN must
be the public https URL in production. No commit, push or deployment without
Kareem's request.
