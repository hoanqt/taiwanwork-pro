#!/bin/bash
# Chạy trên máy thử của GitHub: dựng "máy cũ", cài web vào Android (Termux) bằng đúng lệnh người dùng dán, rồi thử tự cập nhật, tự quay về, chết thì tự bật, khởi động lại máy.
# Android ở đây là hệ Termux chạy trong Docker, KHÔNG phải điện thoại thật: chưa thử được việc hãng máy tự tắt ứng dụng nền.
set -uo pipefail
T=dien-thoai-thu; P=/data/data/com.termux/files; APP=$P/home/taiwanwork
xem() { docker exec -u system $T bash -c "cloudflared --version; SSL_CERT_FILE=$P/usr/etc/tls/cert.pem timeout 25 cloudflared tunnel --no-autoupdate --url http://127.0.0.1:3000; echo ma \$?" 2>&1 | tail -n 40; docker exec -u system $T bash -c "tail -n 40 $APP/data/nhat-ky-chay-ngam.txt; cat $APP/data/nhat-ky-cap-nhat.txt; tail -n 20 $P/home/taiwanwork-cai-dat.log" 2>/dev/null; cat may-cu.log; }
bao() { if [ "$1" = 0 ]; then echo "ĐẠT: $2"; else echo "TRƯỢT: $2"; xem; exit 1; fi; }
dt() { docker exec -u system -e CAP_NHAT_MOI_GIAY=15 -e BO_QUA_KIEM_THU=1 $T bash -c "$1"; }
song() { for i in $(seq 1 60); do curl -fsS -m 3 http://127.0.0.1:3000/api/health >/dev/null 2>&1 && return 0; sleep 2; done; return 1; }
ban() { curl -fsS -m 3 http://127.0.0.1:3000/api/health | sed -E 's/.*"version":"([^"]*)".*/\1/'; }
cho_ban() { for i in $(seq 1 90); do [ "$(ban 2>/dev/null)" = "$1" ] && return 0; sleep 2; done; return 1; }
dangnhap() { curl -fsS -m 5 -H 'content-type: application/json' -d '{"phone":"0900000001","password":"mat-ma-thu-8642"}' http://127.0.0.1:3000/api/auth/login | grep -q '"token"'; }

# Web hai tab chạy riêng cạnh web chính, xem server/webs.js.
hai() { for i in $(seq 1 60); do curl -fsS -m 5 http://127.0.0.1:3000/hai-ben/api/health 2>/dev/null | grep -q '"ok":true' && return 0; sleep 2; done; return 1; }
don() { curl -fsS -m 5 "http://127.0.0.1:3000$1/api/public/orders" | grep -q "$2"; }

cat > may-cu.js <<'JS'
const { createSystem } = require("./server/system"), { createApp } = require("./server/app"), { loadConfig } = require("./server/config"), fs = require("fs");
(async () => {
  const s = createSystem({ ...loadConfig({}), dataDir: fs.mkdtempSync("/tmp/may-cu-") }, { adapter: {}, model: null, env: {} }); s.move.requireDomain = false;
  const a = await s.users.create(null, { name: "Admin Thử", phone: "0900000001", role: "super_admin", password: "mat-ma-thu-8642" }, { firstAdmin: true });
  s.orders.createManual(s.users.byId(a.id), { title: "Đơn mang từ máy tính sang", region: "Đài Trung", industry: "CNC", total_slots: 3, base_salary_ntd: 31000, publish: true });
  s.move.onMoved = async () => { await s.stop(); process.exit(0); };
  createApp(s).listen(4000, "127.0.0.1", () => fs.writeFileSync("ma.txt", s.move.create({ id: a.id, name: "Admin Thử" }).code));
})();
JS
node --disable-warning=ExperimentalWarning may-cu.js > may-cu.log 2>&1 & CU=$!
for i in $(seq 1 20); do [ -s ma.txt ] && break; sleep 1; done; [ -s ma.txt ]; bao $? "máy cũ chạy, tạo được mã chuyển"

docker run -d --name $T --privileged --network host "$ANH" sleep 7200 >/dev/null; sleep 3
docker cp scripts/dien-thoai/cai-dat.sh $T:/tmp-cai-dat.sh 2>/dev/null; docker exec $T /system/bin/chmod 644 /tmp-cai-dat.sh
# Mã sai: phải dừng, máy cũ vẫn chạy
docker exec -u system -e BRANCH="$NHANH" -e CAP_NHAT_MOI_GIAY=15 -e BO_QUA_KIEM_THU=1 $T bash -c "cat /tmp-cai-dat.sh | bash -s -- http://127.0.0.1:4000 SAI-MA"; [ $? != 0 ] && kill -0 $CU; bao $? "mã sai thì không chuyển, máy cũ vẫn chạy"
docker exec -u system -e BRANCH="$NHANH" -e CAP_NHAT_MOI_GIAY=15 -e BO_QUA_KIEM_THU=1 $T bash -c "cat /tmp-cai-dat.sh | bash -s -- http://127.0.0.1:4000 $(cat ma.txt)"; bao $? "cài và chuyển bằng một dòng lệnh"
! kill -0 $CU 2>/dev/null; bao $? "máy cũ đã dừng"
song; bao $? "web chạy trên Android"; dangnhap; bao $? "tài khoản cũ đăng nhập được"
curl -fsS http://127.0.0.1:3000/api/public/orders | grep -q "Đơn mang từ máy tính sang"; bao $? "đơn cũ còn nguyên"
curl -fsS http://127.0.0.1:3000/hai-ben | grep -q 'class="hai-ben"' && curl -fsS http://127.0.0.1:3000/hai-ben/chau-au | grep -q 'data-ben="chau_au"'; bao $? "bản web hai tab mở được"
hai; bao $? "web hai tab chạy riêng"; don /hai-ben "Đơn mang từ máy tính sang"; bao $? "đơn có sẵn được chép sang web hai tab"
K=$(curl -fsS -m 5 -H 'content-type: application/json' -d '{"phone":"0900000001","password":"mat-ma-thu-8642"}' http://127.0.0.1:3000/hai-ben/api/auth/login | sed -E 's/.*"token":"([^"]+)".*/\1/')
curl -fsS -m 5 -H 'content-type: application/json' -H "authorization: Bearer $K" -d '{"title":"Đơn chỉ ở web hai tab","region":"Đài Nam","industry":"CNC","total_slots":2,"base_salary_ntd":31000,"publish":true}' http://127.0.0.1:3000/hai-ben/api/admin/orders >/dev/null; bao $? "đăng nhập và đăng đơn ở web hai tab"
don /hai-ben "Đơn chỉ ở web hai tab" && ! don "" "Đơn chỉ ở web hai tab"; bao $? "đơn của hai web tách riêng"
dt "pkill -9 -f 'server/index.js hai-ben'"; for i in 1 2 3 4 5; do curl -fsS -m 3 http://127.0.0.1:3000/ >/dev/null || bao 1 "web chính vẫn chạy khi web hai tab chết"; sleep 0.3; done; bao 0 "web chính vẫn chạy khi web hai tab chết"
hai && don /hai-ben "Đơn chỉ ở web hai tab"; bao $? "web hai tab tự mở lại, dữ liệu còn nguyên"
dt "cd $APP && node --disable-warning=ExperimentalWarning tests/thu-doc-tep.js"; bao $? "đọc được chữ trong PDF và trong ảnh, làm được bản ảnh cho khách xem trên Android"
L=$(dt "cat $APP/LINK-NHAN-VIEN.txt" | grep -oE 'https://[a-z0-9-]+\.trycloudflare\.com' | head -1); V=1; for i in $(seq 1 20); do curl -fsS -m 10 "$L/api/health" 2>/dev/null | grep -q true && V=0 && break; sleep 5; done; bao $V "vào được từ internet"

dt "cp -r $APP/.git $P/home/xa.git && git -C $P/home/xa.git config core.bare true && git -C $P/home/xa.git checkout -q $NHANH 2>/dev/null; cd $APP && git remote set-url origin $P/home/xa.git"; bao $? "dựng kho thử"
moi() { dt "rm -rf $P/home/lam && git clone -q -b '$NHANH' $P/home/xa.git $P/home/lam && cd $P/home/lam && $1 && git -c user.name=t -c user.email=t@t commit -qam '$2' && git push -q origin HEAD:'$NHANH' && git rev-parse --short=7 HEAD" | tail -1; }
A=$(moi "echo '<!-- ban moi -->' >> public/index.html" "ban tot"); cho_ban "$A"; bao $? "bản mới $A tự lên web"
curl -fsS http://127.0.0.1:3000/ | grep -q "ban moi"; bao $? "trang web hiện nội dung mới"; dangnhap; bao $? "dữ liệu còn nguyên"; hai && don /hai-ben "Đơn chỉ ở web hai tab"; bao $? "web hai tab lên theo, dữ liệu còn nguyên"
B=$(moi "echo 'throw new Error(1)' > server/index.js" "ban hong"); V=1; for i in $(seq 1 150); do dt "grep -q $B $APP/data/ban-loi.txt" 2>/dev/null && V=0 && break; sleep 2; done; bao $V "nhận ra bản hỏng $B"
cho_ban "$A"; bao $? "tự quay về bản tốt"; dt "ls $APP/data/sao-luu" | grep -q sqlite && dt "ls $APP/data/hai-ben/sao-luu" | grep -q sqlite; bao $? "có sao lưu của cả hai web trước khi cập nhật"
C=$(moi "git revert --no-commit HEAD && echo '// doi giam sat' >> scripts/chay-ngam.js" "doi tep giam sat"); G=$(dt "cat $APP/data/chay-ngam.pid"); cho_ban "$C"; bao $? "bản sửa tiếp theo $C lên web"
V=1; for i in $(seq 1 40); do N=$(dt "cat $APP/data/chay-ngam.pid" 2>/dev/null); [ -n "$N" ] && [ "$N" != "$G" ] && V=0 && break; sleep 2; done; bao $V "tiến trình giám sát tự thay bằng bản mới"; sleep 5; song; bao $? "web vẫn sống sau khi thay"

dt "pkill -9 -f server/index.js"; sleep 3; song; bao $? "web chết đột ngột thì tự bật lại"
docker restart -t 2 $T >/dev/null; sleep 3; ! curl -fsS -m 3 http://127.0.0.1:3000/api/health >/dev/null 2>&1; bao $? "tắt nguồn thì web tắt"
dt "sh \$HOME/.termux/boot/taiwanwork"; song && hai; bao $? "mở máy lại thì cả hai web tự chạy"
[ "$(dt "grep -c '# taiwanwork' \$HOME/.bashrc")" = 1 ]; bao $? "mở Termux là web tự chạy nếu đang tắt"
