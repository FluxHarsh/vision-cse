#!/usr/bin/env bash
# Sets up Judge0 CE on THIS Linux machine and checks that it works.
#
#   ./setup.sh --bind 127.0.0.1            # safest: reachable only from this VM (use an SSH tunnel)
#   ./setup.sh --bind 10.0.0.5             # reachable on a PRIVATE network address (production)
#   ./setup.sh --dry-run                   # only write the config files; do not start anything
#
# It is safe to run again: existing secrets are kept unless you pass --regenerate.
set -euo pipefail
cd "$(dirname "$0")"

BIND="127.0.0.1"
IMAGE="judge0/judge0:1.13.1"
WORKERS=""
DRY_RUN=0
REGENERATE=0
SKIP_CGROUP=0

usage() { sed -n '2,9p' "$0" | sed 's/^# \{0,1\}//'; echo; echo "Options: --bind ADDR  --image IMAGE  --workers N  --dry-run  --regenerate  --skip-cgroup-check"; }
die() { echo "ERROR: $*" >&2; exit 1; }
info() { echo "==> $*"; }

need_value() { [[ $# -ge 2 ]] || die "$1 needs a value"; }

while [[ $# -gt 0 ]]; do
  case "$1" in
    --bind) need_value "$@"; BIND="$2"; shift 2 ;;
    --image) need_value "$@"; IMAGE="$2"; shift 2 ;;
    --workers) need_value "$@"; WORKERS="$2"; shift 2 ;;
    --dry-run) DRY_RUN=1; shift ;;
    --regenerate) REGENERATE=1; shift ;;
    --skip-cgroup-check) SKIP_CGROUP=1; shift ;;
    -h|--help) usage; exit 0 ;;
    *) usage; die "unknown option: $1" ;;
  esac
done

