# Automatic production deployment

The workflow builds and tests on GitHub, publishes private GHCR images, then asks
the existing VPS to deploy **immutable image digests**. It applies explicitly reviewed,
backward-compatible pending migrations from that exact API image after a local database
backup. It does not build on the VPS, replace `.env.production`, or restart PostgreSQL/Caddy/Nginx.
Both API and web are updated together. Brief application downtime is possible.

## What is automated

- Push to `main` (or manually run the workflow on `main`): lint, type checking,
  API/web unit tests, document browser/PDF tests, Docker builds, isolated container
  smoke tests with a disposable database, and publication of the tested images.
- Deployment only when repository variable `AUTO_DEPLOY_ENABLED` is `true`.
- Dedicated SSH key, pinned server host key, restricted command, fixed registry,
  revision-label checks, container health checks and public HTTPS/API checks.
- One deployment at a time, both in GitHub and with a VPS file lock.
- Failed activation/health checks attempt recovery to the previous image IDs.
  GitHub still reports failure even when recovery succeeds. Failed recovery or
  an interrupted switch blocks further automatic attempts for operator review.
- An infrastructure fingerprint blocks changes to deployment-sensitive files, the
  migration engine and `_ledger.sql`. Ordinary SQL migrations have a separate
  checksum ledger and explicit review policy; they no longer require updating the
  infrastructure fingerprint. Application-image rollback is **not database rollback** and cannot undo
  orders, payments, uploads, Boxly calls or other effects made while code ran.

No configuration is active until you complete the setup below. Do not put a
private key, registry token or production environment file into Git or chat.

## Upgrade an already-working VPS (one time)

1. In GitHub **Settings → Secrets and variables → Actions → Variables**, set
   `AUTO_DEPLOY_ENABLED=false`. Wait for any in-flight deployment to finish; changing
   the variable does not cancel running jobs. Do not run manual migrations concurrently.
2. Commit/push this upgrade and wait for the **build** job to pass and publish its
   images. The deploy job should be skipped. No new GitHub secrets or `.env.production`
   variables are needed.
3. SSH as `ubuntu` and run:

   ```bash
   cd /home/ubuntu/electro-dougaz
   git pull --ff-only origin main
   sudo bash infrastructure/production/auto-deploy/install.sh
   ```

   Use the exact reviewed, green-build revision. If `main` has advanced since that
   build, wait for its build or select the reviewed revision explicitly. The installer
   refuses a dirty checkout, overlapping deployment, existing failure markers, or an
   unhealthy stack. It pulls the API image for the checkout commit, verifies its
   revision label and pins its digest. Then it backs up the database, adds checksums
   to **already-applied** legacy ledger entries, checks the pending plan, installs the
   root-owned scripts and approves the infrastructure fingerprint. It does **not**
   apply pending application migrations or change running application containers.

   Baseline approval attests that the historical files match the SQL originally
   applied; filenames alone cannot prove that legacy history. Review before approving.
   The existing product-deletion migration is explicitly reviewed in `_policy.json`:
   if pending, it will run on the next deployment; if already applied, it is skipped.

4. Set `AUTO_DEPLOY_ENABLED=true`, then **Actions → Test, build and deploy → Run
   workflow → main** for that same revision. After it is green, verify:

   ```bash
   curl --fail --show-error https://electro-dougaz.tn/api/v1/health/ready
   sudo cat /var/lib/electro-deploy/current-revision
   sudo ls -lh /var/lib/electro-deploy/backups
   ```

Stop at any error. Do not delete failure markers or update hashes just to bypass a
failed install. Scripts stay root-owned and the existing restricted key/sudo rule
remain unchanged. Only the trusted operator can run installation/baseline approval.

## Automated migration safety and backups

- `MIGRATION_MODE=plan` is read-only and rejects legacy checksums, changed/removed
  history, out-of-order files, database downgrades and unreviewed pending migrations.
- Only reviewed entries in `apps/shared/migrations/_policy.json` can run automatically.
  Each binds the LF-normalized SQL SHA-256 to a backward-compatibility attestation.
  This is a **human code-review decision**, not an SQL safety classifier. Missing
  approval means manual handling. Protect pushes, reviews and workflow changes on `main`.
