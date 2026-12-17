# Electro Dougaz

## Category cover photos

Homepage categories display responsive photo cards directly below the search bar,
with two columns on phones, three on tablets and five on desktop. Labels remain
outside the photos for readability in both themes. Images preserve their proportions;
failed or missing images fall back to the existing category icon without breaking navigation.

In **Admin → Catégories → Image de couverture**, a manager/owner can upload a
JPG/JFIF, PNG or WebP (non-animated, at most 5 MB), select an existing photo from a
published product in that category, or restore automatic selection. Uploads use the
existing validated, metadata-stripped WebP pipeline and persistent media storage.
Choosing/removing a cover never modifies the product's photos. Removed upload objects
are retained for recovery, consistent with product-media removal; include them in
the existing media storage/retention plan.

Source priority is uploaded cover → eligible selected product photo → first eligible
product photo → icon. Eligibility requires a published product in the same category
with an active variant. Hidden categories cannot serve public cover images, and
visibility is rechecked before cache/304 responses. Admin previews use the protected
same-origin proxy; public JSON contains no internal storage keys. Changes are audited.

**Deployment:** apply the additive centralized migration
`apps/shared/migrations/20261217010000_category_covers.sql` before the new API starts.
The reviewed migration policy allows the existing automated deployment to back up
and apply it before switching containers. Existing products, stock and orders are
unchanged; no environment variables or infrastructure-approval update are required.
For a manual/local deployment, run `pnpm db:migrate`, then deploy API and web together.

Tests: API `category-covers.test.ts`, frontend `category-cover.test.tsx` and
`admin-category-cover.test.tsx`; PostgreSQL upgrade/visibility/constraint checks in
`category-covers.integration.test.ts` require a disposable localhost database via
`TEST_PERFORMANCE_DATABASE_URL`. After a web build, run
`pnpm --filter @electro/web exec playwright test e2e/category-shortcuts.spec.ts`
for phone/tablet/desktop, light/dark, image-failure and admin-editor checks.

## Mobile catalogue browsing

“Tous les produits”, category pages and promotions share a photo-first catalogue.
Phones show two product columns, square uncropped photos, overlaid stock/promotion
badges and clear prices. Variant selection, availability and cart actions remain
unchanged; homepage cards keep their existing layout.

Category chips scroll horizontally and preserve search/filter criteria while
resetting pagination. On mobile and touch tablets, a search/filter bar sits above
the persistent bottom navigation. The header search is hidden on those catalogue
pages to avoid duplication. Both bars reserve space and respect device safe areas.
Desktop keeps the search controls above the results.

Search and filters use one GET form: submitting a search preserves price, category,
stock, promotion and sorting values. Filters open in an expandable, scrollable
panel; Escape or the close button returns focus to the filter toggle. The existing
streamed storefront requires JavaScript. Validation and API-error states remain
available. No database migration or new environment variable is required.

Unit and Chromium regression tests cover filter serialization, category navigation,
mobile two-column geometry, themes, keyboard interaction, safe-area spacing and
desktop behavior. Real-device keyboard/notch verification remains recommended.

Browser layout checks read related bar positions in a single browser snapshot and
wait for the requested safe-area height and page padding. Footer reachability is
measured at the current document end on each attempt, since streamed content can
grow after an earlier scroll. Hidden streamed copies are excluded, but exactly one
visible purchase bar is still required. Deterministic `e2e/mobile-layout.spec.ts`
checks cover delayed inset updates and content growth, and verify that genuine bar
overlap or missing page clearance still fail. No layout tolerances or CI checks
are relaxed to accommodate timing differences between Windows and Linux.

## Persistent mobile storefront navigation

The shared root layout renders one customer bottom navigation on every public
route, including tracking, cart, checkout, product, catalogue and help pages.
It is excluded from `/admin` routes and print output. The former Netlify badge
offset and placeholder are removed: the bar docks at the bottom, with device
safe-area padding inside it and matching page space so the footer stays reachable.
The product purchase bar sits above the navigation; the cart remains a modal drawer.
Categories always links to `/#categories`, including from another page.
Repeated taps (or keyboard activation) scroll back to the visible categories section
even when the URL already contains that anchor, without adding history entries.
Modified clicks retain normal browser behavior; scrolling respects reduced motion.

The bar is shown on layouts up to 1024 px and on touch-first (coarse pointer,
no hover) tablets up to 1366 px in landscape. Wider mouse/trackpad layouts keep
desktop navigation. Active destinations, 44 px minimum controls and theme tokens
are shared. Tests cover route changes, checkout, drawer interaction, safe-area
simulation, repeated category navigation, both themes, tablet layouts, desktop/admin
exclusion and printing.
Native browser keyboards and notches still need a physical-device check.

## Customer help pages and half-sheet documents

Contact, delivery/payment, warranty, tracking and the three information pages share
a responsive help-center layout, with accessible navigation, touch targets and
light/dark themes. Contact channels, address, hours, fee and delivery estimate come
from public store settings; missing details are not invented. Loading, retry and
empty states are included. Maps/WhatsApp open only when clicked; no map iframe is
loaded. Legal pages retain their provisional-content warning pending owner review.

Order documents now print on **A4 portrait**, across the full printable width
(196 mm inside 7 mm margins). Short orders fill the top half (134 mm minimum
content height), with recipient/total first, totals beside signatures and a vector
QR in the footer. Non-document dashboard branches are removed from print layout,
not merely hidden, to prevent reserved space and extra blank pages. One short
order produces one A4 sheet; a batch starts each order on a separate sheet. Long
item lists continue without clipping rather than shrinking or discarding items.
The logo loads eagerly so a preview below a long order history does not block
printing. The QR reuses the verified geometry in `artifacts/website-qr` and encodes
only `https://electro-dougaz.tn`:
no customer data, authentication token or private admin URL. No external QR service
or new runtime dependency is used. Choose **A4 portrait, one page per sheet,
actual size/100%**; turn off browser headers/footers. Cut the sheet horizontally
after printing if needed. This replaces the former narrow A5 portrait setup.
Physical printer margins and scanner readability still need a real-paper check.

Coverage: `public-store-settings.test.tsx`, `website-qr-code.test.tsx`, existing
order document tests and `e2e/help-center.spec.ts`, plus the short/long PDF checks.
The print regressions use physical A4 dimensions rather than an exact pixel height:
the 7 mm top margin plus the rendered slip must end at least 2 mm above the
148.5 mm cut line. This accommodates Windows/Linux font metrics while still
rejecting overflow, narrow or displaced documents. Single-order and batch PDF
page counts, A4 paper size and long-order checks remain enforced. Regression cases
include the 521.28125 px Linux height and heights that violate the cut clearance.
This test correction does not change the print layout, database, delivery pricing
or Boxly configuration; the configured deployment workflow still requires tests to pass.

## Product photo viewer

The enlarged product-photo dialog resets inherited placeholder typography and fits
within the current viewport and device safe areas. Its close button has a dedicated
row; portrait, landscape and square photos use `object-fit: contain` in the remaining
space without cropping or stretching. The closed dialog remains hidden. Browser tests
in `apps/web/e2e/product-gallery.spec.ts` cover small phones, rotation, tablets, desktop,
light/dark themes, keyboard/touch closing, focus restoration and scroll unlocking.
Rotation checks retry fresh geometry until it fits the explicitly requested viewport;
they do not accept an old viewport or relax clipping, image sizing, reachability or
safe-area bounds. Regression cases reject a persistently oversized dialog and stale
viewport dimensions, and accept a delayed layout once it actually fits. This is a
test-only synchronisation change, with no gallery styling or deployment-gate changes.
Failure-injection cases run in a static fixture with the production CSS, independent
of Next.js hydration. They explicitly verify the forced 800px width and overflow
before checking rejection, and separately test recovery after a delayed update.
The actual product-page rotation and accessibility checks remain end-to-end.

## Storefront WhatsApp enquiries and sharing

Set the shop's **WhatsApp** number in **Admin → Paramètres**, using international
digits only (Tunisia: `216` followed by the eight-digit number; no `+` or spaces).
Each product detail page offers an enquiry to that number and sharing to a contact
chosen by the customer. Messages follow the selected option/colour and SKU, including
sold-out options, and link only to the public `https://electro-dougaz.tn` product page.
The green **Acheter maintenant** action carries the WhatsApp icon and opens that same
configured shop number with an order request containing the selected product,
option/colour, SKU, quantity and public product link. It does not add to the cart or
redirect to checkout. Customers must send the message and arrange the order with the
shop; it does not automatically create an order or reserve stock. Missing/invalid
numbers disable this purchase action with guidance to use the unchanged cart flow.
Existing stock/quantity limits still apply to this button; enquiries remain available
for sold-out products. The green background uses dark text/icon for readable contrast
in both themes and keeps a minimum 48px touch target.
After a successful order lookup, customers can contact the shop with just the order
reference. Their lookup phone number, address, private links and tokens are not included.
Invalid/missing shop numbers or unavailable settings fall back to the contact page;
product sharing remains available without a shop number.

These are lightweight click-to-chat links, not a WhatsApp API integration. The customer
must send the prepared message themselves. No order, reservation, stock, payment or
Boxly change is triggered; there is no chat synchronisation, message-status tracking,
click analytics or automatic notification. Checkout remains the order source of truth.
No new environment variables, secrets or migrations are required. Mobile actions are
in normal document flow, use shared light/dark tokens and do not add floating overlays.
Unit tests and `apps/web/e2e/whatsapp.spec.ts` cover safe links, selected options,
fallbacks, order-data minimisation and responsive layouts without sending messages.
Tracking browser tests use accessible textbox roles to ignore Next.js's temporary
hidden streamed copies. Deterministic checks cover both `hidden` and `display:none`
copies, leave their values untouched, and still reject two visible matching fields.
The successful-lookup and private-data exclusion checks remain enforced; this is a
test-only correction and does not change the tracking form or deployment gates.

## Automatic VPS deployment

The GitHub Actions workflow in `.github/workflows/deploy.yml` tests and builds
API/web images on GitHub, publishes them to GHCR, and deploys immutable digests
through a restricted VPS SSH account. Deployment is **disabled until configured**
with `AUTO_DEPLOY_ENABLED=true` and the three deployment secrets. Production
`.env.production` and Boxly credentials remain on the VPS. Failed activation
attempts restore previous images. After the one-time migration-automation upgrade,
reviewed backward-compatible migrations run automatically after a validated local
database backup; unreviewed SQL and infrastructure/engine changes remain manual.
Database backups are never automatically restored. There may be brief restart downtime.
Backup size/dump commands explicitly disable interactive input, so running the installer
from an SSH terminal cannot suspend them while waiting for terminal input. Archive
validation reads only the backup file; progress messages identify each backup phase.

Follow the [one-time setup and recovery runbook](infrastructure/production/auto-deploy/README.md).
After enabling automation, use its recorded image overrides for manual operations,
not the old local-image update commands. The upgrade baselines migration checksums;
no application-env changes or new GitHub secrets are required. `pnpm test:deployment`
includes installer, backup and deployment failure-path tests.

## Compact order documents and warranty information

Order documents (combined invoice/delivery note, delivery note, and order summary)
print across the top half of **A4 portrait**, with the recipient, address, phone and
full order total first. Use actual size, one page per sheet and disable browser
headers/footers. Each order starts a new page and long item
lists flow onto additional pages without clipping. Prices, delivery fees, payment
safeguards remain unchanged; no stamp charge is added. The requested document
disclaimer is no longer printed. This presentation change does not change payment
records or establish tax compliance. Documents contain no admin links; disable
the browser's **Headers and footers** print setting to omit its automatically
added admin URL, title and date. The website cannot control that browser setting.

Customer-facing product, footer and contact links now lead to `/garantie`, with
warranty assistance only. The old `/retours` URL redirects permanently to that
page. Navigation links such as “Retour à l’accueil” and factual order/carrier
statuses are not return-policy offers and remain unchanged. Internal stock,
refund, and carrier-return records are preserved. This wording change makes no
claim about overriding customers' legal rights.

