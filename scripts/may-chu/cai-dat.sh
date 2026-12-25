#!/bin/bash
# Cai web len may chu Ubuntu/Debian moi. Chay bang quyen root (cloud-init hoac sudo bash). Chay lai nhieu lan van an toan.
# Khong mo cong nao ra ngoai: web di qua duong ham Cloudflare.
set -euo pipefail
cd /  # thu muc dang dung co the khong cho tai khoan dich vu vao
export DEBIAN_FRONTEND=noninteractive
REPO="${REPO:-https://github.com/hoanqt/taiwanwork-pro.git}"; BRANCH="${BRANCH:-claude/he-thong-that}"
APP=/opt/taiwanwork; DATA=/var/lib/taiwanwork; RESTORE="${RESTORE:-}"
say() { echo "[TaiwanWork] $*"; }

say "1/6 Chuan bi he thong"
if [ "$(awk '/MemTotal/{print $2}' /proc/meminfo)" -lt 1800000 ] && [ ! -e /swapfile ] && [ "$(swapon --noheadings | wc -l)" = 0 ]; then
  fallocate -l 1G /swapfile && chmod 600 /swapfile && mkswap /swapfile >/dev/null && swapon /swapfile && echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi
for i in 1 2 3 4 5; do apt-get update -q && apt-get install -yq curl git ca-certificates gnupg && break; [ "$i" = 5 ] && exit 1; sleep 20; done

say "2/6 Cai Node.js"
ok() { command -v node >/dev/null && node -e 'const [a,b]=process.versions.node.split(".").map(Number);process.exit(a>22||(a===22&&b>=13)?0:1)'; }
if ! ok; then
  install -d -m 755 /etc/apt/keyrings
  curl -fsSL https://deb.nodesource.com/gpgkey/nodesource.gpg.key | gpg --dearmor --yes -o /etc/apt/keyrings/nodesource.gpg
  echo "deb [signed-by=/etc/apt/keyrings/nodesource.gpg] https://deb.nodesource.com/node_22.x nodistro main" > /etc/apt/sources.list.d/nodesource.list
  apt-get update -q && apt-get install -yq nodejs
fi
ok || { say "Khong cai duoc Node.js 22"; exit 1; }
NODE="$(readlink -f "$(command -v node)")"

say "3/6 Tai ma nguon"
id taiwanwork >/dev/null 2>&1 || useradd --system --home-dir "$DATA" --shell /usr/sbin/nologin taiwanwork
install -d -o taiwanwork -g taiwanwork -m 750 "$DATA"; install -d -o taiwanwork -g taiwanwork -m 755 "$APP"
as() { runuser -u taiwanwork -- env HOME="$DATA" PATH="$PATH" "$@"; }
[ -d "$APP/.git" ] || as git clone -q --branch "$BRANCH" "$REPO" "$APP"
(cd "$APP" && as npm ci --omit=dev --no-audit --no-fund --loglevel=error)

say "4/6 Dua du lieu vao"
if [ -n "$RESTORE" ] && [ -d "$RESTORE" ] && [ ! -e "$DATA/taiwanwork.sqlite" ]; then
  cp -r "$RESTORE"/. "$DATA"/; chown -R taiwanwork:taiwanwork "$DATA"; chmod -R go-rwx "$DATA"
fi
TEN_MIEN="$(cat "$DATA/ten-mien.txt" 2>/dev/null || true)"; CRED="$DATA/cloudflare/duong-ham.json"
if [ -n "$TEN_MIEN" ] && [ -f "$CRED" ]; then
  ID="$(node -p 'JSON.parse(require("fs").readFileSync(process.argv[1])).TunnelID' "$CRED")"
  printf 'tunnel: %s\ncredentials-file: %s\nurl: http://127.0.0.1:3000\n' "$ID" "$CRED" > "$DATA/cloudflare/config.yml"; chown taiwanwork:taiwanwork "$DATA/cloudflare/config.yml"
else TEN_MIEN=""; fi

say "5/6 Tao dich vu tu chay"
cat > /etc/systemd/system/taiwanwork.service <<UNIT
[Unit]
Description=Web TaiwanWork
After=network-online.target
Wants=network-online.target
[Service]
User=taiwanwork
WorkingDirectory=$APP
Environment=DATA_DIR=$DATA TEN_MIEN=$TEN_MIEN
EnvironmentFile=-/etc/taiwanwork.env
ExecStart=$NODE --disable-warning=ExperimentalWarning scripts/mo-link.js khong-mo-trinh-duyet
Restart=always
RestartSec=5
TimeoutStopSec=30
NoNewPrivileges=true
ProtectSystem=full
PrivateTmp=true
[Install]
WantedBy=multi-user.target
UNIT
cat > /etc/systemd/system/taiwanwork-cap-nhat.service <<UNIT
[Unit]
Description=Lay ban moi cua TaiwanWork tu GitHub
[Service]
Type=oneshot
Environment=BRANCH=$BRANCH
ExecStart=/bin/bash $APP/scripts/may-chu/cap-nhat.sh
UNIT
cat > /etc/systemd/system/taiwanwork-cap-nhat.timer <<UNIT
[Unit]
Description=Kiem tra ban moi moi 2 phut
[Timer]
OnBootSec=3min
OnUnitInactiveSec=2min
[Install]
WantedBy=timers.target
UNIT
systemctl daemon-reload; systemctl enable -q taiwanwork.service taiwanwork-cap-nhat.timer; systemctl restart taiwanwork.service; systemctl start taiwanwork-cap-nhat.timer

say "6/6 Kiem tra"
for i in $(seq 1 60); do curl -fsS -m 3 http://127.0.0.1:3000/api/health >/dev/null 2>&1 && { say "XONG. Web dang chay${TEN_MIEN:+ tai https://$TEN_MIEN}"; exit 0; }; sleep 2; done
say "Web chua chay. Xem: journalctl -u taiwanwork -n 50"; exit 1
