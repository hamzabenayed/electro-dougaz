#!/usr/bin/env bash
# Install root-owned; referenced by the restricted account's authorized_keys.
set -euo pipefail
export PATH=/usr/sbin:/usr/bin:/sbin:/bin
pattern='^deploy ([a-f0-9]{40}) (sha256:[a-f0-9]{64}) (sha256:[a-f0-9]{64}) ([a-f0-9]{64})$'
if [[ ! ${SSH_ORIGINAL_COMMAND:-} =~ $pattern ]]; then
  echo 'Only a validated deployment request is permitted.' >&2
  exit 64
fi
exec sudo -n /usr/local/sbin/electro-deploy \
  "${BASH_REMATCH[1]}" "${BASH_REMATCH[2]}" "${BASH_REMATCH[3]}" "${BASH_REMATCH[4]}"
