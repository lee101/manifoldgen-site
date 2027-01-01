#!/usr/bin/env bash
# Called under deploy.sh's lock for a tested binary-only change on the same host.
set -euo pipefail
[[ $# == 3 && $2 =~ ^[0-9a-f]{64}$ && $3 =~ ^[0-9a-f]{64}$ ]] || {
  echo "usage: ./deploy.sh --server-only CANDIDATE LIVE_SHA256 CANDIDATE_SHA256" >&2
  exit 2
}
candidate=$(realpath "$1")
live=/opt/manifoldgen-site/server/manifoldgen-server
previous="$live.before-$2"
next="$live.next.$$"
verify() { [[ $(sha256sum -- "$1" | cut -d' ' -f1) == "$2" ]]; }
healthy() {
  systemctl is-active --quiet manifoldgen.service &&
    curl --max-time 3 -fsS http://127.0.0.1:8116/api/health >/dev/null
}
ready() {
  for _ in {1..30}; do
    if healthy; then return 0; fi
    sleep 1
  done
  return 1
}
verify "$live" "$2"
verify "$candidate" "$3"
[[ -x "$candidate" && "$2" != "$3" ]]
systemctl is-active --quiet manifoldgen.socket
healthy
# Do not silently switch search from GPU to CPU (or change Go toolchain).
build_info() { go version -m "$1" | sed -n '1s/^.*: //p; /-tags=/p; /-trimpath=/p; /gobed/p'; }
[[ $(build_info "$live") == "$(build_info "$candidate")" ]]
sudo -n install -m 755 "$candidate" "$next"
verify "$next" "$3"
if ! test -e "$previous"; then sudo -n cp -p "$live" "$previous"; fi
verify "$previous" "$2"
verify "$live" "$2"
sudo -n mv -T "$next" "$live"
if sudo -n systemctl restart manifoldgen.service && ready; then
  echo "ManifoldGen API ready; retained $previous"
else
  echo "API startup failed; restoring previous binary" >&2
  sudo -n mv -T "$previous" "$live"
  sudo -n systemctl restart manifoldgen.service
  ready
  exit 1
fi
