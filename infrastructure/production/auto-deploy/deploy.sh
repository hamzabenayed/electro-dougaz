#!/usr/bin/env bash
# Root-owned fixed entrypoint; never accept paths, shell code or registry names from SSH.
set -Eeuo pipefail
export PATH=/usr/sbin:/usr/bin:/sbin:/bin
umask 077
APP_DIR=/home/ubuntu/electro-dougaz
STATE_DIR=/var/lib/electro-deploy
CONFIG_DIR=/etc/electro-deploy
REGISTRY=ghcr.io/hamzabenayed/electro-dougaz
PUBLIC_URL=https://electro-dougaz.tn

die() { echo "$*" >&2; exit 1; }
[[ $# == 4 ]] || die 'Expected revision, API digest, web digest and compatibility hash.'
revision=$1 api_digest=$2 web_digest=$3 contract=$4
[[ $revision =~ ^[a-f0-9]{40}$ ]] || die 'Invalid revision.'
[[ $api_digest =~ ^sha256:[a-f0-9]{64}$ && $web_digest =~ ^sha256:[a-f0-9]{64}$ ]] || die 'Invalid image digest.'
[[ $contract =~ ^[a-f0-9]{64}$ ]] || die 'Invalid compatibility hash.'
[[ $EUID == 0 ]] || die 'Use the installed privileged deployment entrypoint.'
cd "$APP_DIR"
install -d -m 700 "$STATE_DIR"
exec 9>"$STATE_DIR/lock"
flock -n 9 || die 'Another deployment is running. Retry after it finishes.'
[[ ! -e $STATE_DIR/FAILED ]] || die 'Previous deployment needs operator review; see FAILED in the state directory.'
[[ ! -e $STATE_DIR/IN_PROGRESS ]] || die 'An interrupted deployment needs operator review before retrying.'
[[ -f $CONFIG_DIR/contract.sha256 ]] || die 'Initial compatibility approval is missing.'
[[ $(<"$CONFIG_DIR/contract.sha256") == "$contract" ]] || die 'Infrastructure or migration engine changed: manual review required before deployment.'
actual_contract=$(sudo -u ubuntu /bin/bash /usr/local/libexec/electro-contract)
[[ $actual_contract == "$contract" ]] || die 'Local deployment files differ from the approved version.'
[[ -f .env.production ]] || die 'Production environment file is missing.'

compose=(docker compose --project-name electro-dougaz --project-directory "$APP_DIR"
  --env-file "$APP_DIR/.env.production" -f "$APP_DIR/docker-compose.production.yml")
"${compose[@]}" config --quiet

# Refuse a blind upgrade if the existing application is not healthy.
declare -A old_images
for service in api web; do
  container=$("${compose[@]}" ps -q "$service")
  [[ -n $container ]] || die "Existing $service container is missing. Complete initial deployment first."
  [[ $(docker inspect --format '{{.State.Health.Status}}' "$container") == healthy ]] || die "Existing $service is unhealthy. Investigate first."
  old_images[$service]=$(docker inspect --format '{{.Image}}' "$container")
done

# Download both images before any interruption. Keep registry credentials on the VPS.
for service in api web; do
  if [[ $service == api ]]; then digest=$api_digest; else digest=$web_digest; fi
  image="$REGISTRY/$service@$digest"
  docker pull "$image"
  [[ $(docker image inspect --format '{{index .Config.Labels "org.opencontainers.image.revision"}}' "$image") == "$revision" ]] || die 'Image revision does not match the requested release.'
done

write_override() {
  printf '{"services":{"api":{"image":"%s"},"web":{"image":"%s"}}}\n' "$2" "$3" > "$1"
}
attempt=$(date -u +%Y%m%dT%H%M%SZ | tr '[:upper:]' '[:lower:]')-$$
backup="$STATE_DIR/rollback-$attempt.json"
candidate="$STATE_DIR/candidate-$attempt.json"
for service in api web; do
  docker tag "${old_images[$service]}" "electro-dougaz-$service:rollback-$attempt"
done
write_override "$backup" "electro-dougaz-api:rollback-$attempt" "electro-dougaz-web:rollback-$attempt"
write_override "$candidate" "$REGISTRY/api@$api_digest" "$REGISTRY/web@$web_digest"
# The migration service MUST use the candidate digest, never the stale :local image.
migration_override="$STATE_DIR/migrate-$attempt.json"
printf '{"services":{"migrate":{"image":"%s"}}}\n' "$REGISTRY/api@$api_digest" > "$migration_override"
migrate=("${compose[@]}" -f "$migration_override" run --rm --no-deps -T)
migration_plan=$("${migrate[@]}" -e MIGRATION_MODE=plan migrate)
[[ $migration_plan =~ ^plan\ ([0-9]+)\ ([a-f0-9]{64})$ ]] || die 'Invalid migration plan output.'
pending=${BASH_REMATCH[1]} plan_hash=${BASH_REMATCH[2]}

check_public() {
  local path status try
  for path in / /api/v1/health/ready; do
    status=''
    for ((try=0; try<6; try++)); do
      status=$(curl --silent --output /dev/null --write-out '%{http_code}' \
        --connect-timeout 5 --max-time 20 "$PUBLIC_URL$path") || status=''
      [[ $status == 200 ]] && break
      sleep 5
    done
    [[ $status == 200 ]] || return 1
  done
}
check_public || die 'Public website or API is unhealthy before deployment.'

switching=0
publishing=0
migration_started=0
recover() {
  local code=$1
  trap - ERR INT TERM HUP
  set +e
  if [[ $switching == 1 ]]; then
    echo 'Deployment failed. Restoring previous application images.' >&2
    "${compose[@]}" -f "$backup" up -d --no-deps --no-build --pull never --wait --wait-timeout 180 api web
    restored=$?
    if [[ $restored == 0 ]] && check_public; then
      if [[ $publishing == 1 || $migration_started == 1 ]]; then
        printf 'Images restored for %s, but release metadata needs reconciliation. Backup: %s\n' "$revision" "$backup" > "$STATE_DIR/FAILED"
      else
        rm -f "$STATE_DIR/IN_PROGRESS"
      fi
      echo 'Previous application images restored; deployment remains failed.' >&2
    else
      printf 'Recovery failed for %s. Backup override: %s\n' "$revision" "$backup" > "$STATE_DIR/FAILED"
      echo 'URGENT: automatic recovery failed. Inspect the VPS; further deployments are blocked.' >&2
    fi
  fi
  if [[ $migration_started == 1 ]]; then
    printf 'Migration release %s needs review. Database was NOT restored. Inspect backups/%s.dump and container/ledger state before retrying.\n' "$revision" "$attempt" > "$STATE_DIR/FAILED"
  fi
  exit "$code"
}
trap 'recover $?' ERR
trap 'recover 130' INT
trap 'recover 143' TERM HUP
if [[ $pending != 0 ]]; then
  /usr/local/libexec/electro-backup "$attempt"
  printf '%s\nmigration\n%s\n' "$revision" "$backup" > "$STATE_DIR/IN_PROGRESS"
  migration_started=1
  "${migrate[@]}" -e MIGRATION_MODE=auto -e "MIGRATION_PLAN_SHA256=$plan_hash" migrate
fi
switching=1
printf '%s\n%s\n' "$revision" "$backup" > "$STATE_DIR/IN_PROGRESS"
"${compose[@]}" -f "$candidate" up -d --no-deps --no-build --pull never --wait --wait-timeout 180 api web
check_public
# Promote state only after migrations, container and external checks pass.
publishing=1
cp "$backup" "$STATE_DIR/previous.json"
cp "$candidate" "$STATE_DIR/current.json.tmp"
mv "$STATE_DIR/current.json.tmp" "$STATE_DIR/current.json"
printf '%s\n' "$revision" > "$STATE_DIR/current-revision"
rm -f "$STATE_DIR/IN_PROGRESS"
switching=0
publishing=0
echo "Deployment healthy: $revision"
