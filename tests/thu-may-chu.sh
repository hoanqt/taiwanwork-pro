#!/bin/bash
# Chạy trên máy Ubuntu thử của GitHub: gói dữ liệu, cài như máy chủ mới, thử tự cập nhật và tự quay về khi bản mới hỏng.
set -uo pipefail
bao() { if [ "$1" = 0 ]; then echo "ĐẠT: $2"; else echo "TRƯỢT: $2"; sudo journalctl -u taiwanwork -n 40 --no-pager; sudo cat /var/lib/taiwanwork/nhat-ky-cap-nhat.txt; exit 1; fi; }
song() { for i in $(seq 1 45); do curl -fsS -m 3 http://127.0.0.1:3000/api/health >/dev/null 2>&1 && return 0; sleep 2; done; return 1; }
dangnhap() { curl -fsS -m 5 -H 'content-type: application/json' -d '{"phone":"0900000001","password":"mat-ma-thu-8642"}' http://127.0.0.1:3000/api/auth/login | grep -q '"token"'; }
D=$(mktemp -d)
node --disable-warning=ExperimentalWarning -e '
const { createSystem } = require("./server/system"), { loadConfig } = require("./server/config"), fs = require("fs");
(async () => { const s = createSystem({ ...loadConfig({}), dataDir: process.argv[1] }, { adapter: {}, model: null, env: {} });
  const a = await s.users.create(null, { name: "Admin Thử", phone: "0900000001", role: "super_admin", password: "mat-ma-thu-8642" });
  s.orders.createManual(s.users.byId(a.id), { title: "Đơn mang từ máy cũ sang", region: "Đài Trung", industry: "CNC", total_slots: 3, base_salary_ntd: 31000, publish: true }); await s.stop();
  const { collect, buildScript } = require("./scripts/chuyen-may-chu"); fs.writeFileSync("KHOI-TAO.sh", buildScript(collect(process.argv[1], ""))); })()' "$D"
# Dùng đúng bản đang thử thay cho bản trên nhánh chính
sed -i "s#claude/he-thong-that/scripts#$MA/scripts#; s#^export RESTORE=.*#&\nexport BRANCH=$NHANH#" KHOI-TAO.sh
sudo bash KHOI-TAO.sh; song; bao $? "cài xong bằng một tệp duy nhất, web chạy"
dangnhap; bao $? "tài khoản cũ đăng nhập được trên máy chủ"
curl -fsS http://127.0.0.1:3000/api/public/orders | grep -q "Đơn mang từ máy cũ sang"; bao $? "đơn cũ còn nguyên"
for i in $(seq 1 60); do sudo test -f /opt/taiwanwork/LINK-NHAN-VIEN.txt && break; sleep 2; done
L=$(sudo grep -oE 'https://[a-z0-9-]+\.trycloudflare\.com' /opt/taiwanwork/LINK-NHAN-VIEN.txt | head -1); V=1; for i in $(seq 1 20); do curl -fsS -m 10 "$L/api/health" 2>/dev/null | grep -q true && V=0 && break; sleep 5; done; bao $V "vào được từ internet mà không mở cổng nào"
[ "$(sudo stat -c %a /var/lib/taiwanwork)" = 700 ] && ! sudo -u nobody cat /var/lib/taiwanwork/secret.key 2>/dev/null; bao $? "người dùng khác trên máy không đọc được khóa"
sudo systemctl stop taiwanwork-cap-nhat.timer
g() { sudo runuser -u taiwanwork -- git -C /opt/taiwanwork "$@"; }
HEAD=$(g rev-parse HEAD); G=/var/lib/taiwanwork/thu.git; sudo runuser -u taiwanwork -- git clone -q --bare /opt/taiwanwork $G; g remote set-url origin $G
moi() { sudo rm -rf /tmp/lam; sudo runuser -u taiwanwork -- git clone -q -b "$NHANH" $G /tmp/lam; sudo runuser -u taiwanwork -- bash -c "cd /tmp/lam && $1 && git -c user.name=t -c user.email=t@t commit -qam '$2' && git push -q origin HEAD:$NHANH"; }
cap() { sudo env BRANCH="$NHANH" BO_QUA_KIEM_THU=1 bash /opt/taiwanwork/scripts/may-chu/cap-nhat.sh; }
moi "echo '<!-- ban moi -->' >> public/index.html" "ban tot"; cap; bao $? "chạy cập nhật"
song && curl -fsS http://127.0.0.1:3000/ | grep -q "ban moi"; bao $? "bản mới trên GitHub tự lên web"
dangnhap; bao $? "dữ liệu còn nguyên sau cập nhật"
TOT=$(g rev-parse HEAD); moi "echo 'throw new Error(1)' > server/index.js" "ban hong"; cap; song; bao $? "bản hỏng thì web vẫn sống"
[ "$(g rev-parse HEAD)" = "$TOT" ]; bao $? "tự quay về bản tốt"
cap; [ "$(g rev-parse HEAD)" = "$TOT" ]; bao $? "không thử lại bản đã biết là hỏng"
sudo ls /var/lib/taiwanwork/sao-luu | grep -q sqlite; bao $? "có sao lưu trước khi cập nhật"
sudo systemctl kill -s KILL taiwanwork; sleep 8; song; bao $? "web chết đột ngột thì tự bật lại"
