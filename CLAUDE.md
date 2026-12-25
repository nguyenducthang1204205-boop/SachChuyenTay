# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

Sách Chuyền Tay is a used-book store. It is an npm-workspaces monorepo (Node ≥ 22.12, see `.nvmrc`) with three packages:

- `apps/api` (`@sct/api`): REST API. Express 5 + Drizzle ORM + SQLite (Cloudflare D1 in production, libsql locally).
- `apps/web` (`@sct/web`): Vite + TypeScript multi-page app. It contains both the storefront and the admin area. No UI framework.
- `packages/shared` (`@sct/shared`): Zod schemas, DTO types and pure business rules shared by web and api.

UI text, error messages and code comments are written in Vietnamese. Keep that convention.

## Commands

```bash
npm install
npm run dev              # api :4000 (tsx watch) + web :5173 (Vite, proxies /api → :4000)
npm run check            # lint + typecheck + test (same as CI in .github/workflows/ci.yml)
npm run lint             # eslint (flat config, eslint.config.js)
npm run format           # prettier (printWidth 120, embeddedLanguageFormatting OFF)
npm run typecheck        # tsc --noEmit in every workspace
npm test                 # all workspaces
npm run build            # apps/api/dist (esbuild via scripts/build.mjs) + apps/web/dist (Vite)
```

Single test file or test name (Vitest):

```bash
npm test -w @sct/api -- test/admin.test.ts
npm test -w @sct/api -- -t "idempotency"
npm test -w @sct/shared
```

Database (run from the root, or with `-w @sct/api`):

```bash
npm run db:generate                 # after editing apps/api/src/db/schema.ts → new SQL in src/db/migrations/
npm run db:migrate | db:seed
npm run db:reset -w @sct/api        # wipe + reseed the local dev DB (refuses in production)
npm run cf:dev                      # Worker + local D1/R2 via wrangler on http://localhost:8788 (8787 is taken on this machine)
```

- Pages: storefront at http://localhost:5173; admin at http://localhost:5173/admin.html. The dev admin account is `admin@sachchuyentay.vn` / `admin12345`. It is created automatically outside production only; production requires `ADMIN_EMAIL` and `ADMIN_PASSWORD`.
- Database:
  - Node uses SQLite through libsql. `DATABASE_URL` defaults to `file:.data/sct.db`; tests use `:memory:`.
  - Cloudflare uses D1 through the `DB` binding.
  - Both share one schema and one migrations folder.
  - Column conventions: timestamps are `integer` ms (`mode: "timestamp_ms"`), arrays are JSON text, booleans are 0/1.
- Startup (Node only):
  - Migrations run automatically (`DB_AUTO_MIGRATE`).
  - Reference data (categories, book conditions, coupons) is always inserted if missing.
  - Sample books are seeded when the DB is empty (`DB_SEED_IF_EMPTY`, on by default outside production).
- Config: `apps/api/src/config/env.ts` validates all environment variables and fails fast. `apps/api/.env.example` documents them.
- Do not edit a migration that has already been generated; generate a new one instead.

## Architecture

### Shared contract (`packages/shared`)

- **Export model:** the package exports TypeScript **source** (`"exports": "./src/index.ts"`) and has no build step. Vite and tsx consume it directly. The API production build bundles it (`noExternal`-style, via `apps/api/scripts/build.mjs`).
- **Import paths:** imports across all packages use `.js` extensions with `moduleResolution: Bundler`.
- **Request schemas:** every request body and query is defined once as a Zod schema in `contracts/*.ts`. The API validates with it (`parseInput(schema, req.x, "body")`), and web forms validate with the same schema via `ui/forms.ts` / `schema.shape.<field>`. Error messages are therefore identical on both sides.
- **Money logic:** `calculateTotals` (free-shipping threshold, coupon %, savings) is the single source of money logic.
  - Shipping fee and free-shipping threshold are admin settings (`ShippingSettings`, table `settings` key `shipping`, `modules/settings`; Admin → Cài đặt). The server passes them into every quote/order; `FREE_SHIPPING_THRESHOLD` / `SHIPPING_FEE` in `constants.ts` are only the defaults. The web reads them through `stores/shipping.store.ts` (`GET /settings/shipping`, cached in localStorage).
  - The server always recomputes prices and stock; it never trusts client totals.
  - The client uses the same function only for instant display.
- **List param types:** `z.input` of `z.coerce.number()` is `unknown`, so client-side list param types use the `ListParams<T>` helper in `contracts/admin.ts` instead of raw `z.input`.

### API (`apps/api/src`)