- Backups run only when migrations are pending (plus the one-time baseline install).
  Size/dump commands use `--interactive=false` with stdin disconnected; `-T` alone
  does not disable Compose input and can suspend a `timeout` process group when run
  from an SSH terminal. Validation keeps stdin enabled only for the archive file.
  Progress messages distinguish disk checks, dumping and validation. Size inspection
  has a 60-second timeout; dump/validation each have a 600-second timeout, with a
  further 10-second forced-termination grace period.
  `/var/lib/electro-deploy/backups` is root-only (0700); archives/checksums use 0600.
  A custom-format `pg_dump` is decoded fully with `pg_restore --file=/dev/null` before
  promotion from `.partial` to `.dump`. CI separately tests a full restore in an
  isolated database. A successful archive decode is not a complete disaster-recovery drill.
- The disk check requires twice the current database size **plus 2 GiB headroom**.
  Dump/validation failure, timeout, or inadequate space aborts before schema/application
  changes. Partial files and successful archives are retained for inspection; no
  automatic pruning. Monitor disk usage and move/archive reviewed old backups.
- These are **on-VPS database snapshots**, not off-server disaster-recovery backups.
  They do not include media files, server roles, `.env.production` or TLS volumes.
  VPS loss can lose both database and backups. Add off-server copies separately.
- The migration runner obtains a database advisory lock, compares the preflight plan
  again, and applies the complete pending batch plus ledger rows in one transaction.
  Lock waits are capped at 5 seconds and statements at 120 seconds. SQL must not contain
  its own transaction control or non-transactional operations such as concurrent index
  creation. Migrations that need longer locks or a maintenance window remain manual.
- The existing app stays running during compatible migrations; lock contention can
  still cause a brief delay or a safe deployment failure. No zero-downtime guarantee.
- An uncertain migration failure leaves `IN_PROGRESS` and `FAILED` for operator review.
  If migration succeeded but application activation fails, previous app images are
  attempted, the new schema is retained, and further deployments are blocked. The
  database is **never automatically restored**: that could erase orders created since
  the backup. Review ledger/checksums, release state and compatibility before recovery.

