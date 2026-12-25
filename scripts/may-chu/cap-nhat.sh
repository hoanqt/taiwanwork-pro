#!/bin/bash
# Lay ban moi tu GitHub neu da qua kiem thu. Ban moi khong chay duoc thi tu quay ve ban cu.
main() {
  set -uo pipefail
  local APP=/opt/taiwanwork DATA=/var/lib/taiwanwork BRANCH="${BRANCH:-claude/he-thong-that}" OLD NEW BAD=/var/lib/taiwanwork/ban-loi.txt
  as() { runuser -u taiwanwork -- env HOME="$DATA" DATA_DIR="$DATA" PATH="$PATH" "$@"; }
  note() { echo "$*"; echo "$(TZ=Asia/Ho_Chi_Minh date '+%d/%m/%Y %H:%M') $*" | as tee -a "$DATA/nhat-ky-cap-nhat.txt" >/dev/null; }
  healthy() { local i; for i in $(seq 1 45); do curl -fsS -m 3 http://127.0.0.1:3000/api/health >/dev/null 2>&1 && return 0; sleep 2; done; return 1; }
  deploy() { as git reset -q --hard "$1" && { as git diff --quiet "$2" "$1" -- package-lock.json || as npm ci --omit=dev --no-audit --no-fund --loglevel=error; } && systemctl restart taiwanwork.service && sleep 3 && healthy; }
  cd "$APP" || exit 1
  as git fetch -q origin "$BRANCH" || { echo "Chua lay duoc tu GitHub, lan sau thu lai"; exit 0; }
  OLD="$(as git rev-parse HEAD)"; NEW="$(as git rev-parse FETCH_HEAD)"
  [ "$OLD" = "$NEW" ] && exit 0
  [ "$(cat "$BAD" 2>/dev/null)" = "$NEW" ] && exit 0
  if [ -z "${BO_QUA_KIEM_THU:-}" ]; then
    # Chi nhan ban da dat kiem thu tren GitHub
    curl -fsS -m 20 "https://api.github.com/repos/hoanqt/taiwanwork-pro/commits/$NEW/check-runs" 2>/dev/null | node -e '
      let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{const r=JSON.parse(s).check_runs.filter(x=>/^test /.test(x.name));process.exit(r.length&&r.every(x=>x.status==="completed"&&x.conclusion==="success")?0:1)}catch{process.exit(1)}})' || { echo "Ban ${NEW:0:7} chua dat kiem thu, cho"; exit 0; }
  fi
  as node --disable-warning=ExperimentalWarning scripts/quan-tri.js sao-luu || true
  if deploy "$NEW" "$OLD"; then note "Da cap nhat ${OLD:0:7} -> ${NEW:0:7}"; exit 0; fi
  note "Ban ${NEW:0:7} khong chay duoc, quay ve ${OLD:0:7}"; echo "$NEW" > "$BAD"
  deploy "$OLD" "$NEW" && exit 0; note "Quay ve ban cu cung loi, can xem may chu"; exit 1
}
main "$@"; exit