- **Request flow:** `main.ts` → `bootstrap.ts` (DB → migrate → reference data → sample books → ensure initial admin → container → app) → `app.ts` (middleware, routes, error handler). Tests reuse `bootstrap` through `test/helpers.ts#createTestApp()`, which boots a fresh in-memory SQLite (`DATABASE_URL=:memory:`) with migrations and seed.
- **Dependency injection:** `container.ts` is the only composition root (manual DI). A new module needs:
  - a repository (interface + Drizzle adapter);
  - a service that depends only on the interface;
  - a `*.routes.ts` router factory;
  - wiring in `container.ts` and `app.ts`.
- **Modules:** `modules/<feature>/` contains `catalog`, `checkout` (cart quote, orders, customer orders, admin order management), `payment` (VNPay), `account` (customer accounts), `buyback`, `newsletter`, `auth` (admin), `dashboard`, `media`, `health`. The public read side and admin write side are separate files (e.g. `catalog.repository.ts` vs `catalog-admin.repository.ts`).
- **Writes without transactions:** D1 has no interactive transactions, so `BEGIN…COMMIT`, `db.transaction()` and `SELECT … FOR UPDATE` are unavailable. Multi-step writes go in **one `db.batch([...])`**, which is atomic: if one statement fails, the whole batch rolls back.
  - **Placing an order** (`DrizzleOrderRepository.place`) runs one batch: stock decrement, order insert, item inserts. The `CHECK (stock >= 0)` constraint is the overselling guard: a violation surfaces as `StockConflictError`, and a duplicate `Idempotency-Key` surfaces as `DuplicateOrderError`.
  - **Changing order status** (`transitionStatus`) uses optimistic locking. Each statement is conditioned on `status = <previous>`, and the call returns `false` if another admin changed the order first.
  - **Batch statements must be query builders** (`insert`/`update`/`delete` plus `sql` expressions). Drizzle's D1 driver rejects `db.run(sql\`…\`)` inside a batch, and the libsql tests won't catch it.
  - **Parameter limit:** D1 allows at most 100 bound parameters per statement. Pass lists as one JSON parameter with `inList()` from `db/sql.ts`, which uses `json_each`. Use `likeEscaped()` for LIKE, since SQLite has no default escape character.
- **Errors:**
  - Services throw `core/errors.ts` subclasses (`NotFoundError`, `ValidationError`, `OutOfStockError`, `InUseError`, `BusinessRuleError`, `UnauthorizedError`…).
  - `core/http/problem.ts` maps them to RFC 9457 `application/problem+json`, adding `code` (from `ERROR_CODES` in shared), `errors[]` and `requestId`.
  - Express 5 forwards async throws on its own, so routes need no try/catch.
- **Orders:**
  - `POST /orders` honours an `Idempotency-Key` header: a repeat with the same key returns the existing order with 200.
  - Order status changes must follow `ORDER_TRANSITIONS` in shared.
- **Search:** accent-insensitive search uses the `books.search_text` column, built by `catalog.search.ts#buildSearchText`. Recompute it whenever title, author, publisher, tags or the category name change; `CatalogAdminService` already does this.
- **Customer accounts (`modules/account`):**
  - Separate from admin: tables `customers` / `customer_sessions`, cookie `sct_session` (HttpOnly, SameSite=Strict, `path=/api`). Token helpers are shared in `core/session-token.ts`; scrypt and `getDummyHash` live in `modules/auth/password.ts`.
  - `POST /orders` requires a customer session (`requireCustomer`); orders store `customer_id`. Customer order routes are under `/account/orders` (list, detail, cancel while `pending` and unpaid, start a new VNPay payment).
  - A duplicate email on register is a `ValidationError` on `body.email`, so the form shows it next to the field.
