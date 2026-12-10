#!/usr/bin/env bash
# Called under the deployment lock, as root. No credentials in argv or output.
set -Eeuo pipefail
export PATH=/usr/sbin:/usr/bin:/sbin:/bin
umask 077
APP_DIR=/home/ubuntu/electro-dougaz
BACKUP_DIR=/var/lib/electro-deploy/backups
[[ $EUID == 0 && $# == 1 && $1 =~ ^[a-z0-9-]{1,100}$ ]] || exit 64
cd "$APP_DIR"
install -d -o root -g root -m 700 "$BACKUP_DIR"
compose=(docker compose --project-name electro-dougaz --project-directory "$APP_DIR"
  --env-file "$APP_DIR/.env.production" -f "$APP_DIR/docker-compose.production.yml")
echo 'Checking database size and backup disk space...'
# -T only disables the TTY: Compose otherwise still reads the SSH terminal.
# timeout creates a separate process group; reading that terminal can stop the
# entire group with SIGTTIN, including its timeout monitor. Disconnect stdin.
size=$(timeout --kill-after=10s 60 "${compose[@]}" exec -T --interactive=false postgres psql -X -U postgres -d electro_dougaz -Atc "SELECT pg_database_size(current_database())" < /dev/null)
available=$(df -Pk "$BACKUP_DIR" | awk 'NR==2 {print $4}')
[[ $size =~ ^[0-9]{1,15}$ && $available =~ ^[0-9]{1,15}$ ]] || { echo 'Cannot verify backup disk space.' >&2; exit 1; }
# Keep at least 2 GiB free plus twice the database size. No automatic pruning.
(( available * 1024 > size * 2 + 2147483648 )) || { echo 'Insufficient space for a safe backup; deployment refused.' >&2; exit 1; }
archive="$BACKUP_DIR/$1.dump"
[[ ! -e $archive && ! -e $archive.partial ]] || { echo 'Backup name already exists.' >&2; exit 1; }
echo 'Creating database backup (up to 10 minutes)...'
timeout --kill-after=10s 600 "${compose[@]}" exec -T --interactive=false postgres pg_dump -U postgres -d electro_dougaz --format=custom --lock-wait-timeout=10s < /dev/null > "$archive.partial"
[[ -s $archive.partial ]] || { echo 'Empty database backup.' >&2; exit 1; }
# Decode every archive section without running restore SQL or touching live data.
echo 'Validating database backup (up to 10 minutes)...'
# Archive validation DOES need stdin, exclusively from the archive, not the TTY.
timeout --kill-after=10s 600 "${compose[@]}" exec -T --interactive=true postgres pg_restore --file=/dev/null < "$archive.partial"
mv "$archive.partial" "$archive"
sha256sum -- "$archive" > "$archive.sha256"
echo "Validated local database backup: $archive"
