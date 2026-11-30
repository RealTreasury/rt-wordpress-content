#!/usr/bin/env bash
# Run scripts/rtg_book_a_call_apply.php on PRODUCTION over the same pinned-host
# SSH path scripts/wp_publish_post.py uses. Plan-only unless --apply.
#
#   scripts/rtg_book_a_call_apply.sh            # plan: prints what it would do
#   scripts/rtg_book_a_call_apply.sh --apply    # writes asset, mapping, draft page
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
env_file="${WPCOM_SSH_ENV:-/opt/rt-ai/secrets/wpcom-ssh.env}"
known_hosts="$here/wpcom_known_hosts"

set -a; . "$env_file"; set +a
: "${WPCOM_SSH_KEY_FILE:?}" "${WPCOM_SSH_USER:?}" "${WPCOM_SSH_HOST:?}"

header='<?php ?>'
if [ "${1:-}" = "--apply" ]; then header='<?php $GLOBALS["rtg_apply"] = true; ?>'; fi

{ printf '%s' "$header"; cat "$here/rtg_book_a_call_apply.php"; } | ssh -i "$WPCOM_SSH_KEY_FILE" \
  -o IdentitiesOnly=yes -o BatchMode=yes -o StrictHostKeyChecking=yes \
  -o "UserKnownHostsFile=$known_hosts" -o GlobalKnownHostsFile=/dev/null -o ConnectTimeout=30 \
  "$WPCOM_SSH_USER@$WPCOM_SSH_HOST" "wp --quiet eval-file -"