valid_ipv4() {
  local ip="$1" octet
  [[ "$ip" =~ ^[0-9]{1,3}(\.[0-9]{1,3}){3}$ ]] || return 1
  for octet in ${ip//./ }; do (( 10#$octet <= 255 )) || return 1; done
}
valid_ipv4 "$BIND" || die "--bind must be an IPv4 address such as 127.0.0.1 or 10.0.0.5"
if [[ "$BIND" == "0.0.0.0" ]]; then
  echo "WARNING: 0.0.0.0 publishes the code-execution API on EVERY network interface (Docker bypasses ufw)." >&2
  echo "         Only do this if a cloud firewall allows nothing but your API server's address." >&2
fi
[[ -z "$WORKERS" || "$WORKERS" =~ ^[0-9]+$ ]] || die "--workers must be a number"

# ---- 1. Machine checks ----------------------------------------------------------------------------
CORES="$(nproc)"
MEM_MB="$(awk '/MemTotal/ {print int($2/1024)}' /proc/meminfo)"
[[ -n "$WORKERS" ]] || WORKERS=$(( CORES > 1 ? CORES - 1 : 1 ))
info "Machine: ${CORES} CPU core(s), ${MEM_MB} MB RAM. Workers: ${WORKERS}."
(( MEM_MB >= 3500 )) || echo "WARNING: less than 4 GB of RAM. Judge0 needs room for its database, Redis and every running program." >&2
(( WORKERS <= CORES )) || echo "WARNING: more workers than cores. Programs will compete for CPU and honest solutions may get false Time Limit Exceeded." >&2

# Judge0 1.13.1 needs cgroup v1. On cgroup v2 EVERY submission fails with "Internal Error".
FSTYPE="${JUDGE0_CGROUP_FSTYPE:-$(stat -fc %T /sys/fs/cgroup/ 2>/dev/null || echo unknown)}"
if [[ "$FSTYPE" == "cgroup2fs" && "$SKIP_CGROUP" -eq 0 ]]; then
  cat >&2 <<'MSG'
ERROR: this machine uses cgroup v2. Judge0 1.13.1 needs cgroup v1, otherwise every submission fails.
Fix (Ubuntu 22.04):
  1. sudo nano /etc/default/grub
     set:  GRUB_CMDLINE_LINUX="systemd.unified_cgroup_hierarchy=0"
     (also check /etc/default/grub.d/*.cfg, which can override it on cloud images)
  2. sudo update-grub && sudo reboot
  3. after the reboot:  stat -fc %T /sys/fs/cgroup/    # must print "tmpfs"
Then run this script again.
MSG
  exit 1
fi
info "cgroup filesystem: ${FSTYPE} (v1 is what Judge0 needs)"

if [[ "$DRY_RUN" -eq 0 ]]; then
  command -v docker >/dev/null || die "Docker is not installed. See README.md, step 4."
  docker info >/dev/null 2>&1 || die "Cannot talk to Docker. Is it running, and is your user in the 'docker' group?"
  if docker compose version >/dev/null 2>&1; then DC="docker compose"
  elif command -v docker-compose >/dev/null; then DC="docker-compose"
  else die "Docker Compose is not installed."; fi
  command -v curl >/dev/null || die "curl is required."
fi

# ---- 2. Configuration files -------------------------------------------------------------------------
rand() { openssl rand -hex "$1"; }
command -v openssl >/dev/null || die "openssl is required to generate secrets."

if [[ ! -f judge0.conf || "$REGENERATE" -eq 1 ]]; then
  info "Generating judge0.conf with fresh random secrets"
  umask 077
  sed \
    -e "s|@AUTHN_TOKEN@|$(rand 24)|" \
    -e "s|@REDIS_PASSWORD@|$(rand 24)|" \
    -e "s|@POSTGRES_PASSWORD@|$(rand 24)|" \
    -e "s|@SECRET_KEY_BASE@|$(rand 32)|" \
    -e "s|@COUNT@|${WORKERS}|" \
    judge0.conf.template > judge0.conf
  [[ "$REGENERATE" -eq 1 ]] && echo "NOTE: --regenerate changes the database password too. If the database volume already exists run '${DC:-docker compose} down -v' first (this DELETES stored submissions)."
else
  info "Keeping the existing judge0.conf (use --regenerate for new secrets). Its worker count is $(grep '^COUNT=' judge0.conf | cut -d= -f2-)."
fi
chmod 600 judge0.conf

printf 'JUDGE0_BIND=%s\nJUDGE0_IMAGE=%s\n' "$BIND" "$IMAGE" > .env
info "Wrote .env (JUDGE0_BIND=${BIND}, JUDGE0_IMAGE=${IMAGE})"

if [[ "$DRY_RUN" -eq 1 ]]; then
  info "Dry run: nothing started. Review judge0.conf and .env, then run ./setup.sh again without --dry-run."
  exit 0
fi

# ---- 3. Start ------------------------------------------------------------------------------------
info "Starting database and Redis"
$DC up -d db redis
sleep 10
info "Starting Judge0 (the first start downloads images, which can take a few minutes)"
$DC up -d

TOKEN="$(grep '^AUTHN_TOKEN=' judge0.conf | cut -d= -f2-)"
URL="http://${BIND/0.0.0.0/127.0.0.1}:2358"
AUTH=(-H "X-Auth-Token: ${TOKEN}")

info "Waiting for the API at ${URL}"
for _ in $(seq 1 60); do
  if curl -fsS "${AUTH[@]}" "${URL}/about" >/dev/null 2>&1; then break; fi
  sleep 3
done
curl -fsS "${AUTH[@]}" "${URL}/about" >/dev/null 2>&1 || { $DC logs --tail 40 server; die "the API did not come up"; }
echo "Judge0 version: $(curl -fsS "${AUTH[@]}" "${URL}/about")"

# ---- 4. Smoke test: run one real program ---------------------------------------------------------
LANG_ID="$(curl -fsS "${AUTH[@]}" "${URL}/languages" | tr '{' '\n' | grep -m1 '"name":"Python (3' | sed -E 's/.*"id":([0-9]+).*/\1/' || true)"
LANG_ID="${LANG_ID:-71}"
info "Smoke test: running print(6*7) as language ${LANG_ID}"
RESP="$(curl -fsS "${AUTH[@]}" -H 'Content-Type: application/json' -X POST "${URL}/submissions?base64_encoded=false&wait=false" -d "{\"source_code\":\"print(6*7)\",\"language_id\":${LANG_ID}}")"
SUB="$(echo "$RESP" | sed -E 's/.*"token":"([^"]+)".*/\1/')"
RESULT=""
for _ in $(seq 1 30); do
  RESULT="$(curl -fsS "${AUTH[@]}" "${URL}/submissions/${SUB}?base64_encoded=false&fields=status,stdout,stderr,message")"
  if ! echo "$RESULT" | grep -qE '"id":(1|2),'; then break; fi
  sleep 1
done
echo "$RESULT"
if echo "$RESULT" | grep -q '"stdout":"42'; then
  info "Smoke test PASSED: Judge0 ran a program and returned 42."
else
  die "Smoke test FAILED. The usual cause is cgroup v2 (status 'Internal Error'). Check: $DC logs workers"
fi

cat <<MSG

Judge0 is running, bound to ${BIND}:2358.

Next, on your LAPTOP (backend/.env):
  JUDGE0_URL=http://127.0.0.1:2358
  JUDGE0_AUTH_TOKEN=${TOKEN}
and open an SSH tunnel in another terminal (only needed if you used --bind 127.0.0.1):
  ssh -L 2358:127.0.0.1:2358 YOUR_USER@THIS_VM_ADDRESS
Then:  npm run judge0:poc -- --quick     (and later without --quick)
MSG
