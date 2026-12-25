# iPhone Widget Summary Implementation Plan

**Goal:** Serve the fixed widget contract at GET /api/v1/widget-summary with a revocable, single-purpose token.

**Architecture:** A new `api/src/widget` module: a pure calculator, a read-only data service with cache and rate limit, and a token service. The web app gets a token card and small proxy fixes.

**Tech Stack:** NestJS 11, Prisma 6, Next.js 15. No new dependencies.

**Spec:** docs/superpowers/specs/2026-12-25-iphone-widget-summary-design.md

**Execution:** inline, in the main session. No commits, pushes or deployments.

## Global constraints

- Contract names, types, limits and error shape are fixed.
- The widget request performs no database writes and never calls MonthSoftLimitsService.
- The raw token is never stored or logged.

## Review focus

- Cairo midnight while the server is on UTC: the Cairo day and its budget month win.
- Two accounts requesting within the cache window: each sees only its own data.
- A token revoked while its response is cached: 401 at once.
- Paying a bill today: the main value does not move.
- Long or Arabic bill names: cut to 30 characters without breaking a character.

## Tasks

- [x] 1. Calculator. `widget-summary.ts`: `buildWidgetSummary(input: WidgetInput): WidgetSummary`.
      Test first in `widget-summary.spec.ts`: 160/280 example, bill paid today,
      no income, overspent, change, trend, items order and limits, Arabic.
- [x] 2. Token storage. `WidgetToken` model, additive migration, `widget-token.service.ts`
      (`status`, `create`, `revoke`, `resolve`), removal in `purgeUserData`.
- [x] 3. Endpoint. `widget.service.ts` (queries, 5 min cache, 60/hour), `widget.controller.ts`,
      `widget-error.filter.ts`, `widget.module.ts`. HTTP tests in `widget.http.spec.ts`
      for auth, isolation, cache, limit, 403, 500 and no writes.
- [x] 4. Web. Proxy header and error handling with a test, widget card in
      Profile > Security, en and ar text.
- [x] 5. Verify. API and web tests, both builds, and the migration plus a real request
      against a disposable Postgres if Docker can run.