- **Payments (`modules/payment`):**
  - Checkout methods are `cod`, `bank`, `vnpay`; `PaymentService.availableMethods()` opens `bank` / `vnpay` only when configured (`BANK_BIN` + `BANK_ACCOUNT_NO` + `BANK_ACCOUNT_NAME`; VNPay keys).
  - **Bank transfer (VietQR):** `vietqr.ts` builds the EMVCo/NAPAS payload (TLV + CRC-16/CCITT-FALSE); the web draws it with `qrcode-generator` (`ui/bank-transfer.ts`). Transfer content is `transferContent(code)` (order code without "-"), also indexed in the order search text. Orders and customer order details carry `bankTransfer` while the order is `pending` and unpaid. An admin confirms receipt with `POST /admin/orders/:id/confirm-payment` (`confirmTransferPayment`, guarded: bank, not paid, not cancelled). Bank orders are never auto-cancelled.
  - `vnpay.ts` holds the pure VNPay 2.1.0 protocol (HMAC-SHA512 over sorted, form-encoded params; dates in GMT+7). VNPay is enabled only when `VNPAY_TMN_CODE` and `VNPAY_HASH_SECRET` are set; otherwise `/payments/methods` returns only `cod`.
  - Every "pay" click inserts a `payments` row with its own `txn_ref`. Results are trusted only with a valid signature and matching amount, and are applied once (`status = 'pending'` guard), in one batch with the order's `payment_status`.
  - Both the IPN (`/payments/vnpay/ipn`, always 200 + `{RspCode, Message}`) and the return page (`/payments/vnpay/return`) record results, because VNPay cannot reach the IPN on localhost.
  - `orders.payment_status` is `unpaid | paid | failed`. COD becomes `paid` when an admin marks the order `completed`.
  - Abandoned VNPay orders (no payment attempt for `VNPAY_EXPIRE_MINUTES` + 15 min) are cancelled and restocked by `CheckoutService.expireAbandonedPayments`: a `setInterval` in `main.ts`, a Cron Trigger (`scheduled` in `worker/index.ts`, `triggers.crons` in `wrangler.jsonc`) on Workers. Test the cron locally with `wrangler dev --test-scheduled` and `GET /cdn-cgi/handler/scheduled`. `bank` and legacy `momo` orders are never auto-cancelled.
- **Admin auth:**
  - Routes: `/api/v1/admin/auth/*` is public; everything else under `/api/v1/admin` passes through `requireAdmin`.
  - Sessions: rows in `admin_sessions`; the DB stores the SHA-256 of the token.
  - Cookie: `sct_admin` with HttpOnly, SameSite=Strict, `path=/api`, and Secure in production.
  - Passwords: hashed with scrypt (`modules/auth/password.ts`).
- **Images (`modules/media`):**
  - Storage goes through the `ObjectStorage` port (`core/storage/`). Adapters: R2 on Workers, `DiskObjectStorage` (`UPLOADS_DIR`, default `.data/uploads`) on Node, `MemoryObjectStorage` in tests (`UPLOADS_DIR=memory://`). `createContainer` requires `{ storage }`.
  - The browser compresses images before upload (`apps/web/src/lib/image.ts`). The server only checks size and detects the type from magic bytes; it accepts WEBP, JPEG and PNG, never SVG.
  - Keys are generated as `<covers|buyback>/<yyyy>/<mm>/<uuid>.<ext>`, and `isMediaKey` rejects anything else.
  - Book covers are public at `/images/covers/…` with immutable caching. Admins upload them with `POST /admin/uploads/cover`, sending a raw image body. Replacing a cover or deleting the book deletes the old object.
  - Buyback photos arrive as base64 data URLs inside the JSON body. That route has its own 3 MB JSON limit in `app.ts`; every other route keeps 64 KB. Admins view the photos through `/api/v1/admin/media/…`. If saving the request fails, the stored photos are deleted.
- **Rate limiting:** limits apply to write and login endpoints and are disabled when `NODE_ENV=test`. `createContainer(..., { rateLimiter })` takes a `RateLimiterFactory`: the default counts in memory, and the Worker plugs in Cloudflare's rate-limit binding.
- **Two runtimes, one Express app:**
  - Node: `main.ts` (dev, Docker).
  - Cloudflare Workers: `src/worker/index.ts`, configured in the root `wrangler.jsonc`. One Worker serves `apps/web/dist` as static assets and routes only `/api/*`, `/health/*`, `/images/*` and `/sitemap.xml` into Express via `handleAsNodeRequest` (`assets.run_worker_first`).
  - On Workers, the DB is D1 through the `DB` binding, created once per isolate in `worker/index.ts`.
  - Migrations never run inside the Worker. Use `wrangler d1 migrations apply DB --remote|--local`; `cf:deploy` and `cf:setup` already do this. It reads the same `src/db/migrations` folder as libsql.
  - D1 can't be reached from Node. To load reference data, sample books and the first admin, `cli.ts d1-sql` builds them in a temporary in-memory SQLite with the app's own seed code and AuthService, then exports `INSERT OR IGNORE` SQL. `wrangler d1 execute --file` runs that file; `scripts/cf-setup.mjs` drives the whole flow.
  - `.env` is loaded only by Node entry points (`config/dotenv.ts`). `loadConfig()` just parses `process.env`, which Workers fills from `wrangler.jsonc` vars and secrets.

### Web (`apps/web`)