PostgreSQL documents [consistent database dumps](https://www.postgresql.org/docs/18/app-pgdump.html)
and [advisory locking](https://www.postgresql.org/docs/18/explicit-locking.html); neither
substitutes for migration review, off-server backups or a tested recovery procedure.

## One-time setup

### 1. Publish the workflow without enabling deployment

Commit and push these files to `main`. Leave `AUTO_DEPLOY_ENABLED` unset/false.
Check **GitHub → Actions → Test, build and deploy**. The build job must pass;
deployment should be skipped. GHCR packages are:

- `ghcr.io/hamzabenayed/electro-dougaz/api`
- `ghcr.io/hamzabenayed/electro-dougaz/web`

Keep packages private. Actions uses its short-lived `GITHUB_TOKEN` to publish;
no publishing PAT is required. If organization/package policies deny publication,
grant this repository Actions write access to its packages, not a broad user token.

### 2. Install the fixed deployment entrypoints on the VPS

SSH as your existing `ubuntu` administrator. Keep that session open. Verify that
the existing website/API are healthy and that tested off-server backups exist.
The initial application/database must be healthy. Use the installer above to baseline
applied history; pending migrations must be reviewed. Do not approve a hash manually
to bypass the migration plan.

```bash
cd /home/ubuntu/electro-dougaz
git pull --ff-only origin main
sudo docker compose --env-file .env.production -f docker-compose.production.yml ps
sudo bash infrastructure/production/auto-deploy/install.sh
```

The installer approves the exact infrastructure baseline only after backup, checksum
baseline and migration-plan validation. Complete registry login (step 3) first if this
is a new VPS without GHCR access.

The scripts deliberately use this shop's fixed directory, registry and domain.
For another deployment, review those constants; do not make them SSH arguments.
The trusted `ubuntu` account already administers this VPS. The automation account
must not own or be able to modify the project, installed scripts or state files.

### 3. Allow private image downloads on the VPS

Create a GitHub **classic PAT with `read:packages` only**, from an account permitted
to read the two packages. Set an expiry and a reminder to rotate it. Never use your
GitHub password. Authenticate Docker as root, because deployment runs Docker as root:

```bash
read -rsp 'GHCR read:packages token: ' GHCR_READ_TOKEN
printf '\n'
printf '%s' "$GHCR_READ_TOKEN" | sudo docker login ghcr.io --username hamzabenayed --password-stdin
unset GHCR_READ_TOKEN
sudo chmod 600 /root/.docker/config.json
```

The default Docker credential file stores recoverable credentials, not encrypted
secrets. Keep it root-only; use a credential helper if your operating environment
provides one. Token expiry causes a safe pre-deployment failure, not a shutdown.

### 4. Create a dedicated restricted SSH account and key

On your computer in **Git Bash**, generate a new key (do not overwrite an existing
key). Leave its passphrase empty for unattended Actions use. This is a separate,
restricted automation key, **not your personal administrator key**:

```bash
ssh-keygen -t ed25519 -f ~/.ssh/electro_deploy_actions -C github-actions-electro-deploy
```

On the VPS:

```bash
sudo adduser --disabled-password --gecos '' electro-deploy
sudo chown root:root /home/electro-deploy
sudo chmod 755 /home/electro-deploy
sudo install -d -o root -g root -m 755 /home/electro-deploy/.ssh
sudoedit /home/electro-deploy/.ssh/authorized_keys
```

Put this **single line** in `authorized_keys`, replacing the placeholder with the
contents of your local `.pub` file:

```text
restrict,command="/usr/local/libexec/electro-deploy-ssh" ssh-ed25519 YOUR_PUBLIC_KEY github-actions-electro-deploy
```

```bash
sudo chown root:root /home/electro-deploy/.ssh/authorized_keys
sudo chmod 644 /home/electro-deploy/.ssh/authorized_keys
sudo visudo -f /etc/sudoers.d/electro-deploy
```

Add only this sudo rule; the root-owned entrypoint validates every argument:

```text
electro-deploy ALL=(root) NOPASSWD: /usr/local/sbin/electro-deploy
```

```bash
sudo chmod 440 /etc/sudoers.d/electro-deploy
sudo visudo -c
```

Do **not** add this account to `sudo` or `docker`, or allow arbitrary shell/Docker
commands with sudo. If SSH has an `AllowUsers` restriction, explicitly add
`electro-deploy`, validate with `sudo sshd -t` and reload SSH while keeping your
existing administrator session open. SSH remains key-only.

Verify from your computer that a shell is denied (this error is expected):

```bash
ssh -i ~/.ssh/electro_deploy_actions -o IdentitiesOnly=yes electro-deploy@YOUR_VPS_IPV4
```

Expected message: `Only a validated deployment request is permitted.`

### 5. Add GitHub settings and enable deployment

Create **Settings → Environments → production** and restrict deployment branches
to `main` if supported by your GitHub plan. Restrict who can push/merge to `main`
and edit workflows: trusted code deployed to production can access application
secrets. An optional required reviewer pauses each deployment rather than making
it fully automatic.

Under **Settings → Secrets and variables → Actions → Secrets**, add:

| Secret            | Value                                                     |
| ----------------- | --------------------------------------------------------- |
| `VPS_HOST`        | Public IPv4 or DNS hostname, without `https://` or a port |
| `VPS_SSH_KEY`     | Entire new private key file, including BEGIN/END lines    |
| `VPS_KNOWN_HOSTS` | Verified server host key line, as described below         |

Obtain the public **server host key** through your existing trusted VPS session:

```bash
sudo cat /etc/ssh/ssh_host_ed25519_key.pub
```

Construct `VPS_KNOWN_HOSTS` as `YOUR_VPS_IPV4 ssh-ed25519 AAAA...` using that key.
The first field must exactly match `VPS_HOST`. This is the server identity, not
the new deployment user's public key. Never disable host verification or trust
an unverified network key scan. If your SSH port is not 22, review the workflow
and known-host entry before activation; this workflow intentionally uses port 22.

Under **Actions → Variables**, add repository variable:

```text
AUTO_DEPLOY_ENABLED=true
```

Run **Actions → Test, build and deploy → Run workflow → main** once and watch the
logs. Future pushes to `main` then deploy automatically. Verify the website,
admin login, a read-only order view and existing media. Do not create real Boxly
parcels just to test deployment.

## Daily operation and rollback

Normal changes need only commit/push. The VPS checkout intentionally stays at its
approved infrastructure baseline; the running application comes from GHCR images.
GitHub's green deploy job and `/var/lib/electro-deploy/current-revision` identify
the actual running release, **not `git log` in the VPS checkout**.

After adopting automation, do not run the old plain `compose up`/local build
instructions: those select old `:local` images. Use the recorded override for
manual recreation of the current version:

```bash
cd /home/ubuntu/electro-dougaz
sudo docker compose --env-file .env.production -f docker-compose.production.yml -f /var/lib/electro-deploy/current.json up -d --no-deps --no-build --pull never --wait api web
```

To stop future automatic deployments, set `AUTO_DEPLOY_ENABLED=false`. Let any
in-progress deployment finish; changing the variable is not a cancellation of
one already running. Never interrupt a release with database operations.

For a deliberate rollback **within the same approved schema/infrastructure**,
disable automatic deployment, wait for ongoing jobs to finish, then as an operator:

```bash
cd /home/ubuntu/electro-dougaz
sudo docker compose --env-file .env.production -f docker-compose.production.yml -f /var/lib/electro-deploy/previous.json up -d --no-deps --no-build --pull never --wait api web
curl --fail https://electro-dougaz.tn/api/v1/health/ready
curl --fail --output /dev/null https://electro-dougaz.tn/
```

Check the result before copying `previous.json` to `current.json` and recording
the rollback in your incident/release log. There is no `previous.json` before the
first successful automatic deployment. The initial local images are captured
on that first deployment. Do not prune images used by rollback files. Monitor
the VPS's 38 GB disk and periodically remove only old, reviewed unused release
images; this workflow intentionally never runs broad Docker prune commands.

If `FAILED` or `IN_PROGRESS` exists, inspect container state and the recorded
`rollback-*.json` path. Restore/verify a known version first. Only then remove
those specific marker files and reconcile `current.json` and `current-revision`.
Do not blindly rerun or clear a failed recovery flag.

## Changes that still require manual handling

Unreviewed/destructive SQL, edited history, incompatible migrations or changed
infrastructure/migration engine stop automatic deployment. Do not mark destructive
SQL backward-compatible merely to unblock a release. When review is required:

1. Disable automatic deployment and wait for any current job to finish.
2. Review the exact commit and backups/restore procedure. Plan a maintenance
   window if needed. Schema changes must remain in `apps/shared/migrations`.
3. Update the VPS checkout to the reviewed commit. Use the **tested candidate image
   digest** for the migration service and a verified backup, not an old `:local` image.
   `MIGRATION_MODE=manual` can apply pending SQL under operator supervision; it still
   validates stored history checksums. Use a maintenance window for incompatible SQL.
   Never reset data, remove applied ledger entries, or rerun legacy runners.
4. Verify container health, HTTPS, application behavior and migration completion.
   Reinstall root-owned scripts through the installer if infrastructure/engine changed.
5. Re-enable automation and run the workflow on that reviewed `main` revision.
   Do not reuse an old application rollback across incompatible schema changes.

Routine compatible migrations with reviewed checksums need no SSH commands after
setup. Infrastructure fingerprint approval remains an explicit operator operation.

## Validation and sources

`pnpm test:deployment` covers input rejection, compatibility/lock gates, image
revision checks, failed pulls, successful switching, health failures and rollback
failures with mocked Docker/SSH operations. CI additionally runs the actual Linux
container smoke test in a disposable environment. It never uses the live database.

- [GitHub: publishing Docker images](https://docs.github.com/en/actions/tutorials/publish-packages/publish-docker-images)
- [GitHub: package authentication and permissions](https://docs.github.com/en/packages/learn-github-packages/about-permissions-for-github-packages)
