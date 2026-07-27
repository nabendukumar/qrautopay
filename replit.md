# Telegram QR Rewards Bot

Telegram bot for QR request handling, admin review, user balances, withdrawals, and referrals.

## Run & Operate

- `pnpm --filter @workspace/api-server run dev` — run the API server (port 5000)
- `pnpm run typecheck` — full typecheck across all packages
- `pnpm run build` — typecheck + build all packages
- `pnpm --filter @workspace/api-spec run codegen` — regenerate API hooks and Zod schemas from the OpenAPI spec
- `pnpm --filter @workspace/db run push` — push DB schema changes (dev only)
- Required env: `DATABASE_URL` — Postgres connection string
- Required secret: `TELEGRAM_BOT_TOKEN`
- Required env: `TELEGRAM_ADMIN_CHAT_ID` — numeric Telegram chat ID for admin notifications
- Render Blueprint: `render.yaml` (use a Worker because Telegram long polling must stay continuously running)

## Stack

- pnpm workspaces, Node.js 24, TypeScript 5.9
- API: Express 5
- DB: PostgreSQL + Drizzle ORM
- Validation: Zod (`zod/v4`), `drizzle-zod`
- API codegen: Orval (from OpenAPI spec)
- Build: esbuild (CJS bundle)

## Where things live

- `artifacts/api-server/src/lib/telegram-bot.ts` — Telegram long-polling handlers and workflows
- `lib/db/src/schema/index.ts` — bot users, QR requests, and withdrawals

## Architecture decisions

- Uses direct Telegram Bot API long polling, so no Telegram connector or public webhook is required.
- Wallet amounts are stored in INR paise; USDT is displayed at the requested fixed 100 INR = 1 USDT rate.
- QR earnings are credited only after the admin approves a request; declined withdrawals refund the reserved balance.

## Product

- English and Chinese onboarding
- QR request timer and admin link forwarding
- Admin approve/decline controls for QR requests and withdrawals
- INR/USDT withdrawal account collection with ₹200/$2 minimum
- Referral links and QR-rate increases at 10-referral tiers

## User preferences

_Populate as you build — explicit user instructions worth remembering across sessions._

## Gotchas

- Run `pnpm --filter @workspace/db run push` after schema changes.
- Restart the API workflow after changing bot code or environment variables.
- On Render, add `DATABASE_URL`, `TELEGRAM_BOT_TOKEN`, and `TELEGRAM_ADMIN_CHAT_ID`; the included Blueprint provisions the database and prompts for the two Telegram values.

## Pointers

- See the `pnpm-workspace` skill for workspace structure, TypeScript setup, and package details
