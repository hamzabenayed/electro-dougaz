#!/usr/bin/env bash
# One-time operator installation, NOT callable through the restricted SSH account.
# Disable AUTO_DEPLOY_ENABLED and let active Actions jobs finish before invoking.
set -Eeuo pipefail
export PATH=/usr/sbin:/usr/bin:/sbin:/bin
umask 077
APP_DIR=/home/ubuntu/electro-dougaz
STATE_DIR=/var/lib/electro-deploy
CONFIG_DIR=/etc/electro-deploy
REGISTRY=ghcr.io/hamzabenayed/electro-dougaz
[[ $EUID == 0 && $# == 0 ]] || { echo 'Run this installer as root, without arguments.' >&2; exit 64; }
cd "$APP_DIR"
install -d -o root -g root -m 700 "$STATE_DIR" "$CONFIG_DIR"
exec 9>"$STATE_DIR/lock"
flock -n 9 || { echo 'A deployment is running.' >&2; exit 1; }
[[ ! -e $STATE_DIR/FAILED && ! -e $STATE_DIR/IN_PROGRESS ]] || { echo 'Resolve the interrupted/failed release first.' >&2; exit 1; }
[[ -z $(sudo -u ubuntu git status --porcelain) ]] || { echo 'Review/commit local checkout changes first; environment files must remain ignored.' >&2; exit 1; }
revision=$(sudo -u ubuntu git rev-parse HEAD)
[[ $revision =~ ^[a-f0-9]{40}$ ]] || exit 1
compose=(docker compose --project-name electro-dougaz --project-directory "$APP_DIR"
  --env-file "$APP_DIR/.env.production" -f "$APP_DIR/docker-compose.production.yml")
"${compose[@]}" config --quiet
for service in postgres api web; do
  container=$("${compose[@]}" ps -q "$service")
  [[ -n $container && $(docker inspect --format '{{.State.Health.Status}}' "$container") == healthy ]] || { echo "Existing $service must be healthy." >&2; exit 1; }
done
# This tag must already have been published by a successful CI build.
docker pull "$REGISTRY/api:$revision"
image=$(docker image inspect "$REGISTRY/api:$revision" --format '{{index .RepoDigests 0}}')
[[ $image == "$REGISTRY/api@sha256:"* && ${image##*@} =~ ^sha256:[a-f0-9]{64}$ ]] || exit 1
[[ $(docker image inspect "$image" --format '{{index .Config.Labels "org.opencontainers.image.revision"}}') == "$revision" ]] || exit 1
attempt="bootstrap-$(date -u +%Y%m%dT%H%M%SZ | tr '[:upper:]' '[:lower:]')-$$"
override="$STATE_DIR/$attempt.json"
printf '{"services":{"migrate":{"image":"%s"}}}\n' "$image" > "$override"
bash infrastructure/production/auto-deploy/backup.sh "$attempt"
printf '%s\nbaseline-installation\n' "$revision" > "$STATE_DIR/IN_PROGRESS"
installation_failed() {
  local code=$1
  trap - ERR INT TERM HUP
  printf 'Installation interrupted. Review baseline and installed files before retrying.\n' > "$STATE_DIR/FAILED"
  exit "$code"
}
trap 'installation_failed $?' ERR
trap 'installation_failed 130' INT
trap 'installation_failed 143' TERM HUP
"${compose[@]}" -f "$override" run --rm --no-deps -T -e MIGRATION_MODE=baseline migrate
plan=$("${compose[@]}" -f "$override" run --rm --no-deps -T -e MIGRATION_MODE=plan migrate)
[[ $plan =~ ^plan\ ([0-9]+)\ ([a-f0-9]{64})$ ]] || installation_failed 1
install -d -o root -g root -m 755 /usr/local/libexec
install -o root -g root -m 755 infrastructure/production/auto-deploy/deploy.sh /usr/local/sbin/electro-deploy
install -o root -g root -m 755 infrastructure/production/auto-deploy/ssh-command.sh /usr/local/libexec/electro-deploy-ssh
install -o root -g root -m 755 infrastructure/production/auto-deploy/contract.sh /usr/local/libexec/electro-contract
install -o root -g root -m 755 infrastructure/production/auto-deploy/backup.sh /usr/local/libexec/electro-backup
contract=$(sudo -u ubuntu /bin/bash /usr/local/libexec/electro-contract)
[[ $contract =~ ^[a-f0-9]{64}$ ]] || installation_failed 1
printf '%s\n' "$contract" > "$CONFIG_DIR/contract.sha256.tmp"
chmod 600 "$CONFIG_DIR/contract.sha256.tmp"
mv "$CONFIG_DIR/contract.sha256.tmp" "$CONFIG_DIR/contract.sha256"
rm -f "$STATE_DIR/IN_PROGRESS"
trap - ERR INT TERM HUP
echo "Migration automation installed for $revision. $plan"
echo 'No pending application migrations applied, no containers switched. Re-enable Actions and run this exact main revision.'
