#!/data/data/com.termux/files/usr/bin/bash
# Cai web len dien thoai Android bang ung dung Termux (ban tai tu F-Droid). Lenh day du nam o trang quan tri: Cai dat -> May dang chay web.
#   curl -fsSL .../scripts/dien-thoai/cai-dat.sh | bash -s -- https://ten-mien MA-CHUYEN
# Chay lai nhieu lan van an toan: buoc nao hong thi web o may cu van chay.
main() {
  set -euo pipefail
  local WEB="${1:-}" CODE="${2:-}" REPO="${REPO:-https://github.com/hoanqt/taiwanwork-pro.git}" BRANCH="${BRANCH:-claude/he-thong-that}" APP="$HOME/taiwanwork" LOG="$HOME/taiwanwork-cai-dat.log"
  say() { echo; echo "[TaiwanWork] $*"; }
  if [ -z "${PREFIX:-}" ] || [ ! -d "$PREFIX/etc/apt" ] || [ "$(uname -o)" != Android ]; then echo "Lenh nay chi chay trong ung dung Termux tren dien thoai Android."; exit 1; fi
  if [ -z "$WEB" ] || [ -z "$CODE" ]; then echo "Thieu dia chi web hoac ma chuyen. Chep lai nguyen dong lenh trong trang Cai dat."; exit 1; fi
  export DEBIAN_FRONTEND=noninteractive
  # Giu dien thoai thuc khi tat man hinh.
  timeout 10 termux-wake-lock 2>/dev/null || true

  say "1/4 Cai cong cu, mat vai phut. Giu man hinh sang."
  local OPT=(-o Dpkg::Options::=--force-confdef -o Dpkg::Options::=--force-confold) i
  for i in 1 2 3 4; do
    if apt-get update -q >>"$LOG" 2>&1 && apt-get -yq "${OPT[@]}" full-upgrade >>"$LOG" 2>&1 && apt-get -yq "${OPT[@]}" install nodejs-lts git cloudflared curl ca-certificates >>"$LOG" 2>&1; then break; fi
    if [ "$i" = 4 ]; then tail -n 15 "$LOG"; echo "Khong cai duoc cong cu. Kiem tra Wi-Fi va bo nho trong roi chay lai."; exit 1; fi
    sleep 10
  done

  say "2/4 Tai ma nguon web"
  if [ -d "$APP/.git" ]; then git -C "$APP" fetch -q --depth 1 origin "$BRANCH"; git -C "$APP" reset -q --hard FETCH_HEAD; else git clone -q --depth 1 --branch "$BRANCH" "$REPO" "$APP"; fi
  cd "$APP"; npm ci --omit=dev --no-audit --no-fund --loglevel=error

  say "3/4 Chuyen web sang dien thoai nay"
  node --disable-warning=ExperimentalWarning scripts/nhan-chuyen.js "$WEB" "$CODE"

  say "4/4 Bat tu cap nhat va tu chay khi mo may"
  echo "$BRANCH" > data/tu-cap-nhat.txt
  mkdir -p "$HOME/.termux/boot"
  printf '#!%s/bin/sh\ntimeout 10 termux-wake-lock 2>/dev/null\ncd "%s" && exec "%s/bin/node" --disable-warning=ExperimentalWarning scripts/chay-ngam.js tu-dong\n' "$PREFIX" "$APP" "$PREFIX" > "$HOME/.termux/boot/taiwanwork"
  chmod 700 "$HOME/.termux/boot/taiwanwork"
  # Mo ung dung Termux len la web tu chay lai neu dang tat.
  touch "$HOME/.bashrc"; sed -i '/# taiwanwork$/d' "$HOME/.bashrc"
  echo "sh \"\$HOME/.termux/boot/taiwanwork\" # taiwanwork" >> "$HOME/.bashrc"
  say "XONG. Web dang chay tren dien thoai nay. Lam not cac buoc giu Termux khong bi tat trong huong dan, roi moi tat may tinh."
}
main "$@" </dev/null
