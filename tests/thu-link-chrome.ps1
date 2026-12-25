# Mở link công khai bằng Chrome thật trên máy thử Windows, chờ web chạy xong rồi kiểm tra nội dung người dùng nhìn thấy.
$link = ([regex]'https://[a-z0-9-]+\.trycloudflare\.com').Match((Get-Content LINK-NHAN-VIEN.txt -Raw)).Value
$chrome = "C:\Program Files\Google\Chrome\Application\chrome.exe"
function Open-Page($url, $file) {
  $p = Start-Process $chrome -ArgumentList '--headless=new','--disable-gpu','--window-size=390,844','--virtual-time-budget=15000',"--user-data-dir=$env:RUNNER_TEMP\chrome",'--dump-dom',$url -PassThru -Wait -RedirectStandardOutput $file -RedirectStandardError chrome-err.txt
  Get-Content $file -Raw -Encoding utf8
}
$home1 = Open-Page "$link/" home.html
$admin = Open-Page "$link/admin.html" admin.html.txt
$ok = $true
foreach ($t in @(@($home1, 'Đơn thử qua internet', 'Chrome: đơn hàng hiện trên trang công khai'), @($admin, 'Đăng nhập quản trị', 'Chrome: trang đăng nhập cán bộ hiện ra'), @($admin, 'Đăng ký làm cán bộ', 'Chrome: có nút đăng ký cán bộ'))) {
  if ($t[0] -and $t[0].Contains($t[1])) { "ĐẠT: $($t[2])" } else { "TRƯỢT: $($t[2])"; $ok = $false }
}
if (-not $ok) { "Trang công khai:"; if ($home1) { $home1.Substring(0, [Math]::Min(600, $home1.Length)) }; exit 1 }