Per-product delivery pricing was deferred at the owner's request: no fee fields,
checkout calculation changes, new migration or environment variables are included.
Regression coverage: `admin-delivery-notes.test.tsx`, `shopping-features.test.tsx`,
`e2e/admin-operations.spec.ts` (A5 PDF dimensions/pages),
`e2e/order-document-overflow.spec.ts` (long orders), and `e2e/warranty.spec.ts`.

## Browser-tab logo

`apps/web/src/app/icon.tsx` uses the existing `public/logo/logo-enhanced.png` brand
mark to build a small 64×64 PNG favicon, with a white backing for light/dark tabs.
Next.js adds its icon metadata to storefront and admin pages automatically. The
icon is prerendered and cached, with no external image service or new environment
variables. Rebuild/redeploy the web service to publish changes; browsers may retain
an old tab icon until a refresh or a new tab. Browser regression coverage is in
`apps/web/e2e/browser-icon.spec.ts` (metadata, image dimensions, size, and logo colors).

## Homepage category shortcuts

The homepage displays the live catalogue categories immediately below search,
before the promotional banner. Phone layouts use a two-column grid with wrapping
names and full-card touch targets; no sideways swipe is required to find a category.
The same links support keyboard navigation and light/dark themes. The all-products
link opens `/recherche`; category links open their filtered catalogue directly.
This layout change does not enable or alter Boxly. Production delivery requires
`BOXLY_ENABLED=true` and a configured `BOXLY_API_KEY` in the running API container.

## Printable website QR code

The direct website QR code and print guidance are in
[`artifacts/website-qr`](artifacts/website-qr/README.md). PNG and scalable SVG versions
encode `https://electro-dougaz.tn`; the generator checks decoding independently.
These are offline print assets and do not change the deployed website.

## Fresh OVH VPS deployment (2026-12-07)

The production deployment is **separate** from the local database-only
`docker-compose.yml`: always use `docker-compose.production.yml` and explicitly
pass `--env-file .env.production`. This setup starts a **new** shop; it does not
copy or delete data from Render, Netlify, or any other service. Existing database
migrations seed the standard categories/settings, not demo orders or products.

### What runs on the VPS

- Caddy is the only public entry point (TCP 80/443). It obtains/renews HTTPS
  certificates and redirects HTTP and `www` to the apex domain. Nginx stays behind
  it for application routing, request-size limits and per-client rate limiting.
  Its separate `production.conf` preserves the HTTPS scheme for secure admin
  cookies. Never publish Nginx, API, web, PostgreSQL or Caddy's management port.
- Next.js and the API run as non-root users with production dependencies, bounded
  container logs and health checks. The web build uses `/api/v1` in the browser
  and `http://api:4000/api/v1` server-side: no Render hostname is baked in.
  Workspace injection is enabled for frozen-lockfile portable packaging. After
  pulling this change locally, run `pnpm install --frozen-lockfile` to refresh links.
- PostgreSQL 18 uses a persistent volume on a private network. The API uses the
  non-superuser `electro` role; only the migration job uses the database administrator.
  Migrations remain centralized in `apps/shared/migrations`.
- Product uploads live in a separate persistent volume. HTTPS state also persists.
  Container recreation does not remove these volumes. **Never run `down -v`,
  `volume prune`, or `system prune --volumes` on this shop.**
- Boxly starts disabled; enabling it is a deliberate post-testing step. There is
  no separate delivery worker: polling already runs inside the API.

### 1. Get the reviewed code and generate VPS-only secrets

Prerequisites: Ubuntu LTS, tested SSH-key/sudo access, firewall rules for SSH and
TCP 80/443, Docker Engine and Compose installed. Do not copy a development `.env`.
The commands below run **on the VPS**, from the repository root. Use a read-only
GitHub deploy key if the repository is private; never paste a GitHub token into a
clone URL or copy your personal SSH private key to the server.

```bash
sudo apt install git
git clone https://github.com/hamzabenayed/electro-dougaz.git
cd electro-dougaz

# Runs a local script in a temporary Node container; refuses to overwrite a file.
sudo docker run --rm --user "$(id -u):$(id -g)" \
  -v "$PWD:/work" -w /work node:24-bookworm-slim \
  node infrastructure/production/init-env.mjs electro-dougaz.tn electrodougaz@gmail.com
```

`.env.production` is created with mode 600, independent random database passwords,
and safe integration defaults. The tracked `.env.production.example` is only a
reference. Protect/back up the real file separately; never send it in chat, commit
it, paste it into logs, or run/share unredacted `docker compose config` output.
Changing these password variables after PostgreSQL initialization does **not**
rotate the database passwords; use a coordinated database-role password rotation.

### 2. Build, migrate, create the owner, and check privately

```bash
# Run one build at a time on the 4 GB VPS. No live API/database is needed for builds.
sudo docker compose --env-file .env.production -f docker-compose.production.yml build api
sudo docker compose --env-file .env.production -f docker-compose.production.yml build web
sudo docker compose --env-file .env.production -f docker-compose.production.yml up -d --wait postgres
sudo docker compose --env-file .env.production -f docker-compose.production.yml run --rm migrate
sudo docker compose --env-file .env.production -f docker-compose.production.yml run --rm admin
sudo docker compose --env-file .env.production -f docker-compose.production.yml up -d --wait api web nginx
sudo docker compose --env-file .env.production -f docker-compose.production.yml ps
```

The admin tool asks for email, display name and a hidden 12+ character password
inside the terminal: no password goes into shell history or Compose configuration.
Rerunning it for the same email **resets that account's password**. No shared default
admin is created. Keep existing shared-admin behavior unchanged.

Check API/database and storefront **without changing DNS**:

```bash
sudo docker compose --env-file .env.production -f docker-compose.production.yml exec -T api \
  node -e "fetch('http://127.0.0.1:4000/api/v1/health/ready').then(async r=>{console.log(await r.text());process.exit(r.ok?0:1)})"
sudo docker compose --env-file .env.production -f docker-compose.production.yml exec -T web \
  node -e "fetch('http://127.0.0.1:3000').then(r=>{console.log('Storefront HTTP',r.status);process.exit(r.ok?0:1)})"
```

Do not proceed if a build, migration or health check fails. Check service logs
locally without sharing credentials/customer data. A 4 GB machine is a starting
capacity, not a traffic guarantee: monitor memory/disk and prefer building release
images elsewhere once the shop is live. Container memory limits apply at runtime,
not to image builds. No host Node.js installation is required.

### 3. Cut over DNS and enable HTTPS

Only after the checks pass, update the OVH DNS **A** record for `@` to the VPS IPv4,
and make `www` a CNAME to `electro-dougaz.tn.` (replace the old Netlify CNAME).
Remove/replace stale website A/AAAA records; leave AAAA absent unless IPv6 to this
VPS has been configured and tested. Preserve NS, MX, SPF, DKIM and other email
records. If restrictive CAA records exist, allow the certificate authority used by
Caddy. Both apex and www must resolve to this VPS and port 80/443 must be reachable.
This step changes the public website; keep previous DNS values for rollback.

```bash
sudo docker compose --env-file .env.production -f docker-compose.production.yml up -d caddy
sudo docker compose --env-file .env.production -f docker-compose.production.yml logs --tail=50 caddy
curl -I https://electro-dougaz.tn
curl -I https://www.electro-dougaz.tn
```

Certificate issuance can take time during DNS propagation. Do not repeatedly
delete certificate volumes or request certificates. Caddy renews automatically;
no Certbot or manual renewal cron is needed. Protect its data volume: it contains
certificate keys. Do not enable a second public proxy/CDN until its forwarding and
client-IP trust settings have been reviewed.

Test HTTPS admin login/logout and remember-me, a product/image upload, stock,
checkout, order documents and a container restart. Keep Boxly off for these tests.
Once ready for real deliveries, use `nano .env.production` **on the VPS** to set
`BOXLY_API_KEY` and `BOXLY_ENABLED=true`; `BOXLY_COD_MODE=order_total` includes the
customer's delivery fee as requested. Then recreate the API and verify readiness:

```bash
sudo docker compose --env-file .env.production -f docker-compose.production.yml up -d --wait api
```

Real parcel creation only belongs in an explicitly approved end-to-end delivery
test. Payment gateway credentials/integration are not activated by this deployment.

### Operations and launch gates

- Before accepting real orders, set up **encrypted off-server backups** of PostgreSQL,
  uploaded media, production configuration and certificate data, and test a restore
  on an isolated instance. A named Docker volume is persistence, **not a backup**;
  the OVH daily snapshot alone is not sufficient. Remote backup storage/credentials
  still need to be chosen; this change does not claim to configure that service.
- For a consistent manual snapshot, schedule a brief maintenance window and stop
  the API to prevent writes while taking `pg_dump -Fc` and a media archive. Restart
  and health-check afterwards. Never copy the live PostgreSQL volume as a logical
  database backup. Restore into a **new** isolated volume and verify products, images,
  orders, admin access and numbering; keep Boxly disabled during restoration drills.
- Add external HTTPS/API health monitoring, certificate-expiry alerts, disk/memory
  alerts and backup-age checks before launch. Health checks mark failures but do not
  automatically restart a merely unhealthy process; restart policies handle exits.
- Keep SSH-key-only access and retain OVH KVM recovery access. MFA/account recovery
  for the application remain separate pre-production security work, not implemented
  by these container files.
- For updates, back up first, review/pin the desired Git revision, set a unique
  `IMAGE_TAG` in `.env.production` (e.g. the Git commit), build both images, run the
  migration job **once**, and `up -d --wait`. Keep the previous images/configuration
  for rollback. Never run migrations concurrently. Older code may not support a
  newer schema; do not blindly roll back across incompatible migrations.
- Official base-image tags track security updates; record resolved image digests
  per release. Use `build --pull` during planned upgrades and test before cutover.
- Regression checks: `pnpm test:deployment`, API/web tests and builds, plus
  `docker compose --env-file .env.production -f docker-compose.production.yml config --quiet`.
  The final container build/boot and public HTTPS smoke tests must also pass on Linux.
- After building the images locally, `pnpm test:deployment:smoke` creates a random,
  isolated Docker project with synthetic secrets and Boxly disabled. It checks fresh
  migrations twice, database permissions, media writes, HTTP routing, admin CSRF
  and secure-cookie login/logout,
  then deletes **only that test project's** containers/volumes. It reads the example
  configuration, not `.env` or `.env.production`, and publishes no ports. Run it only
  against a local test Docker engine, never a production Docker context. Public TLS
  and the interactive admin prompt still need the VPS checks above.

