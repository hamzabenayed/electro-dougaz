# Automatic production deployment

The workflow builds and tests on GitHub, publishes private GHCR images, then asks
the existing VPS to deploy **immutable image digests**. It does not build on the
VPS, run migrations, replace `.env.production`, or restart PostgreSQL/Caddy/Nginx.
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
- A compatibility fingerprint blocks changed migrations and deployment-sensitive
  files. Application-image rollback is **not database rollback** and cannot undo
  orders, payments, uploads, Boxly calls or other effects made while code ran.

No configuration is active until you complete the setup below. Do not put a
private key, registry token or production environment file into Git or chat.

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
The current database must already have **all migrations in this checkout applied**.
Do not approve the fingerprint merely to bypass a pending migration.

```bash
cd /home/ubuntu/electro-dougaz
git pull --ff-only origin main
sudo docker compose --env-file .env.production -f docker-compose.production.yml ps
sudo install -d -o root -g root -m 755 /usr/local/libexec
sudo install -d -o root -g root -m 700 /etc/electro-deploy /var/lib/electro-deploy
sudo install -o root -g root -m 755 infrastructure/production/auto-deploy/deploy.sh /usr/local/sbin/electro-deploy
sudo install -o root -g root -m 755 infrastructure/production/auto-deploy/ssh-command.sh /usr/local/libexec/electro-deploy-ssh
sudo install -o root -g root -m 755 infrastructure/production/auto-deploy/contract.sh /usr/local/libexec/electro-contract
```

Approve the exact migration/infrastructure baseline after review:

```bash
set -o pipefail
bash infrastructure/production/auto-deploy/contract.sh | sudo tee /etc/electro-deploy/contract.sha256 >/dev/null
sudo chmod 600 /etc/electro-deploy/contract.sha256
```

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

## Migration/infrastructure changes

When the compatibility gate stops a release:

1. Disable automatic deployment and wait for any current job to finish.
2. Review the exact commit and backups/restore procedure. Plan a maintenance
   window if needed. Schema changes must remain in `apps/shared/migrations`.
3. Manually update the VPS checkout to that reviewed commit. Build the images,
   run approved pending migrations **once**, and deploy the matching application
   and infrastructure using the existing production runbook. Never reset data.
4. Verify container health, HTTPS, application behavior and migration completion.
   Reinstall the root-owned scripts if they changed, then approve the new
   compatibility fingerprint using step 2 above.
5. Re-enable automation and run the workflow on that reviewed `main` revision.
   Do not reuse an old application rollback across incompatible schema changes.

Updating a fingerprint is an explicit operator approval, not a migration runner.
Neither migration execution nor backup storage is configured by this workflow.

## Validation and sources

`pnpm test:deployment` covers input rejection, compatibility/lock gates, image
revision checks, failed pulls, successful switching, health failures and rollback
failures with mocked Docker/SSH operations. CI additionally runs the actual Linux
container smoke test in a disposable environment. It never uses the live database.

- [GitHub: publishing Docker images](https://docs.github.com/en/actions/tutorials/publish-packages/publish-docker-images)
- [GitHub: package authentication and permissions](https://docs.github.com/en/packages/learn-github-packages/about-permissions-for-github-packages)
