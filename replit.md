# Penguin Sticker Uploader

A Telegram animated-sticker repair studio that replaces the original mascot layer with a centered upright penguin and publishes the repaired pack through a configured bot.

## Run & Operate

- `pnpm --filter @workspace/api-server run dev` — run the API server (port 5000)
- `pnpm run typecheck` — full typecheck across all packages
- `pnpm run build` — typecheck + build all packages
- `pnpm --filter @workspace/api-spec run codegen` — regenerate API hooks and Zod schemas from the OpenAPI spec
- `pnpm --filter @workspace/db run push` — push DB schema changes (dev only)
- Required env: `DATABASE_URL` — Postgres connection string

## Stack

- pnpm workspaces, Node.js 24, TypeScript 5.9
- API: Express 5
- DB: PostgreSQL + Drizzle ORM
- Validation: Zod (`zod/v4`), `drizzle-zod`
- API codegen: Orval (from OpenAPI spec)
- Build: esbuild (CJS bundle)

## Where things live

- `artifacts/sticker-penguin-uploader/src/App.tsx` — the browser workflow for adding, repairing, reviewing, and publishing sticker files
- `artifacts/api-server/src/lib/sticker-transform.ts` — gzipped Lottie/TGS replacement logic and the no-hands penguin vector
- `artifacts/api-server/src/routes/stickers.ts` — guide and processing endpoints
- `artifacts/api-server/src/routes/telegram.ts` — bot status, sticker-set creation, and sticker uploads
- `lib/api-spec/openapi.yaml` — source of truth for generated API hooks and validation schemas
- `attached_assets/IMG_8375_1787105092334.jpeg` — supplied penguin reference image used in the studio

## Architecture decisions

- Sticker bytes are sent as base64 JSON and kept in memory during a repair session; no sticker files are persisted in the database.
- TGS processing replaces a named mascot layer in place, preserving the surrounding Lottie layers and animation timing.
- The replacement mascot is vector artwork with no hands or flippers, so it remains transparent and Telegram-native inside the animation.
- Telegram pack names are normalized and suffixed with the configured bot username to satisfy Telegram's sticker-set naming rules.

## Product

- Checks the configured Telegram bot connection.
- Accepts up to 50 original `.tgs` animated stickers, processes them in a visible queue, and reports whether the source layer was removed.
- Collects pack title, pack short name, and Telegram owner user ID before publishing a new animated sticker set.

## User preferences

- Keep the penguin upright, centered, transparent, and free of hands/flippers in processed stickers.

## Gotchas

- Telegram animated stickers must be `.tgs` files on a 512 × 512 canvas and no larger than 512 KB each.
- Telegram requires the numeric owner user ID when creating a new sticker set; the UI intentionally does not guess or prefill it.
- If the OpenAPI spec changes, run `pnpm --filter @workspace/api-spec run codegen` before typechecking or using generated hooks.

## Pointers

- See the `pnpm-workspace` skill for workspace structure, TypeScript setup, and package details