- **Pages:** each `*.html` at the app root is a Vite entry listed in `vite.config.ts` (`PAGES`). Storefront pages load `src/pages/<page>.ts`; `admin.html` loads `src/admin/main.ts`. Static assets live in `public/` and are referenced with absolute paths (`/assets/img/logo.svg`).
- **Branding (white-label):** the store name, tagline, contacts, logo and colours are admin settings (`StoreSettings` in `packages/shared/src/contracts/store.ts`, table `settings` key `store`, Admin → Cài đặt; logo uploads go to media kind `brand`, public at `/images/brand/…`). The web reads them through `stores/brand.store.ts` (`GET /settings/store`, cached in localStorage, served with `no-cache`) and `layout/brand.ts#applyBrand` fills every `data-brand="<field>"` element, `data-brand-href`, `img[data-brand-logo]`, the tab title, meta tags, favicon and CSS colour variables (shades derived with `color-mix`; the hand-tuned palette in `main.css` is used when the colours equal `DEFAULT_STORE`). Never hardcode the store name or contacts in UI code: use `brandStore.get()`, `pageTitle()` or `data-brand` attributes. Static HTML keeps the default name for crawlers.
- **Build output and headers:** Vite writes hashed files to `dist/static/` (`assetsDir: "static"`), which `public/_headers` caches as immutable; files in `public/assets/` keep their names and are not cached forever. `public/_headers` also sets the CSP for every page (`script-src 'self'`; inline `style=""` attributes are allowed). Do not add inline `<script>` code or load fonts, scripts or styles from another origin: fonts are self-hosted through `@fontsource` imports in `main.css`. `deploy/nginx.conf` mirrors the same headers for Docker.
- **SEO:** HTML heads use `%VITE_SITE_URL%` (Vite replaces it at build time; the default is set in `vite.config.ts`) for canonical and Open Graph URLs. The product page sets its canonical URL and Product/BreadcrumbList JSON-LD at runtime (`applySeo` in `pages/product.ts`). `/sitemap.xml` and `/robots.txt` are generated by the API (`sitemapRoutes` in `catalog.routes.ts`, base URL from the `SITE_URL` env var or the request host). `vars.SITE_URL` in `wrangler.jsonc` is the single source of the site URL: `vite.config.ts` reads it at build time unless `VITE_SITE_URL` is set.
- **Layers:** `api/` (fetch wrapper `http.ts` → `ApiError`; `endpoints.ts`) → `services/` and `stores/` → `ui/` (pure components that return `SafeHtml`) → `pages/`.
- **Rendering:**
  - Build all markup with the `html` tagged template from `lib/html.ts`. It escapes every interpolated value unless the value is already `SafeHtml`.
  - Insert markup with `mount(el, content)`.
  - Do not assign raw strings to `innerHTML`.
- **Storefront events:**
  - Global behaviour uses event delegation on `data-*` attributes (`data-add-cart`, `data-wish`, `data-open-cart`…), set up in `layout/app-shell.ts`.
  - `<body data-page="…">` exists on every page, so **never use `data-page` for anything else**: `closest("[data-page]")` would match the body. Pagination uses `data-goto-page` for this reason.
- **Cart:**
  - `stores/cart.store.ts` keeps book snapshots in localStorage for instant display.
  - The cart page calls `POST /cart/quote`, then `cartStore.reconcile()` applies server prices and stock.
  - Add-to-cart looks up books with `catalogService.known(id)`, which only works for books previously fetched through `catalogService`.
- **Customer pages:** `login.html` (login/register; `?next=` is restricted by `safeNext` in `services/session.ts`), `account.html` (orders + profile), `payment-result.html` (VNPay return URL; sends the query back to the API for verification). `services/session.ts#currentCustomer()` asks `/account/me` once per page, since the session cookie is HttpOnly.
- **Admin SPA:**
  - Routing is hash-based in `src/admin/main.ts`. Each view is a function `(root, params)` that receives a fresh root element, so its listeners die with it.
  - After a write, views call `notifyDataChanged()` to refresh the sidebar badges.
  - A 401 from `admin.api.ts` sends the app back to the login screen.

## Gotchas

- **Workers global scope:** code that runs at module load must not generate random values, set timers or do I/O. Workers rejects it ("Disallowed operation called within global scope"), and the Node tests will not catch it. Compute such values lazily (see `getDummyHash` in `auth.service.ts`). Check Worker changes with `npm run cf:dev`, which uses local D1 and R2 simulations, before deploying.
- **pino on Workers:** `wrangler.jsonc` aliases `pino` to its Node build because `pino-http` needs it; the Worker logger writes through `console` (`createLogger(config, { console: true })`). Request logs contain only `id` / `method` / `url`, never headers.

- **Windows shell encoding:** on this Windows machine, `curl` mangles Vietnamese text in request bodies. Use Node (`fetch`) or a test to send data containing diacritics.
- More detail: `docs/ARCHITECTURE.md` (design rationale, extension guide) and `README.md` (API endpoint table).
