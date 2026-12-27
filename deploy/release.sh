#!/usr/bin/env bash
# Run only from a reviewed release directory on the destination machine.
set -euo pipefail
umask 077
target=${1:?Specify demo or production}
export RELEASE_ID=${2:?Specify the checked commit SHA}
[[ "$target" == demo || "$target" == production ]]
[[ "$RELEASE_ID" =~ ^[0-9a-f]{40}$ ]]
settings="/etc/relayops/$target.env"
[[ -r "$settings" ]]
unset COMPOSE_PROFILES DELIVERY_ENABLED ALLOW_REGISTRATION
args=(-p "relayops-$target" --env-file "$settings" -f compose.release.yml)
if [[ "$target" == demo ]]; then
  args+=(-f compose.demo.yml)
fi
compose() { docker compose "${args[@]}" "$@"; }
compose config --quiet
delivery=$(compose config --format json | python3 -c '
import json,sys
enabled = json.load(sys.stdin)["services"]["api"]["environment"]["DELIVERY_ENABLED"]
if enabled not in ("true", "false"):
    sys.exit("Invalid DELIVERY_ENABLED")
print(enabled)
')
if [[ "$target" == production && "$delivery" == true ]]; then
  args+=(--profile delivery)
fi
compose build migrate web
compose up -d --wait postgres redis
# Quiesce writers before taking the pre-migration snapshot, including a previously enabled worker.
docker compose -p "relayops-$target" --env-file "$settings" -f compose.release.yml --profile delivery stop web api worker
backup_dir="/srv/relayops/backups/$target"
mkdir -p "$backup_dir"
backup=$(mktemp "$backup_dir/$(date -u +%Y%m%dT%H%M%SZ)-$RELEASE_ID.XXXXXXXX")
compose exec -T postgres pg_dump -U relayops -Fc relayops > "$backup"
compose exec -T postgres pg_restore --list < "$backup" > /dev/null
printf 'Pre-migration backup saved to %s\n' "$backup"
compose up -d --no-build --wait --wait-timeout 180
printf '%s\n' "$PWD" > "/srv/relayops/$target.current"
printf 'Release %s is healthy in %s\n' "$RELEASE_ID" "$target"