Reference: [Docker service startup order](https://docs.docker.com/compose/how-tos/startup-order/),
[PostgreSQL image storage](https://hub.docker.com/_/postgres),
[Next.js standalone output](https://nextjs.org/docs/app/api-reference/config/next-config-js/output),
[Caddy automatic HTTPS](https://caddyserver.com/docs/automatic-https).

## Order documents, yearly numbering and persistent admin sessions (2026-12-02)

- The default individual document and batch export combine **Facture / Bon de livraison**:
  customer/address, order reference/date, item SKU/variant names, quantities, unit prices,
  line totals, subtotal, delivery fee, total and delivery/receipt signatures. The separate
  delivery note and individual summary remain available. No stamp charge is added.
  On phones, document items use labelled rows so prices stay readable; printing keeps
  the column-based A4 layout and starts each order on a new page.
  These are live commercial order documents, not immutable fiscal invoices or proof of
  payment; the explicit non-fiscal notice remains. Seller tax identity, tax rules and a
  legally validated fiscal invoice workflow are not configured by this change.
- Apply `apps/shared/migrations/20261202010000_order_numbering.sql` **before deploying the API**.
  New orders receive `ED-YYYY-000001`, incrementing transactionally per year. The year
  changes at midnight **Africa/Tunis**, including when UTC is still December 31.
  Simultaneous orders cannot receive the same number; idempotent checkout retries reuse
  the original reference and rolled-back checkouts do not consume a number. Cancelled
  orders retain their numbers. Existing references are deliberately not renumbered.
  This is order numbering, not a separate fiscal invoice-number sequence.
- Admin login offers **Rester connecté pendant 30 jours** for personal devices; without
  it, the server session lasts at most 8 hours and the cookie has no persistent expiry.
  Logout revokes the session in PostgreSQL; expiry and inactive accounts are enforced
  server-side. No password or bearer is stored in localStorage/sessionStorage.
- Next.js `/api/admin/*` proxies authenticated requests using an HttpOnly, SameSite=Strict
  cookie (Secure and `__Host-` prefixed in production). Mutations require the same Origin
  and all requests require a custom header. Upstream redirects are refused, tokens stay
  server-side, responses are no-store, uploads and idempotency keys are preserved.
  Both the frontend **and** API must be deployed. Existing browser sessions require one
  new login. Production frontend must use HTTPS and a running Next.js server/runtime
  (Netlify Next runtime or the existing standalone deployment; not a static export).
  On the VPS, also deploy/reload `infrastructure/nginx/nginx.conf`: `/api/admin/` must
  reach Next.js, while `/api/v1/` continues to reach the API. Terminate production HTTPS
  at the trusted reverse proxy and preserve the original Host and protocol.
- **No new environment variables.** The proxy uses existing `API_INTERNAL_BASE_URL` when
  set, otherwise `NEXT_PUBLIC_API_BASE_URL`; ensure that URL is reachable from the frontend
  server and includes `/api/v1`. Public storefront requests remain unchanged.
- Regression coverage includes document totals/signatures/no stamp, same-origin cookie
  security, expiry/logout, uploads, and opt-in local PostgreSQL concurrency/year-boundary
  tests using `TEST_BOXLY_DATABASE_URL` (never the production database or `.env`).

## Security dependency maintenance (2026-12-01)

The security update keeps the existing framework major versions: Next.js **16.4.6**,
Fastify **5.12.8**, NestJS core/common/Fastify adapter/testing **11.2.12**, Swagger
**11.4.8**, and `@fastify/static` **10.1.12**. The matching adapter is important:
updating only the direct Fastify dependency can leave Nest running an older nested copy.
The updated Swagger/static packages bring patched YAML and glob dependencies without
forcing incompatible versions through global overrides.

Development tooling uses ESLint **10.16.0**, TypeScript ESLint **8.74.0**, and
`cross-spawn` **7.1.2** in the lockfile. Nest CLI 11 still pins an affected glob, so `pnpm-workspace.yaml` has a
temporary **CLI-only** override to glob **14.0.7**. Remove it when Nest CLI adopts
glob >=14.0.6; do not broaden it to every dependency. `cli-glob.test.ts` checks the
synchronous discovery/exclusion API used by the CLI, alongside the API build check.

Background: [Next.js November security release](https://nextjs.org/blog/november-2026-security-release)
and [Fastify validation fixes](https://github.com/fastify/fastify/releases/tag/v5.12.2).
Do not suppress the build security warning or treat a successful build as a security audit.

Use the committed lockfile on deployment (`pnpm install --frozen-lockfile --prod=false`)
and rebuild/redeploy **both API and frontend**. This dependency update requires no new
database migration, environment variable, API key rotation, or customer-data change.
An older deployed bundle stays vulnerable until it is replaced; updating the repository
alone does not patch a running server.

Validation commands:

```sh
pnpm audit
pnpm audit --prod
pnpm --filter @electro/api test
pnpm --filter @electro/api build
pnpm --filter @electro/api lint
pnpm --filter @electro/api typecheck
pnpm --filter @electro/web test
pnpm --filter @electro/web build
pnpm --filter @electro/web lint
pnpm --filter @electro/web exec playwright test e2e/admin-boxly.spec.ts e2e/shopping-features.spec.ts e2e/product-photos.spec.ts
```

`apps/api/test/framework-security.test.ts` exercises the actual Nest Fastify adapter
with in-memory requests: deny-all boolean schemas, async-validated payload preservation,
case-insensitive header dependencies, and malformed-URL isolation from a protected fallback.
The Boxly tracking response table passes complete arrays to the validator (rather than
letting parameterized tests spread arrays into individual arguments).
Browser checks use synthetic fixtures, not production orders, payments, or carrier accounts.
Verified on 2026-12-01: full and production-only audits report no known vulnerabilities;
frozen-lockfile installation, both builds and lints, API type checking, 147 API tests,
102 web tests, and the 21 browser checks above pass. Next.js builds without the previous
security warning. These are local checks, not confirmation of a production deployment.
Repeat dependency audits regularly: a clean result only covers advisories known at that time.

## Sales, promotions and cash-on-delivery management

Admin layout standard: report fields use intrinsic-height labels and 46px controls; helper text
must never stretch neighbouring inputs or buttons. Reports and promotion forms have a separate
action row with compact desktop buttons and full-width phone actions. Promotion previews reuse
the existing theme, while sales cards use explicit responsive columns. Browser regression tests
check control height/width and overflow from 320px through 1920px in both themes.

Apply the centralized migrations with `pnpm db:migrate`, then restart the API and web server.
The new `/admin/rapports`, `/admin/promotions` and `/admin/historique` pages are linked in the sidebar.

- Reports aggregate **all matching orders**, independently of the 50-row order-list page.
  Filters support Tunisia-local inclusive dates, order/first-delivery/first-collection date,
  order and collection status, payment method, governorate, product, category, reference/phone.
  Product/category filters select whole orders containing matching items, not just matching line totals.
  Amounts include delivery. Delivered sales exclude returned/cancelled orders. Profit is not calculated.
  Current payment balances belong to the selected order cohort; they are **not bank cash flows within
  the selected period**. Daily charts show order values by the selected date, up to 366 days.
- Order details contain an append-only COD ledger: courier collection, receipt by the shop, and
  refunds out of shop receipts. Owner/manager permission is required for writing. Partial movements
  are supported; amounts cannot exceed the available balance. Row locking and unique retry keys
  prevent duplicate or excess payments. Notes identify the actual payment evidence. Recording a
  delivery never automatically records cash. Online-card reconciliation is deliberately rejected.
  Existing historical `paid` flags are not silently converted into ledger entries: reconcile them
  against actual evidence before using the new collection reports.
- CSV export is explicitly **the current filtered page (50 orders maximum)**, UTF-8, with spreadsheet
  formula injection protection. Order summaries and delivery notes use the browser print dialog's
  Save as PDF option. They are not fiscal invoices or automatic payment receipts.
- Activity history records actor and Tunisia-local timestamps. Product edits now record before/after
  variant prices/stock, stock adjustments record before/after quantities, and promotions/payments/
  accessory selections are audited. Old audit rows cannot reconstruct details that were not recorded.
- Promotion dates apply to all discounted options on the product: start inclusive, end exclusive.
  Empty boundaries mean no corresponding limit. Server/database time determines the effective price
  on catalogue, product detail, quote and checkout; inactive offers use the original price. No cron
  job or invented countdown is involved. Existing orders keep their original price snapshots.
- The homepage highlights available real offers. Product cards/details show percentage, crossed-out
  original price and savings. Recently viewed items store only up to five product slugs locally, can
  be cleared, and are refetched for current prices/visibility. No account or customer data is stored.
  Related products are category suggestions, not compatibility guarantees. Compatible accessories
  are explicitly selected (maximum eight) by a manager on an existing product's edit page; staff must
  verify compatibility. Hidden/draft accessory products never appear publicly.
- Mobile product pages include a price/quantity-navigation bar using the selected option, preserving
  the existing quantity picker and stock checks. No duplicate add action bypasses option selection.

Verification: `pnpm --filter @electro/api test:flow` uses a disposable PostgreSQL schema and exercises
real payments, retry protection, promotion pricing/schedules, reports and Tunisia date boundaries.
`pnpm --filter @electro/web exec playwright test commerce-management.spec.ts shopping-features.spec.ts`
checks phone/tablet/desktop light/dark layouts, CSV downloads, payment entry and printable documents
using isolated browser fixtures (not real customer payments). Unit tests cover amount/date validation,
CSV safety, promotion states and recent-history sanitization.

Before production: add tested backups and restore drills for PostgreSQL/media, error monitoring,
formal invoice requirements, accounting reconciliation/correction procedures and courier settlement
integration. Financial entries currently cannot be edited/deleted from the UI; investigate mistakes
and use an audited reconciliation procedure, never disguise a correction as a customer refund.

### Saving the guest order reference

After checkout, a dedicated confirmation screen asks customers to copy their reference
before enabling tracking/home navigation. No email or SMS is sent. Clipboard failures
offer manual copying or a screenshot followed by an explicit saved-reference confirmation.
The screen requests a browser unload warning while unsaved; browser back, closing and
reload cannot be reliably blocked on every device. No customer details are persisted
by this reminder. The order remains recorded regardless of clipboard success.

The confirmation tests wait for the unload-warning effect to finish cleaning up,
not just for navigation links to render. Each check dispatches a fresh cancelable
event. Coverage verifies that pending/failed copies retain the warning, successful
copying or explicit manual saving clears it, and unmounting removes the listener.
This test-only timing correction does not change checkout or stored orders.

Production-oriented foundation for a Tunisian electronics e-commerce platform with online payment, cash on delivery, product variants, inventory, order management, and a protected administration area.

## Architecture

The project starts as a modular monolith. This keeps deployment and operations affordable while preserving boundaries that can be scaled independently later.

```text
Browser
  -> Nginx / WAF
     -> Next.js storefront + admin
     -> NestJS API
        -> PostgreSQL
        -> background worker
        -> local media adapter (S3-compatible adapter later)
        -> ClicToPay adapter (production credentials supplied by merchant)
```

### Workspace layout

```text
apps/
  api/                 NestJS/Fastify HTTP API
  web/                 Next.js storefront and protected admin UI
  worker/              NestJS background-process entry point
  shared/migrations/   centralized SQL database migrations
packages/
  contracts/           shared validated API contracts
  database/            PostgreSQL connection and migration tooling
infrastructure/
  nginx/               reverse-proxy configuration
public/logo/            client-provided source logo assets
```

Database schema changes must always be added to `apps/shared/migrations`. Sensitive data, payment credentials, and production secrets must never be committed.

## Storefront performance improvements (December 2026)

- **Responsive product photos:** public media accepts `width=96|320|640|960|1600` and returns
  proportionate WebP images without enlargement. Cards, search thumbnails and galleries advertise
  their display sizes. Missing local images use a sub-1 KB SVG instead of the 745 KB logo.
  Image work is limited to two concurrent operations and 32 pending unique requests per API
  process, with a 32 MiB LRU cache and coalesced identical requests. An overloaded queue returns
  `503`; failed transforms are not cached. Memory caches are not shared across instances.
- **Safe revalidation:** public catalogue JSON and images use ETags and
  `public, no-cache, must-revalidate`. Database visibility and current catalogue data are checked
  before returning `304`; this saves unchanged response bytes, not database queries. Deleted,
  draft and hidden media do not bypass access checks. Admin responses remain private/no-store.
  Browser public reads revalidate; server-rendered and order/admin requests remain no-store.
- **Smaller catalogue responses:** `GET /products?view=summary` omits full descriptions,
  specifications and variant lists, includes the selected variant, one image and `variantCount`,
  and preserves pricing, filtering and SKU-selection semantics. Search requests six products,
  catalogue pages 24, and the homepage only eight products per feed (previously up to 100 for
  promotions). Homepage promotion rotation therefore samples that smaller feed. Product detail
  still fetches the complete record; multiple-variant cards still lead to variant selection.
- **Faster interaction:** product recommendations stream separately from the purchase controls;
  slow accessories no longer block the whole product page. Admin CSS loads only on admin routes.
  Cart drawer visibility no longer rerenders all cart-data consumers, optional browser storage
  failures keep the in-memory cart usable, and cart/checkout wait for cart hydration. Hero rotation
  pauses offscreen as well as in hidden tabs and with reduced-motion preferences. Currency
  formatters are reused. API calls have a 15-second deadline and preserve caller cancellation;
  mutations are never automatically retried because a timed-out checkout may already have succeeded.
- **Proxy:** the supplied Nginx configuration enables gzip for compressible content, bounds
  upstream timeouts and disables web response buffering for streamed pages. It takes effect only
  where that Nginx configuration is deployed, not automatically on Netlify or Render.

### Deployment and search indexes

Back up the intended database, then run `pnpm db:migrate` to apply the new centralized migration
`apps/shared/migrations/20261201050000_catalog_search_indexes.sql`. Earlier Boxly migrations do
not include these indexes. The migration enables PostgreSQL `pg_trgm` and adds partial GIN
indexes for public product/category names, descriptions and active variant names/SKUs. The
migration account must be allowed to install the extension. Indexes add storage/write overhead;
these are transactional, non-concurrent index builds, so schedule a quiet window on a large
catalogue. Short/common searches may still appropriately use sequential scans.

Deploy the API **before** the frontend, because the new frontend sends the `view=summary` query
parameter. Rebuild both services, then smoke-test search, photos, variants, cart and checkout.
No production database or deployment is changed by the local verification suite. Admin access,
payment rules and delivery workflows are unchanged by this performance update.

### Optional real-user measurements

Monitoring is **off by default**. To enable it, set both frontend-host variables
`NEXT_PUBLIC_PERFORMANCE_MONITORING=true` (requires a frontend rebuild) and
`PERFORMANCE_METRICS_ENABLED=true` (server runtime). The built-in Web Vitals hook samples 10%
of documents and sends at most ten LCP/INP/CLS/FCP/TTFB updates per sampled document. Do Not Track
and Global Privacy Control opt out. Only an allowlisted route family, mobile/desktop class,
metric name and numeric value are submitted: no customer IDs, paths, queries, cookies or
referrers. Admin route families are excluded. Hosting access logs have their own retention
policy and are not controlled by this collector.

The same-origin `/performance` endpoint rejects unexpected fields and bodies above 512 bytes,
has a best-effort 120-request/minute **per-process** cap and logs sanitized `storefront.vital`
events. It is not a durable analytics database, distributed rate limiter or unique-visitor
counter. Verify that proxy/public origins match before enabling it; inspect host logs and set
retention/access controls. Metrics can update more than once, so do not treat log rows as visits.

### Verification and limits

The production storefront CSS decreased from 100,147 to 69,185 uncompressed bytes (about 31%),
or 19,034 to 14,102 bytes with gzip (about 26%); admin styling remains available on admin routes.
Verified locally: 195 API tests (including 12 real PostgreSQL cases), 117 frontend tests,
both production builds, lint and type checks, and a final 35-scenario browser pass covering
cards, hero promotions, search, shopping and the four new performance checks. Browser coverage checks mobile and
desktop in both themes, a sub-75 KB CSS budget, thumbnail sizing, conditional image responses,
and purchase controls appearing while a deliberately slow accessory response is pending.
Unit tests cover cart rerenders/storage failures, cancellation/timeouts, payload validation,
image cache bounds, visibility checks and summary response semantics.

`test/catalog-performance.integration.test.ts` uses only an explicitly provided localhost
`TEST_PERFORMANCE_DATABASE_URL`, creates a disposable schema and applies centralized migrations.
It compares full/summary pricing and payload sizes and checks a selective indexed search on
3,000 synthetic products. Database integration suites serialize their isolated schema lifecycle
with an advisory lock because PostgreSQL extensions are database-wide. This proves correctness
and index usability, not production latency.
Run API/frontend tests and lint, build both services, then run
`pnpm --filter @electro/web exec playwright test e2e/storefront-performance.spec.ts`.
The local checks do not establish a live Lighthouse score or real-device Core Web Vitals.
Nginx still needs `nginx -t` and streaming/compression checks on the deployment host; no local
Docker daemon or Nginx runtime was available for that check.

## Prerequisites

- Node.js 20.9 or newer
- pnpm 10
- Docker with Compose

## Local development

```bash
cp .env.example .env
pnpm install
pnpm infra:up
pnpm db:migrate
pnpm --filter @electro/api admin:create
pnpm dev
```

Copy `.env.example` to `.env` first, then set `DATABASE_URL`, `ADMIN_EMAIL`, and a unique `ADMIN_PASSWORD` containing at least 12 characters. If PostgreSQL already runs locally, you can skip `pnpm infra:up`; create the `electro_dougaz` database and ensure the account in `DATABASE_URL` owns it.

The checked-in example matches the local Docker Compose database (`electro` / `local-development-only`) and resolves migrations and media relative to their package working directories. These credentials are development-only and must be replaced with secret-managed values in every deployed environment. The real `.env` is ignored by Git.

The PostgreSQL 18 container mounts its named volume at `/var/lib/postgresql`, allowing the image to manage its major-version-specific data directory. Do not change this back to `/var/lib/postgresql/data`; upgrades require an explicit backup/restore or `pg_upgrade` procedure.

Services:

- Storefront/admin: `http://localhost:3000`
- API: `http://localhost:4000/api/v1`
- API documentation: `http://localhost:4000/docs`
- Health endpoint: `http://localhost:4000/api/v1/health`
- Database readiness: `http://localhost:4000/api/v1/health/ready`
- Swagger API reference: `http://localhost:4000/docs`

## Implemented API foundation

- Database-backed administrator login, hashed/revocable bearer sessions, logout, and current-user lookup.
- Public categories, product search/detail, idempotent checkout, and private order tracking by reference plus phone.
- Authenticated product/category management, inventory corrections with audit history, order search/detail, and validated status transitions.
- Transactional stock reservation during checkout and automatic stock release when an eligible order is cancelled.
- Integer millimes for all monetary values; prices supplied by the browser are ignored and recalculated from PostgreSQL.

The NestJS API imports the `pg` driver directly because it runs as CommonJS in development. The `@electro/database` package remains responsible for migration tooling; do not expose its raw ESM TypeScript source as a CommonJS runtime dependency.

Swagger is hosted by the Fastify adapter and therefore requires the API's explicit `@fastify/static` runtime dependency; production smoke tests must start the compiled process in addition to running TypeScript checks.

Create orders with a new UUID in the `Idempotency-Key` header. Admin requests use `Authorization: Bearer <token>` returned by `POST /api/v1/admin/auth/login`. The `online_card` checkout path is disabled and returns HTTP 400 until bank integration is ready. A verified ClicToPay server callback and payment-session adapter are still required before enabling online payment in production.

## Quality gates

Run these before opening a merge request:

```bash
pnpm format:check
pnpm lint
pnpm typecheck
pnpm test
pnpm build
```

## Deployment baseline

The initial production target is one Linux VPS with Nginx and Docker Compose. PostgreSQL is private and is never exposed through Nginx. Product media uses a persistent volume initially; the storage interface will allow migration to Tunisian S3-compatible object storage later.

Production requires off-server encrypted backups, tested restoration, WAF/anti-DDoS protection, monitoring, admin MFA, and merchant-owned ClicToPay credentials.

## Storefront UI standards

- The brand system uses the client-provided indigo-blue and crimson-red logo palette through shared CSS tokens.
- The header uses the enhanced transparent `public/logo/logo-enhanced.png` asset; retain the original JPEG as its source reference.
- Render the wide logo at its native approximate 2:1 aspect ratio on a contrast-safe surface; never force it into a square container.
- Shared cart controls own their complete layout and hide the quantity badge when empty, so nested page headers cannot expose raw or misleading values.
- Footer branding reuses the primary logo, brand palette, trust indicators, and accessible high-contrast navigation in both color schemes.
- Product discovery is search-first, with category shortcuts and a direct path to current offers.
- Interactive targets are at least 44px, mobile navigation respects bottom safe areas, and layouts support small phones through desktop screens.
- New screens must support light and dark color schemes, visible focus states, reduced motion, and explicit loading, empty, error, and success states where data is involved.
- Business and authorization rules remain in the API; hiding an admin control in the UI never replaces server-side permission checks.

## Implemented storefront journey

The responsive guest-shopping UI currently includes:

- Search results and category catalogues, including explicit empty states.
- Product detail pages with specifications, availability, add-to-cart, and direct checkout actions.
- A browser-persisted guest cart, quantity editing, order summary, and responsive checkout form.
- Cash-on-delivery and ClicToPay choices. ClicToPay redirection is intentionally a UI placeholder until the merchant credentials and server API are connected; card details are never collected by this application.
- Order tracking UI, delivery/returns guidance, contact routing, legal-content placeholders, and loading/error/not-found states.
- A compact footer with shopping, support, tracking, and legal navigation.

Primary routes are `/recherche`, `/categories/[slug]`, `/produits/[slug]`, `/panier`, `/commande`, and `/suivi-commande`. The homepage, search, category pages and product details read published products from the API with caching disabled. Legal text and merchant contact details are visibly marked for client validation before production.

## Administration workspace

The responsive administration workspace starts at `/admin/connexion`. It is designed for daily use by non-technical store staff and includes:

- An action-oriented dashboard with daily indicators, low-stock warnings, recent orders, and prioritized tasks.
- Searchable and filterable order management with a clear status workflow and payment visibility.
- Product listing, guided creation/editing, draft publishing, prices, inventory thresholds, and image selection.
- Product photos accept JPEG/JPG/JFIF, PNG, and WebP (5 MB each, eight per product). The authenticated upload API decodes files, limits decoded pixels, rejects animated/unsupported files, strips metadata, and stores optimized WebP images. Draft images require admin authentication.
- Fast stock correction, category organization, and store/payment/delivery settings.
- Desktop sidebar, tablet drawer, mobile safe-area navigation, light/dark themes, accessible touch targets, and explicit success/empty states.

Administrator login/logout, product creation/editing/listing, category creation, inventory adjustment, dashboard summaries, order lists/details/status updates and customer tracking use the database-backed API. Drafts remain admin-only; published products appear on all storefront catalogue pages. Store settings are editable by the owner; other staff see public settings read-only. The Équipe page and navigation entry have been removed; existing administrator accounts and server-side role permissions are unchanged. Selected photos are uploaded on save; local public/products files remain a fallback. Before production, MFA, account recovery, durable shared media storage/backups, and complete role-aware UI handling are still required. ClicToPay credentials must remain in server-side secret storage and must never be exposed to the browser or committed to source control.

The admin browser uses the same-origin Next.js proxy and a secure production `HttpOnly`,
`SameSite=Strict` cookie with Origin/custom-header CSRF protection. Bearer tokens remain
server-side; opt-in persistent sessions expire after 30 days and logout revokes them.
See the deployment notes at the top of this README before updating the frontend and API.

## Local cash-on-delivery test flow

The header and mobile cart controls open an accessible modal drawer without changing the
current URL. Customers can change quantities, remove items, review the subtotal, and close
the drawer to continue browsing. Checkout still navigates to `/commande`. The direct
`/panier` route remains available for existing bookmarks. The drawer uses native dialog
focus containment, Escape dismissal, backdrop dismissal on wider screens, body-scroll
locking, safe-area spacing and reduced-motion support; it shares the existing persisted cart.

Storefront product cards display a prominent **Disponible** or **Rupture de stock** badge
over the image; product details use the same badge without displaying inventory counts.
Availability is based on the current product stock (> 0). Sold-out purchase controls remain
disabled. Admin inventory quantities and customer purchase-quantity selection are unchanged.
This is presentation-only: stock quantities are still used by cart limits and API validation.
For the optional read-only catalogue browser check, start the local API with at least one
published product, build the web app, set `TEST_LIVE_CATALOG=1`, then run
`pnpm --filter @electro/web exec playwright test availability.spec.ts`. It checks badges on
phone/desktop layouts in both themes without changing products or stock.

Product details include a quantity selector and selected subtotal. “Ajouter au panier” adds
the selected units; “Acheter maintenant” prepares a WhatsApp order request without changing
the cart. The selector accounts for units already
in the cart and respects available stock and the API limit of 10 units per reference per order.
Quantities remain editable in the cart; checkout still validates current stock on the server.

Start PostgreSQL with `pnpm infra:up`, then apply existing migrations with `pnpm db:migrate`.
Run `pnpm --filter @electro/api dev` and `pnpm --filter @electro/web dev` in separate terminals.
Restart both after pulling changes. Admin credentials are the values used with `admin:create`;
editing the environment file alone does not reset an existing account password.

1. Sign in at /admin/connexion and edit or create a product with a positive stock quantity.
2. Set visibility to **Publié — visible**, then save. Keep the slug shown in the edit form.
3. Select photos in the product editor and save. Reopen the editor to verify persisted thumbnails.
   Published photos appear in listings, the product gallery and the cart. With no uploaded images,
   **public/products/<slug>.jpg** (also .jpeg, .jfif, .png, .webp) remains a local fallback;
   filenames must use lowercase slugs. Missing fallback images display a lightweight SVG placeholder.
4. Visit /, /categories/smartphones, /recherche, and the product detail. Drafts and hidden categories are not public.
5. Add to the cart, enter delivery details at /commande, and choose cash on delivery.
   The API calculates prices and delivery charges; the UI shows the real order reference only after success.
   Failed requests keep the cart. Retries reuse an idempotency key; concurrent requests reserve stock once.
6. Open /admin/commandes, then confirm → prepare → ship → deliver the order.
   /suivi-commande requires the reference and matching phone number.
   Delivery status does not assert that cash was collected; payment remains non-encashed until a separate reconciliation workflow is implemented.
7. Test another order and cancel it before shipping. Its reserved stock is restored once.
   Check /admin/stock and its audited correction form.
8. Verify sold-out products, insufficient stock, invalid transitions, incorrect tracking phone,
   duplicate SKU/slug, API unavailable, expired login, and logout.

The cart storage version was advanced to discard obsolete demo product IDs. Reload the page and
add products again if you had an old demo cart. The API supports one default variant per product
in the current editor; advanced option/variant management remains outside this local test flow.

### Admin design and browser audit

#### Guided stock management

`/admin/stock` includes stock-health counters, name/SKU search, availability filters, and
per-product adjustment shortcuts. Choose **Ajouter du stock** or **Retirer du stock**, then enter
a positive quantity. The interface previews the resulting stock and blocks invalid quantities
and removals larger than the displayed availability. The server remains authoritative when
orders change stock concurrently. A successful adjustment updates the table from the returned
quantity without a second write or a potentially misleading refresh failure.

The former **Motif** field is now **Pourquoi modifiez-vous le stock ?**, with understandable
reasons (supplier delivery, damaged item, loss, counting correction, etc.) and optional details.
**Autre raison** requires details. The reason and details are stored in the existing stock
movement record. No schema change is needed. Orders already reserve stock automatically;
do not manually remove stock again for a website order. Regression tests cover additions,
removals, over-removal, reasons, search and failed saves.

#### Editable store settings

Apply `pnpm db:migrate` before starting the updated API. The additive migration
`apps/shared/migrations/20261020010000_store_settings.sql` creates a singleton settings row.
Until the first save, delivery fees retain the `DELIVERY_FEE_MILLIMES` environment default.
After saving, the database is authoritative; changing the environment no longer overrides it.

At `/admin/parametres`, owners can edit phone, WhatsApp (international digits without `+`),
public email, address, opening hours, delivery fee in DT, estimated delivery time, and a private
notification email. The page provides section navigation, a live preview, save/cancel controls,
unsaved-change feedback, light/dark themes, and responsive layouts. Other roles cannot edit or
retrieve the private settings endpoint. Public contact details appear on `/contact`; delivery
information appears on `/livraison` and the saved fee is used by checkout and new orders.
Previously created orders retain their original delivery charge.

`GET /api/v1/settings` returns only public fields. Owner-only `GET/PUT /api/v1/admin/settings`
validates updates and uses a revision to reject stale saves with HTTP 409. On conflict, copy any
unsaved changes before reloading. Writes record the actor and revision in `audit_logs` in the
same transaction. No notification email is included in public responses or audit metadata.

**Email delivery is not connected:** the notification address is stored, but no automatic email
is sent. A server-side email provider and reliable delivery/retry processing are still required.
Payment credentials and ClicToPay activation remain outside this page.

Regression coverage includes save/cancel/conflict/read-only UI tests and isolated PostgreSQL
flow tests for permissions, validation, persistence, privacy, stale saves, auditing, and new
versus existing order delivery fees. The flow runner applies all centralized migrations to its
temporary schema and never writes test settings into the real shop.

#### Responsive browser checks

The admin login displays the logo and Electro Dougaz together on one line at desktop and
mobile sizes. The promotional headline and introductory paragraph were removed; the feature
list and login form remain, with “Se connecter” as the page heading.

The admin workspace uses shared, scoped styles in `apps/web/src/app/admin.css`:
consistent panel spacing, responsive table cards, icon-led actions, a mobile navigation
drawer with focus trapping and Escape dismissal, and light/dark themes. Subtle transitions
respect reduced-motion preferences. Product, order, stock, category and settings
screens share the same controls and spacing; unavailable backend features remain explicit.

Run the visual/interaction audit separately from the development server:

```powershell
pnpm --filter @electro/web exec playwright install chromium
pnpm --filter @electro/web build
pnpm --filter @electro/web test:ui
```

The audit starts an isolated production server on port 3100 (leave this port free).
It intercepts API calls with synthetic fixtures: it does not create products, modify orders,
or use real administrator credentials. It checks all 10 admin routes at 360, 768, 1024 and
1440 pixels in both themes for overflow, clipped controls, touch-target size and browser
errors, plus keyboard navigation, password visibility, landscape form actions and order
failure states. Screenshots are written to
`apps/web/test-results`; the report is in `apps/web/playwright-report`. These Chromium
checks supplement, rather than replace, real-device and live API acceptance testing.

### Product promotions

In **Produits → Ajouter / Modifier**, enable **Promotion du produit**, enter the original
price and a lower promotional price, then save. A live preview shows the calculated discount.
Public product cards and detail pages display a red percentage badge, the crossed-out
original price and the sale price. Discounts are rounded down to one decimal place to avoid
overstating savings. Use a genuine reference price.

The cart and server-side checkout use the promotional price; existing orders keep their
recorded prices. Disable the promotion and save to restore the original price. Promotions
remain active until manually disabled (no scheduled expiry). Existing price fields are reused;
no database migration is required. The footer help/contact strip has been removed.

### Extended guest shopping experience

- `/recherche`, categories and `/promotions` share server-side price/category/availability/promotion
  filters, sorting, reset controls and pagination (24 products per page). Filters match a single
  active option, not unrelated prices/stock from different options. Cards link to the displayed option.
- Admin product editing supports a primary option and up to 19 additional combinations, each with
  its own SKU, price, optional promotion and stock. Removing an option deactivates it without deleting
  order history. Customers select a combination before purchase; cart lines are separate by option.
- Specifications use one `Label : Value` per line. Warranty text must reflect the actual offer.
  Product details show configured delivery estimates, payment availability and return-policy links.
- Galleries have thumbnails and a keyboard-dismissable zoom dialog. Uploads are sent individually
  after the product save; failures are shown explicitly and identical image retries are deduplicated.
  Removing an image removes its database association, not its retained file. There is no automatic
  orphan-file cleanup; arrange retention-aware housekeeping and backups before production.
- Checkout validates delivery fields inline, supports all 24 governorates, fetches a fresh server quote,
  and rejects a changed total at confirmation. Requests retain their idempotency key for network retries.
  The success screen offers reference copying; no customer account is created.
- Tracking uses reference plus phone and exposes only status/history, not the address or customer
  name. New references contain 96 random bits. PostgreSQL-backed throttling permits 10 requests per
  IP per minute. Behind a proxy, configure trusted client-IP handling deliberately; do not blindly
  trust forwarded headers. Statuses are admin updates, not live courier locations or SMS notifications.

Apply `pnpm db:migrate` before starting the updated API (new migration:
`apps/shared/migrations/20261021010000_product_details.sql`). `MEDIA_ROOT` is the image storage directory
resolved from the API working directory; the example uses `../../media-data`. Use an absolute path
and a persistent backed-up volume in production. `MEDIA_DIRECTORY` is an optional override used by
isolated tests. With `MEDIA_DRIVER=local` (the default), image bytes stay on disk, while PostgreSQL
stores image references and metadata. Multi-instance deployments must use shared storage or the
Cloudinary adapter described below; never rely on an ephemeral host's disk for uploaded photos.
The API JSON request limit is 8 MB to accommodate a single base64-encoded 5 MB image; configure the
reverse proxy accordingly and enforce HTTPS and upstream request limits in production.

### Cloudinary product images (free-hosting test deployment)

Public `/api/v1/media/:id` responses explicitly set `Cross-Origin-Resource-Policy: cross-origin`
after catalogue visibility checks, so images can be embedded by a separately hosted storefront.
Other routes retain Helmet's restrictive default, and admin images remain authenticated and
`private, no-store`. CORS settings still govern browser API requests; do not disable Helmet globally
to fix image embedding. Regression tests exercise these headers with the actual Helmet plugin.

Admin list thumbnails are bounded to their 48px container and use `object-fit: contain`, independent
of the larger editor previews. Saved-photo rows reserve separate image/text/action columns and
stack the action on small screens, using existing light/dark theme tokens. The first saved photo is
the main catalogue image. Each product accepts **8 photos total, 5 MB per photo** (JPG/JFIF, PNG or WebP).
`pnpm --filter @electro/web exec playwright test product-photos.spec.ts` verifies loaded images,
thumbnail/text separation, editor responsiveness at 320/768/1440px in both themes, and the combined
saved/new photo limit (build the web app first).

The shared API client adds a default JSON `Content-Type` only for non-empty serialized string
bodies. Bodyless requests (notably photo `DELETE`) omit that default, and FormData/Blob requests
retain browser-generated types. Explicit caller headers and admin authentication are preserved via
`Headers`. This prevents Fastify rejecting photo removal before replacement uploads can run.
Unit tests cover body/header variants, empty responses and session errors; photo browser tests cover
removal, replacement, and retry after a failed deletion without uploading twice. After deploying a
frontend change, refresh the admin page, remove one saved photo, optionally select a replacement,
save, reopen the product and verify its saved photos and storefront gallery. Product details save
before photo operations; a photo failure does not undo those details. Use an existing test product,
not a duplicate, when retrying. No database migration or provider-secret change is needed.

Set these **backend-only** environment variables in Render's Environment settings:

```dotenv
MEDIA_DRIVER=cloudinary
CLOUDINARY_URL=cloudinary://<api_key>:<api_secret>@<cloud_name>
```

Replace placeholders privately with credentials from Cloudinary Settings > API Keys. URL-encode
credential characters if needed. Never commit the real URL, put it in `.env.example`, add a
`NEXT_PUBLIC_` prefix, or expose it in screenshots/logs. Keep local `.env` on `MEDIA_DRIVER=local`
unless deliberately testing Cloudinary. No unsigned upload preset or frontend credential is needed.
The API fails startup for an unknown driver, malformed URL or missing Cloudinary configuration.

- The existing manager-only upload endpoint validates/normalizes JPG/JFIF/PNG/WebP to metadata-free,
  bounded WebP before sending a signed HTTPS upload to Cloudinary. SVG and animated files stay rejected.
- Files use authenticated delivery, not public Cloudinary URLs. The existing API reads the bytes
  only after checking product/category visibility (or admin authentication), using a short-lived
  signed download URL that never reaches the browser. Draft/hidden images remain protected; image
  admin responses remain `no-store`. Public images use mandatory HTTP revalidation and bounded
  in-process image caching, with a fresh database visibility check even before a `304` response.
  Cache misses still use API bandwidth and Cloudinary authenticated downloads. Provider download
  URLs never reach the browser; monitor both providers' allowances.
- Provider calls have 20-second timeouts, fixed HTTPS destinations, no redirects, bounded download
  size and sanitized errors. Credentials and upstream error bodies are not returned or logged.
- Content-hash keys and non-overwriting uploads make retries safe. A product-row lock serializes
  uploads/limit checks; it may be held for the provider timeout. Eight photos per product remain
  the limit. Failed storage writes do not create image associations. A successful upload followed
  by a database failure can leave an unlinked asset; arrange retention-aware housekeeping later.
- PostgreSQL `object_key` stores `cloudinary:<sha256>.webp` for remote files; old hash-only keys
  continue to use local disk. **No schema migration is required for this adapter.** Switching drivers
  does not transfer old images. For the new hosted test shop, re-upload photos through its admin UI.
  Keep the same Cloudinary product environment across redeployments. Local records still need their
  original files; switching back to local does not download remote assets automatically.
- Removing a photo unlinks its database association only; the stored asset is retained for recovery,
  just like local files. Do not bulk-delete Cloudinary assets without checking DB references/backups.

Verification (no live Cloudinary account used by automated tests):

```powershell
pnpm --filter @electro/api test
pnpm --filter @electro/api typecheck
pnpm --filter @electro/api build
pnpm --filter @electro/api test:flow
```

`test:flow` requires local PostgreSQL and forces local media storage in an isolated schema/temp
directory; it never uploads to Cloudinary. Mocked adapter/service tests cover signing, privacy gates,
retries, persistence across instances, validation, remote failures and credential redaction.
After setting real secrets, smoke-test the hosted service: upload a draft photo (admin preview works,
public image endpoint returns 404), publish and view it in the shop, restart/redeploy the API and
check it again, then hide/remove it and confirm the public endpoint returns 404. Confirm no provider
secret or signed Cloudinary URL appears in browser responses. Live provider verification requires
your configured account; mocked tests cannot establish that the account credentials/quotas work.

`API_INTERNAL_BASE_URL` optionally overrides the server-side API address. Browser requests still use
`NEXT_PUBLIC_API_BASE_URL`; neither value contains credentials. UI tests run a synthetic catalogue
server on port 4101 and Next.js on port 3100, without modifying shop records. Keep both ports free.
Use `TEST_LIVE_CATALOG=1` only for the existing opt-in live catalogue check.

```powershell
pnpm --filter @electro/web test
pnpm --filter @electro/api test
pnpm --filter @electro/api test:flow
pnpm --filter @electro/web build
pnpm --filter @electro/web exec playwright test shopping-features.spec.ts
```

The expanded isolated API flow covers option CRUD/stock, server quotes, stale-total rejection,
promotion filters, upload validation/persistence/draft privacy, image removal and tracking throttling.

Browser regression checks for category shortcuts compare the actual clickable cards with the
bottom navigation, not decorative section padding or a fixed screen coordinate. Coverage includes
short phones, wrapped labels, a 34px safe-area inset, and light/dark themes; a synthetic overlap
case verifies that genuinely obscured cards still fail. WhatsApp quantity checks select the unique
accessible combobox and wait for its updated link, ignoring hidden streamed copies while retaining
strict failures for accessible duplicates. Run after a web build:
`pnpm --filter @electro/web exec playwright test e2e/category-shortcuts.spec.ts e2e/whatsapp.spec.ts`.
These tests use synthetic catalogue data and do not contact WhatsApp or production services.
Category covers also detect images that failed before JavaScript hydration and display their
icon fallback without retry loops. A browser regression delays JavaScript until the image errors
have occurred; unit tests distinguish failed, still-loading and successfully loaded images.

Browser journeys cover gallery selection/zoom, sold-out options, checkout errors/confirmation,
filters and tracking at 360, 768 and 1440 pixels in both themes. Real-device and courier/bank acceptance
testing are still needed before launch.

### Regression commands

Browser requests use the explicit CORS policy in `apps/api/src/config/cors.ts`.
`CORS_ORIGINS` must list the frontend origins (including the port). The policy allows
PUT for product edits and PATCH for order status/stock updates, as well as the authorization,
JSON and idempotency headers. Restart the API after changing this configuration.
The API tests include real Fastify preflight checks and rejection of untrusted origins;
HTTP-only flow tests do not by themselves verify browser CORS behavior.

```powershell
pnpm --filter @electro/web test
pnpm --filter @electro/api test
pnpm --filter @electro/api test:flow
```

The opt-in `test:flow` command builds the API and runs real HTTP-handler/database checks using a
random `commerce_test_<uuid>` PostgreSQL schema on localhost. It creates its own administrator,
products and orders, then drops only that test schema. Shop data is untouched. The local database
user needs permission to create/drop a schema. Tests cover authorization, draft/publish/edit,
search/category/detail, totals, concurrent idempotency, stock reservation, order processing,
tracking privacy, cancellation, stock adjustments, categories and logout.

### Admin catalogue, stock history and delivery notes (November 2026)

**Deployment prerequisite:** apply `apps/shared/migrations/20261109010000_stock_history.sql`
with `pnpm db:migrate` against the intended database **before deploying the new API**. It adds
stock before/after snapshots, retry keys and new movement reasons. Back up the database first.
Use the existing secret environment configuration for Neon; never commit a connection URL or
paste it into chat. This change does not migrate or modify the hosted database automatically.
Then deploy the API and frontend. No new production environment variable is required.

- **Catégories:** Masquer / Afficher changes storefront visibility and keeps the category and
  products editable in admin. Hidden categories also block public product/media/checkout access.
  Supprimer requires confirmation and an empty category; move its products first. Manager/owner
  permissions are required, and actions are audited. The product editor includes hidden categories.
- **Produits:** filter Disponible, En rupture or À réapprovisionner before server pagination.
  Rupture means **all active options have zero stock**; low stock means at least one active option
  is at/below its alert threshold. The displayed quantity totals all active options.
- **Stock:** the history lists date (Africa/Tunis), product/SKU, signed quantity, before → after,
  reason, order reference and actor. Search, date and entry/exit filters use 50-row pages. Initial
  stock, product-editor changes, manual adjustments, order reservations and cancellations are
  recorded transactionally. Old movements remain intact with unknown historical balances shown
  explicitly; no fabricated backfill. Manual retries reuse a UUID so a network retry cannot add
  the same stock twice. Historical product names/SKUs follow the current catalogue values.
- **Documents:** single-order documents and bulk delivery notes share the logo, blue/red palette,
  customer/address/SKU/quantity details, recorded collection balance and signature fields.
  They are operational documents, **not fiscal invoices or proof of payment**. Returned/cancelled
  orders are marked not to collect payment. Browser Print → Save as PDF remains the export method;
  enable background graphics if your browser/printer omits the colours.
- **Commandes → Bons de livraison groupés:** select individual checkboxes (or the current page),
  then Préparer la sélection; selections can span pages, maximum 50. Changing filters clears the
  selection; changing the dates/status also clears a prepared period preview. Alternatively set
  both dates and choose Préparer la période. This uses order
  **creation dates in Tunis time**, both days inclusive, plus the status filter; the text search is
  deliberately not applied to a period export. Every order status is allowed and printed clearly.
  More than 50 matching orders produces an error, never a silently incomplete batch. Narrow the
  dates/status or select specific orders. Preview before printing; each order starts a fresh page,
  and long item lists may continue across pages. Documents are fetched through authenticated,
  non-cacheable requests and are not stored as public PDF URLs.

Verification:

```powershell
pnpm --filter @electro/api test
pnpm --filter @electro/api test:flow
pnpm --filter @electro/web exec vitest run --maxWorkers=1
pnpm --filter @electro/web build
pnpm --filter @electro/web exec playwright test admin-operations.spec.ts commerce-management.spec.ts
```

The API flow includes category hide/restore/safe deletion and permissions, mixed-option stock
filters, concurrent stock retries, before/after history, product-editor changes and delivery-note
date boundaries. It requires running **local PostgreSQL**; optional `TEST_DATABASE_URL` overrides
the local `.env` connection for a disposable local test server (remote hosts are still refused).
Browser tests use synthetic data at 360, 768 and 1440px in light/dark mode and check branded,
two-order PDF pagination. Run a hosted smoke test after migration/deployment: hide/restore a test
category, add five units and verify the history, select two test orders, save the PDF and check
both references, logo, totals and page breaks. These automated checks do not verify hosted secrets,
live customer data or a physical printer.

## Storefront promotion showcase

### Shared product cards

Catalogue cards share product data and actions across homepage, promotions, categories and search.
Desktop and homepage cards keep a dedicated availability/discount row and contained 4:3 imagery.
Mobile catalogue pages use the two-column, square-photo layout described above, with overlaid
badges and 44px actions. Titles stay limited to two lines. Promotion actions use the brand red; normal actions
use blue. Sold-out single options are disabled, while multi-option products retain selection.
Hover-capable devices receive gentle lift/zoom; touch actions have press feedback. Reduced motion
disables transforms/transitions, and keyboard focus remains visible. No inventory count is exposed.

### Live catalogue search

The homepage (desktop/mobile) and inner storefront headers share an accessible autocomplete.
Focus shows visible category shortcuts and a promotions link; typing requests up to six public
products after 250ms. Public search matches product names, descriptions, category names and active
variant names/references (case-insensitive substring matching, not typo correction). Category
suggestions also ignore accents. Cards show images, actual prices/discounts and availability,
never stock counts. Arrow keys navigate, Enter chooses, and Escape/outside click dismisses.
Full results remain available with the existing price, stock, category and promotion filters.
Requests are aborted on changes/close, stale responses ignored, and requests time out after 10s.
Categories are revalidated when the search field reopens. Public catalogue responses may use the
browser HTTP cache with mandatory revalidation; search history is not saved in local storage.
Network errors and empty results have distinct messages. No migration or search service is needed;
deploy both API and frontend for the expanded category/reference matching.
Tests: `store-search.test.tsx`, `catalog-search.test.ts`, and `e2e/store-search.spec.ts`.

On phones (up to 760px), the homepage header reserves separate grid columns for the menu,
brand and cart. The cart displays its icon/count rather than a wide total; its accessible
label and drawer retain cart details. Only the delivery announcement is shown on phones,
and search stays on its own row. Responsive tests check overlap, tap targets and cart opening.

The former homepage-only Netlify badge reservation has been removed following the VPS
deployment. Customer pages now share the bottom navigation and native safe-area spacing
described in "Persistent mobile storefront navigation" above. There is no hosting-logo gap.

The homepage header and hero share a branded blue/red treatment, highlighted promotions navigation,
layered decorative background, framed product spotlight and prominent savings/discount labels.
Entrance and hover effects use CSS transforms/opacity, stop after entry (no perpetual decorative
animation), and respect reduced-motion preferences. These styles are homepage-scoped so checkout
and admin navigation remain unchanged; mobile layouts retain 44px interaction targets.

The homepage hero samples up to three distinct, in-stock active promotions from the first
100 eligible catalogue results on each page request. It displays one offer at a time,
with its actual image, discount, previous price, current price, savings and product-option link.
Offers rotate every six seconds; hover, keyboard focus, a hidden browser tab or reduced-motion
preferences suspend rotation. Manual navigation pauses rotation until explicitly resumed.
One offer has no carousel controls; no offers retains the original hero illustration.
The homepage promotion grid uses a padded, bounded responsive panel and shows up to four offers.

Checks: `pnpm --filter @electro/web test`, `pnpm --filter @electro/web build`, then
`pnpm --filter @electro/web exec playwright test e2e/hero-promotions.spec.ts`.
Browser checks use the synthetic catalogue, not the production database.

## Boxly delivery integration (API v1)

### Ownership and permanent traceability

Boxly owns carrier delivery data and its financial/manifest/support workflows. The shop
owns sales, preparation and physical stock decisions. We do not duplicate features that
the supplied API cannot synchronize. Links open the official Boxly dashboard, not invented
parcel-specific URLs. No new dashboard refresh timer is introduced.

Apply **`20261201040000_boxly_traceability.sql`**, after the earlier Boxly migrations,
before deploying this code (`pnpm db:migrate` against the intended database). It adds an
append-only-by-application carrier event archive and an order-history source field. No
payment records, order records or stored snapshots are deleted. Existing actor-less history
is labelled `system`, not retrospectively claimed to be Boxly-generated.

- Each validated synchronization archives the previous snapshot's events and newly observed
  events, deduplicated by order/reference/status/carrier timestamp. Later omissions do not
  erase earlier observations; distinct conflicting events remain visible. Historical snapshots
  are imported on their next successful synchronization, not fabricated or recovered from data
  never received. Stale worker claims and invalid responses cannot add events.
- The admin **Traçabilité de la commande** combines local status changes, Boxly observations,
  the linked BX reference and historical money entries, with source, carrier time and archive
  insertion time (not a reconstructed first observation date for legacy snapshots).
  The most recent 1,000 archived carrier events are displayed per order;
  older events remain stored. The latest carrier snapshot remains a separate operational view.
- Manual `shipped`, `delivered` and `delivery_failed` overrides are blocked for Boxly-linked
  orders in both UI and API. Preparation, permitted cancellation and physical-return decisions
  remain local workflows. Unknown Boxly codes are retained without guessing their meaning.
- Recently delivered/returned orders continue to be checked for **30 days** from their latest
  local delivery/return event (legacy fallback: order update date), normally **once daily**.
  This records later carrier events without reopening orders, inventing payment confirmation,
  or restoring stock. After that window, the existing manual synchronization button can fetch
  more tracking; this is a refresh, not duplicate data entry.
- All local financial entries for orders with a Boxly shipment are **read-only**. Existing
  collection/receipt/refund entries remain visible with their author/date/note. New writes
  are rejected server-side too, even when the integration is paused. Existing idempotent
  replays still return their original entry. Non-Boxly order accounting is unchanged.
- Sales and delivery reports include Boxly orders, but financial totals/balances exclude them.
  Their financial status reads **Géré dans Boxly — non synchronisé**; missing payment data is
  not treated as zero collected or an unpaid balance. CSV money columns are explicitly labelled
  local entries only. Printed Boxly order documents do not infer an outstanding COD balance.
  Historic local finance is not a live Boxly balance or proof of transfer.

There is **no payment, fee, settlement, manifest or ticket API** in the supplied contract.
Those activities stay on Boxly; no automatic financial synchronization is claimed. True
receipt by the shop also cannot be inferred from a delivery status or an ambiguous "paid" label.
The documented bordereau response is JSON data, not an official printable label file.

Verified locally for this traceability update: **186 API tests** (including 10 isolated
PostgreSQL integration cases), **108 frontend tests**, and **4 Boxly browser scenarios**
(360/1440 px, light/dark), plus API/frontend lint and production builds. Integration tests
apply all centralized migrations in a disposable schema and check archived history,
terminal follow-up, finance/status write guards and public tracking privacy. No live
Boxly requests or production database changes are made by these tests. Run the API suite
with an explicit localhost-only `TEST_BOXLY_DATABASE_URL` to include database cases;
without it those cases are skipped.

Opt-in backend integration: confirming a COD order atomically queues one Boxly shipment. The admin supplies the **city/locality** (not inferred from the governorate), reviews all 14 API fields, and can provide the second phone, declared weight, piece count, contents, notes, fragile and opening permissions. Existing confirmed orders and historical parcel payloads are not backfilled or resent. Confirmation creates `type=livraison`; exchanges/returns require a separate business workflow and are not inferred from order status.

Deployment order:

1. For initial/manual setup, back up the database and run `pnpm db:migrate` against the intended database **before deploying this API**. Required migrations: `apps/shared/migrations/20261201010000_boxly_shipments.sql`, `20261201020000_boxly_operations.sql`, `20261201030000_boxly_tracking.sql`, and `20261201040000_boxly_traceability.sql`. Once the reviewed-migration automation upgrade is installed, approved future migrations run automatically; these historical migrations still require the normal initial setup. Do not run migrations concurrently.
2. Deploy the API and frontend with `BOXLY_ENABLED=false`.
3. Confirm with Boxly that COD uses TND and whether the customer delivery charge belongs in COD. Set backend-only `BOXLY_COD_MODE=order_total` (includes delivery) or `subtotal` (excludes delivery). No implicit default.
4. Add `BOXLY_API_KEY` through the API host's secret environment settings, then set `BOXLY_ENABLED=true` and restart. Never use a `NEXT_PUBLIC_` variable, commit credentials, or paste keys into chat.
5. With Boxly's permission, confirm a designated test order with a valid city and verify one BX parcel in their dashboard. This is a real creation unless Boxly supplies sandbox credentials; no live parcels were created during development tests.

The API process claims up to 100 queued parcels every 15 seconds with PostgreSQL row locking. A single parcel uses `/colis/creer`; multiple queued parcels use `/colis/creer-lot` with `{ colis: [...] }`. Batch responses, including HTTP 207, are matched by `index`, not response order. Each result is saved independently; duplicate/missing indices, duplicate references, inconsistent totals, or incorrect COD are never treated as verified success. `cree` is a batch outcome, not a delivery status. Calls use only `https://delivery.boxly.tn/api/v1`, POST JSON and a server-only `X-API-Key`, with a 15-second timeout and no redirects. An always-running API is needed for timely processing: free Render sleep delays queued work. Queued records survive restarts.

Successful creation saves the BX reference without marking the order shipped or changing payment/stock. In the admin order, **Actualiser l’envoi** reloads local submission state; **Synchroniser le suivi** calls `/colis/suivi` and uses the same validated reconciliation path as automatic polling. No remittance endpoint was supplied: tracking never marks COD as collected or received.

### Automatic tracking and order status

Apply `20261201030000_boxly_tracking.sql` **before** deploying the API. When
`BOXLY_ENABLED=true`, tracking defaults to enabled. Optional backend settings:
`BOXLY_TRACKING_ENABLED=false` pauses polling **and** automatic status changes (including
manual tracking reconciliation) without disabling parcel creation; `BOXLY_TRACKING_INTERVAL_SECONDS=300`
sets the normal per-parcel interval (60–86400 seconds). No new key or webhook is needed.

An always-running API checks for due jobs every 30 seconds, including at startup. Each
cycle claims at most ten verified linked shipments (active orders plus the recent
delivered/returned follow-up window described above) and requests `/colis/suivi`
sequentially with one saved reference per request. Five minutes is the default target,
not an SLA: API sleep, backlog, carrier latency and failures delay checks. The request
budget is at most ten calls per cycle per API instance; confirm Boxly's rate limits before
scaling replicas or shortening intervals. No dashboard interval/refetch loop is added:
reload the page to see backend updates, or use the existing synchronization button.

Only the codes evidenced by the supplied API examples are mapped:

| Boxly status         | Local order update                                                               |
| -------------------- | -------------------------------------------------------------------------------- |
| `en_attente`         | Save tracking only; never move an order backwards                                |
| `enleve`             | `confirmed` / `preparing` → `shipped` (Expédiée)                                 |
| `livre`              | `confirmed` / `preparing` / `shipped` / `delivery_failed` → `delivered` (Livrée) |
| Any other valid code | Save tracking for review; no invented transition                                 |

A matching latest history event is required for an automatic transition. Empty histories
are displayed but do not advance orders; contradictory events or timestamps more than
five minutes in the future are rejected (clock-skew tolerance).
Older or conflicting equal-time snapshots cannot overwrite newer tracking. Direct delivery
from confirmed/preparing is allowed because polling can miss intermediate carrier events;
no fictional preparation/shipping history is inserted. The actual carrier event time is
saved in order history; the local processing time is retained in the audit entry, with
action `order.status_synced_from_boxly`, source, reference and from/to statuses.

Order/shipment row locks make status, history, audit and tracking writes atomic. Duplicate
responses do not duplicate history. Durable claims and five-minute leases prevent overlapping
worker claims and recover after a process crash; stale claim tokens cannot apply a result.
Read-only tracking failures retry with capped exponential backoff (up to one hour). They do
not resend/create parcels. `tracking_failures`, `tracking_error_code`, `tracking_next_at`
and `synced_at` provide database diagnostics; the admin panel warns when the last check
could not be applied. Raw responses, secrets and customer data are not logged.

Already delivered, cancelled, returned or payment-pending orders are not automatically
advanced or reopened. Cancellation in progress blocks automatic order changes. Uncertain
parcel creation still requires manual reconciliation. Existing **verified** active shipments
are eligible after migration; old unlinked orders are not backfilled. Returns, refusals,
cancellations and failed-delivery mappings need Boxly's complete status contract and business
rules before automation. **No stock, refunds, payment status or COD ledger changes** occur.

Validation: `pnpm --filter @electro/api test`, `pnpm --filter @electro/api typecheck`,
both service builds/lints, and the admin Boxly component/browser tests. The opt-in
`test/boxly.tracking.integration.test.ts` uses only an explicit localhost
`TEST_BOXLY_DATABASE_URL`, creates a uniquely named disposable schema, applies all centralized
migrations, tests concurrent workers/duplicate updates/rollback/recovery, then removes only
that test schema. It never reads `.env`, uses `DATABASE_URL` as a fallback, or contacts Boxly.
Example against a **disposable local PostgreSQL** instance:

```powershell
$env:TEST_BOXLY_DATABASE_URL = 'postgresql://boxly_test@127.0.0.1:55439/postgres'
pnpm --filter @electro/api exec vitest run test/boxly.tracking.integration.test.ts
Remove-Item Env:TEST_BOXLY_DATABASE_URL
```

Verified locally on 2026-12-01: 182 API tests (including six real PostgreSQL tests),
103 frontend tests, four Boxly admin browser checks, both production builds/lints,
and API type checking pass. No real carrier calls were made. The production migration
and a controlled check against Boxly remain deployment responsibilities.

Safety: there is one shipment row per order and **no automatic resend**. HTTP errors, timeouts or malformed responses become `uncertain`. A process interrupted during submission is flagged after five minutes. Check Boxly's dashboard/support before reconciliation; do not create a replacement order or delete the shipment row to retry. Read-only parcel search helps investigate, but does not automatically associate parcels by customer name or reset uncertain submissions.

Managers/owners can cancel a verified parcel before local shipment (`confirmed`/`preparing`). The API fetches fresh tracking and requires `en_attente`, then locks the local order, atomically claims and audits the cancellation **before** calling `/colis/annuler`. Concurrent requests cannot cancel twice or advance the order after cancellation is claimed. Ambiguous failures remain `uncertain`; process death can leave `requested`. Neither state is automatically retried. Only the documented `Colis annulé.` response with the matching BX reference marks carrier cancellation confirmed; it **does not cancel the store order or restore stock**. After checking physical stock, the admin can separately cancel the local order if its normal status transition permits. Local cancellation stays blocked for every other shipment cancellation state, including when the integration is disabled. Reconciliation of an ambiguous cancellation still needs Boxly/support and a controlled administrative repair.

### Fields and missing-data investigation

| Boxly field                | Source / behavior                                                                |
| -------------------------- | -------------------------------------------------------------------------------- |
| `destinataire_nom`         | Saved first name + last name                                                     |
| `destinataire_telephone`   | Saved normalized Tunisian phone                                                  |
| `destinataire_telephone2`  | Optional admin input, normalized to 8 digits                                     |
| `destinataire_adresse`     | Saved complete street address                                                    |
| `destinataire_ville`       | Required admin city/locality; never guessed from governorate                     |
| `destinataire_gouvernorat` | Saved governorate                                                                |
| `cod`                      | Server-calculated millimes / 1000; `order_total` includes delivery               |
| `poids`                    | Optional declared numeric weight; never invented from product count              |
| `nb_pieces`                | Admin-declared count, default 1; not automatically the number of purchased items |
| `nature`                   | Admin form prefilled with product names and quantities; editable                 |
| `notes`                    | Admin form prefilled with the store order reference; editable                    |
| `fragile`                  | Explicit checkbox, default false                                                 |
| `ouvrable`                 | Explicit checkbox, default false                                                 |
| `type`                     | `livraison` for this confirmation workflow                                       |

Blank optional values are omitted, not sent as empty strings. Backend validation rejects nulls, unknown options, string booleans and COD/type overrides. Local safety limits: weight 0.001–1000 (up to 3 decimals), pieces 1–100, contents 1000 characters, notes 2000 characters. These are application limits, not confirmed Boxly limits. The supplied docs do not define weight units or the exact interpretation of `nb_pieces`; confirm both before entering non-default values. Oversized contents are flagged for review, not silently truncated.

Blank legacy customer names/addresses/governorates or invalid primary phones block confirmation rather than sending incomplete recipient data. Sender fields (`client_code`, `client_nom`) come from the Boxly account associated with the API key; they are not fields in the parcel-creation contract. If sender details are empty in Boxly, check that account with their support rather than adding undocumented request fields.

The saved request preview is the exact outbound snapshot, **not proof that every field was persisted by Boxly**. The bordereau button requests `/colis/bordereau` and displays allowlisted returned fields alongside the saved request. Its documented response is JSON even for `format=pdf` or `image`: no official PDF binary, barcode, or download URL was supplied, so the application does not fabricate an official label. Fields absent from that response are labelled “Non fourni par cet endpoint”; absence does not prove the carrier discarded them. Existing parcels cannot be edited with the supplied API endpoints.

### Admin endpoints and contract limits

- `POST /api/v1/admin/boxly/parcels`: read-only `/colis/liste` lookup with `statut`, `date_debut`, `date_fin`, `search`, `per_page` (max 200); the UI requests 20. Preserves pagination metadata. Boxly documents `current_page` / `last_page` but **does not document a page request parameter**; use narrower filters until Boxly confirms it. No invented pagination parameter.
- `POST /api/v1/admin/orders/:id/boxly/tracking`: resolves the reference from the private shipment row, calls `/colis/suivi` with `{ references: [reference] }`, and persists sanitized tracking. No arbitrary references accepted from the browser.
- `POST /api/v1/admin/orders/:id/boxly/bordereau`: returns documented, allowlisted data; optional `format=pdf|image`.
- `POST /api/v1/admin/orders/:id/boxly/cancel`: manager/owner only, optional `raison` (local maximum 500 characters), persistent single-attempt cancellation.

All four endpoints require admin authentication and return `Cache-Control: private, no-store`. Raw carrier responses/unknown fields are not forwarded. The newly added HTTP client bounds JSON responses to 2 MB. Full Boxly field schemas, supported status enumeration, error schemas, weight units, label-file contract, pagination request, webhooks and idempotency keys remain undocumented in the supplied extract. Unknown valid status codes are retained without guessing store transitions.

Boxly field cards in both the confirmation preview and saved shipment display only readable
French labels and their values. Technical API identifiers (such as `destinataire_nom`) are not
shown beneath labels. This is display-only: all payload keys, stored data and carrier mappings
remain unchanged. Component tests verify all labels and values in both views.

#### Permanent product deletion and catalog price ordering

In **Admin → Produits → open a product**, owners and managers can use **Suppression
définitive** below the editor. Type `SUPPRIMER` and confirm, or cancel without changing
anything. The authenticated `DELETE /api/v1/admin/products/:id` endpoint enforces the
same permissions; fulfillment staff cannot delete products. A successful deletion
returns to the refreshed product list. Requests are not automatically retried.

Only products **never linked to an order** may be permanently deleted, including
products with existing initial stock or manual stock adjustments. Any order reference
(even cancelled orders or inactive variants) blocks deletion with HTTP 409: switch
visibility to **Brouillon — invisible** instead. Product and variant locks plus foreign
keys protect concurrent order/stock operations. Products, variants, media associations
and accessory links are removed atomically with an actor/time-stamped `product.deleted`
audit entry recording the removed identities and final stock. No orders, payments or
stock movements are deleted. Stock history remains searchable using retained product,
variant and SKU snapshots; old adjustment request keys cannot be reused. Failure to
write the audit rolls back the entire deletion. As with individual image removal,
content-addressed image files are retained (they may be shared); removed media URLs
no longer resolve. This is permanent catalog removal, not erasure of historical evidence
or backups, and does not provide an undo button.

**Deployment:** the additive centralized migration
`apps/shared/migrations/20261210010000_product_deletion_history.sql` must run before
the API/web update. After the one-time migration-automation installer is installed,
the workflow backs up the database and applies it automatically if pending. Existing
ledger rows remain; nullable deletion snapshots and order-reference indexes are added.
No environment variables are added. Old app images remain runnable, but their stock
history view cannot display detached deleted-product movements; once deletion is used,
prefer a forward fix. See the migration review in `_policy.json`.

Automatic migration deployment now separates **infrastructure approval** from
**reviewed SQL migrations**. Checksums protect applied history; a database lock prevents
parallel runners; the exact candidate API image executes a transactional pending batch
after a validated, root-only local backup. Unreviewed migrations, altered history,
failed backups and infrastructure changes stop deployment. Database snapshots are
never auto-restored over newer orders. On-VPS backups do not protect against VPS loss;
off-server backup storage is still a separate operational requirement. The one-time
upgrade and exact VPS commands are documented in
[the deployment runbook](infrastructure/production/auto-deploy/README.md#upgrade-an-already-working-vps-one-time).
After setup, ordinary reviewed compatible migrations need only a push; destructive or
incompatible changes remain manual. No new GitHub secrets or production `.env` values
are needed. The existing dedicated SSH key and limited sudo rule remain unchanged.

All-products, category and promotion catalog pages now default to **Prix croissant**.
Explicit newest/descending choices and pagination are preserved. Prices are sorted
server-side before pagination, using effective selling prices and matching variants,
including promotion schedules. The API's default remains newest for homepage feeds.

Regression coverage: API authorization/dependency/audit tests, PostgreSQL deletion,
rollback, stock retention, concurrent-order and effective-price pagination tests
(`TEST_PERFORMANCE_DATABASE_URL`, disposable localhost database only), frontend typed
confirmation/error/retry tests, and the existing admin browser suite at 320/390/768/1440px
in light and dark themes. Tests use synthetic data, never production products.

#### Carrier cancellation and preparation

A parcel cancelled directly in Boxly can have `carrierStatus=annule` while the local
`cancellationState` remains unset. The order detail disables **En préparation** when either
the stored carrier status or tracking snapshot says `annule`, and explains the block. The API
enforces the same rule inside the order transaction, even when the Boxly integration is disabled
or its optional service is absent; stale browser state cannot bypass the stored cancellation.
Existing guards for requested/uncertain/confirmed local cancellation remain in place.
This does not auto-cancel the shop order, confirm physical possession, restore stock, issue a
refund, or authorize local cancellation from carrier status alone. Direct Boxly cancellations
still require reconciliation before local cancellation; physical-return handling is unchanged.
Changes at Boxly can only be recognized after a successful tracking sync. No migration or new
environment variable is required; deploy the API and frontend.

#### Compact order selection

The order-list selection column contains checkboxes only, not product thumbnails or empty image
placeholders. The page-selection control keeps its label inline with an 18px checkbox inside
a minimum 44px clickable label. Scoped selection styles take precedence over general admin
form input/label styles, including after navigation. The selection count wraps on narrow screens;
the page checkbox shows a mixed state when only some visible orders are selected. Keyboard
Space, label clicks, select-all/clear and the existing 50-order limit remain supported.
Browser regression checks cover 320/390/768/1440px in light and dark themes, sizing, alignment,
partial selection, image-free rows and batch delivery-note preparation. No migration or environment
change is needed; rebuild/deploy the frontend for this UI change.

#### Safe bordereau diagnostics

If Boxly returns JSON that fails bordereau validation, the authenticated endpoint still returns
HTTP 502, now with `code: BOXLY_BORDEREAU_INVALID`. Its `message` appears in the existing admin
error banner, and `diagnostic` contains only the endpoint name, a code-owned field name, the
expected rule and the received type (`string`, `number`, `object`, `array`, `null`, `missing`,
etc.). For example: `field: poids`, `expected: positive_number`, `received: string`.
Only the first rejected field is reported. A correctly typed value can also fail a rule;
reference/format mismatches are distinguished from missing or malformed fields.

No actual values, parcel/order references, customer details, API keys, unknown field names or
raw carrier responses are included or logged. Validation remains strict: this diagnostic does
not guess unknown mappings, recreate parcels or change shipment/payment/order state.
The confirmed bordereau weight representation is handled explicitly: `poids` may be a positive
number or a positive decimal string (for example `"1.200"`), normalized to a number for display.
String inputs must match the complete decimal syntax and be at most 64 characters; empty,
zero, negative, non-finite, whitespace-padded, scientific/hexadecimal and unit-suffixed values
remain rejected. No weight default is invented. Optional null/missing weight stays omitted.
This compatibility rule applies only to bordereau reads, not parcel creation or other fields;
the original carrier payload is not mutated. Regression tests cover accepted/rejected formats
and confirm that a successful read performs no shipment writes or parcel recreation.
Other carrier endpoints retain their generic validation errors. Network failures, non-2xx
carrier responses and non-JSON bodies still use the existing generic transport error.

Deploy/restart the updated **API only**, then click **Consulter les données du bordereau** again.
Share the new banner or the `diagnostic` object from the Network response to identify the exact
contract mismatch. No new environment variable, migration or frontend deployment is required.
Tests in `boxly.bordereau.test.ts` and `boxly.operations.test.ts` cover field/type/rule failures,
privacy, unchanged accepted responses and a read-only request without retry. No live Boxly
credentials or customer parcels are used by these tests.

`/auth`, `/key/generate`, `/key/revoke` are intentionally **not exposed in the order UI or run automatically**. The existing API key is already provisioned through the host's secret settings; generating/revoking a key invalidates it. Handle key lifecycle through Boxly and update/restart every API instance deliberately. No Boxly username/password is stored by this integration. No additional environment variables are required for the operational endpoints.

Shipment snapshots and parcel lookups contain delivery PII; restrict admin/database access and backups, and apply the store's retention policy. API keys, carrier response bodies and customer payloads are never logged. No customer-facing Boxly API calls occur, and no data is stored in browser local storage by these controls.

Tests: `pnpm --filter @electro/api test`, `pnpm --filter @electro/web exec vitest run src/components/admin-boxly.test.tsx`, and (after a web build) `pnpm --filter @electro/web exec playwright test e2e/admin-boxly.spec.ts`. Tests use mocked carrier responses and never touch production parcels or keys. They cover all creation fields, strict inputs, COD conversion/mismatches, batch partial failures and index mapping, private-field filtering, tracking/reference validation, cancellation claims/permissions/ambiguity, HTTP failures and response-size limits. Browser checks cover phone/desktop and light/dark themes. Tracking concurrency and migrations are also tested with disposable local PostgreSQL; production migration application and a controlled carrier contract check remain deployment checks.

After migrating and deploying, inspect a new designated order: fill the parcel details, compare all 14 preview fields, confirm **once**, refresh the submission, then synchronize tracking and inspect bordereau data. Compare the reference and values in the Boxly dashboard. Search older parcels without resending them. Only test real cancellation with an explicitly designated `en_attente` test parcel; verify it disappears from active deliveries before separately cancelling the local order. Never use a customer's live order for destructive tests.
