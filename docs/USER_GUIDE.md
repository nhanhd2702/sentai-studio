# Hướng Dẫn Sử Dụng Sentai Studio Hằng Ngày

Tài liệu này hướng dẫn chi tiết cách vận hành **Sentai Studio** trên Windows từ lúc bật máy đến khi điều phối các Ranger, chuyển không gian 3D, kết nối điện thoại qua mạng LAN và xử lý sự cố.

---

## 1. Khởi Chạy 1-Click Hằng Ngày Trên Windows

### 1.1. Chuẩn bị lần đầu
Tại thư mục gốc của **Sentai Studio**, chạy một lần:

```powershell
npm install
npm run build
npm run shortcuts
```

Lệnh `npm run shortcuts` sẽ tạo biểu tượng **Sentai Studio** ngay trên **Desktop**.

### 1.2. Khởi chạy hằng ngày (Không cửa sổ CMD đen)
- Nhấp đúp biểu tượng **Sentai Studio** trên Desktop hoặc file **`Sentai Studio.vbs`** trong thư mục dự án (hoặc chạy `npm run tray`).
- Sentai Studio sẽ khởi động ngầm, hiển thị biểu tượng ở **Windows System Tray** (góc dưới bên phải thanh Taskbar) và tự mở trình duyệt tại `http://localhost:4320`.
- Nếu muốn mở kèm cờ không tự bật trình duyệt: `wscript "Sentai Studio.vbs" --no-open`.

### 1.3. Menu System Tray (Chuột phải vào biểu tượng khay hệ thống)
- **Mở Sentai Studio (localhost:4320)**: Mở nhanh tab trình duyệt (hoặc nhấp đúp icon khay).
- **Chế độ LAN / Điện thoại**: Chuyển đổi qua lại giữa chỉ nội bộ (`127.0.0.1`) và mở mạng LAN (`0.0.0.0`) để điện thoại cùng Wi-Fi truy cập.
- **Khởi động lại Server**: Khởi động lại tiến trình Node.js khi bạn vừa sửa `data/squads.json` hoặc thay đổi cấu hình.
- **Xem nhật ký (sentai.log)**: Mở nhanh file `data/sentai.log` bằng Notepad.
- **Tự khởi động cùng Windows**: Tạo hoặc gỡ shortcut trong thư mục `Startup` của Windows (tự chạy ngầm `--no-open` khi đăng nhập Windows).
- **Thoát Sentai Studio**: Tắt sạch server và gỡ biểu tượng khay hệ thống.

### 1.4. Các lệnh dòng lệnh hữu ích
- `npm run stop`: Dừng server đang chạy nền theo `data/sentai.pid`.
- `start-sentai.bat`: Chạy kèm cửa sổ console để xem log trực tiếp khi debug.
- Kiểm tra trạng thái chạy nền:
  ```powershell
  powershell -NoProfile -ExecutionPolicy Bypass -File scripts/sentai-tray.ps1 -Status
  ```

### 1.5. Phím tắt điều hướng trong giao diện 3D
- **Chế độ Hoá thân** (bấm nút **Hoá thân** trên thanh góc nhìn):
  - `W` `A` `S` `D`: Di chuyển trong văn phòng
  - Giữ `Shift`: Chạy nhanh
  - Kéo chuột: Xoay góc nhìn
  - `E`: Tương tác với đồ vật, mở phiên hoặc đánh thức nhân vật
  - `V`: Đổi góc nhìn
  - `Esc`: Thoát chế độ Hoá thân
- **Chế độ Chụp ảnh**: Nhấn `P` để mở chế độ chụp ảnh (xuất PNG tối đa 4K), nhấn `P` hoặc `Esc` để thoát.
- **Ô tìm kiếm (2D Lite / Danh sách)**: Nhấn `Esc` để xóa nhanh từ khóa đang lọc.

---

## 2. Làm Việc Với Alpha Thư Ký & Mini-Kanban

Mở bảng bên phải → chọn tab **Bảng việc Alpha** để quản lý công việc, hoặc nhắn trực tiếp trong khung chat nhóm.

### 2.1. Hai cách giao việc cho Alpha
1. **Từ Mini-Kanban Composer**:
   - Nhập mô tả công việc vào ô **Nhập việc cần giao**.
   - Chọn **Không gian làm việc** (hoặc để *Tự động / Chung* hoặc nhập đường dẫn thư mục dự án).
   - Chọn **Ranger** cụ thể (`Red`, `Blue`, `Yellow`, `Green`, `Pink`) hoặc để **Tự động (Alpha)** phân loại theo nội dung prompt.
   - Bấm **Giao việc**.
2. **Từ khung Chat bằng lệnh nhanh**:
   - Gõ `/task <nội dung công việc>`
   - Hoặc gõ `@alpha <nội dung công việc>`
   - Alpha sẽ tự tạo thẻ mới trên bảng Kanban và phản hồi lại mã thẻ, Ranger phụ trách và tầng điều phối.

### 2.2. Bốn cột Kanban
- **Chờ làm (`queued`)**: Việc mới tạo hoặc đang đợi bàn giao thủ công.
- **Đang chạy (`active`)**: Đã gửi sang Antigravity / đang có phiên thực thi.
- **Cần duyệt (`attention`)**: Phiên đang chờ bạn xác nhận, gặp lỗi cần can thiệp hoặc bị Loop Breaker giữ lại.
- **Hoàn thành (`done`)**: Công việc đã xong. Bạn có thể bấm mũi tên trái/phải trên thẻ để chuyển cột, bấm **Chạy lại** hoặc **Xoá việc**.

### 2.3. Ba tầng điều phối miễn phí
Khi giao một việc mới, Alpha Dispatcher lần lượt thử 3 tầng theo thứ tự ưu tiên:
1. **`API` (`local_api`)**: Gửi thẳng vào Antigravity Language Server cục bộ (khi đã cấu hình `bridge.json` hoặc biến môi trường `ANTIGRAVITY_LS_ADDRESS` + `ANTIGRAVITY_CSRF_TOKEN`).
2. **`CLI` (`cli`)**: Nếu chưa có kết nối Language Server, thử gọi lệnh CLI `antigravity` cục bộ.
3. **`Handoff` (`handoff`)**: Nếu cả 2 tầng trên không sẵn sàng, Sentai Studio đóng gói sẵn prompt chuẩn (`Workspace`, `Squad`, `Ranger`, nội dung yêu cầu) và hiện nút **Copy & Mở Antigravity** để sao chép prompt vào clipboard và gọi giao thức `antigravity://`.

### 2.4. Megazord Mode
- Khi có từ **3 Ranger trở lên** đang hoạt động đồng thời (`running` / `work`) trên **cùng một dự án**, huy hiệu **MEGAZORD** ở thanh Topbar sẽ tự động bật sáng kèm danh sách dự án đang tập trung quân số.

---

## 3. Chuyển Đổi 4 Không Gian 3D, Âm Thanh Nền & Chế Độ 2D Lite

### 3.1. Bộ chuyển chủ đề 1-click trên Topbar
Bấm vào nút cảnh nền cạnh tên **Sentai Studio** trên thanh Topbar để chọn nhanh 1 trong 4 thế giới 3D:
1. **Văn phòng Sentai HQ (`office`)**: Trụ sở hiện đại, phố thị nhộn nhịp.
2. **Khu vườn Zen (`garden`)**: Sân sỏi cào vân, tre trúc, hồ cá Koi, cầu gỗ, hoa anh đào rơi ban ngày và đom đóm phát sáng ban đêm.
3. **Đồi núi Cabin (`mountain`)**: Đỉnh núi tuyết phủ, rừng thông, hàng rào gỗ, đèn hiên ấm áp và sương mù trôi nhẹ.
4. **Thành phố Penthouse (`city`)**: Sân thượng tầng cao giữa mây, đường chân trời tòa nhà rực đèn ban đêm và hạt mưa rơi chéo.

Chủ đề được lưu ngay vào `data/prefs.json` thông qua `POST /api/prefs` và đồng bộ tức thời sang các tab khác qua SSE.

### 3.2. Âm thanh nền Web Audio API (Ambient Soundscapes)
- Ngay bên dưới bộ chọn chủ đề là công tắc **Âm thanh nền** và thanh trượt **Âm lượng nền** (`0–100%`).
- Mỗi không gian đi kèm một âm thanh tổng hợp thuần Web Audio API (không tải file âm thanh ngoài):
  - `office` → **Nhịp văn phòng**
  - `garden` → **Suối chảy & tre trúc**
  - `mountain` → **Gió ngàn rừng thông**
  - `city` → **Mưa đêm tầng cao**
- Trình duyệt chỉ phát âm thanh sau khi bạn có ít nhất một thao tác click/chạm vào trang.

### 3.3. Chế độ 2D Lite tiết kiệm RAM / Pin
- Ở giữa thanh Topbar có nút chuyển **`3D | 2D`** (hoặc nút **Danh sách** ở thanh công cụ dưới cùng).
- Khi chọn **2D**, toàn bộ cảnh 3D được tắt để giảm tối đa tải GPU/RAM, hiển thị các phiên làm việc dưới dạng danh sách gọn nhẹ (ưu tiên: *Cần duyệt → Đang làm → Đang nghỉ*), vẫn hỗ trợ lọc trạng thái, tìm kiếm không dấu, mở chi tiết phiên, Mini-Kanban và âm thanh nền theo chủ đề đã chọn.

---

## 4. Kết Nối Điện Thoại Qua Mạng LAN

Bạn có thể giám sát văn phòng, xem hoạt động, giao việc cho Alpha hoặc duyệt/từ chối thao tác ngay trên điện thoại dùng chung Wi-Fi.

### Các bước thiết lập an toàn:
1. **Đặt mã PIN trên máy tính trước** (bắt buộc):
   - Mở `http://localhost:4320` trên máy tính Windows.
   - Bấm biểu tượng **Mở trên điện thoại** trên thanh Topbar.
   - Nhập **mã PIN gồm 6–10 chữ số** và bấm **Lưu PIN**.
   - *Lưu ý bảo mật*: Hệ thống tự từ chối mã PIN yếu/dễ đoán như `000000`, `111111`, `123456`, `654321` hoặc chỉ có 1–2 chữ số lặp lại.
2. **Bật chế độ LAN**:
   - Chuột phải biểu tượng **Sentai Studio** ở System Tray → chọn **Chế độ LAN / Điện thoại** (lúc này server khởi động lại và lắng nghe trên `0.0.0.0:4320`).
   - *(Hoặc nếu chạy thủ công từ terminal: đặt `SENTAI_HOST=0.0.0.0` trước khi chạy server.)*
3. **Mở trên điện thoại**:
   - Trong hộp thoại **Mở trên điện thoại** trên máy tính, quét **mã QR** bằng camera điện thoại hoặc nhập trực tiếp địa chỉ `http://<IP-LAN>:4320` (ví dụ `http://192.168.1.25:4320`).
   - Nhập mã PIN vừa đặt để đăng nhập.
4. **Giới hạn quyền truy cập từ xa**:
   - Khi chưa đặt mã PIN, mọi kết nối không phải `localhost` sẽ bị chặn (`403`).
   - Qua LAN, các thao tác điều khiển an toàn như chat với Alpha (`/api/chat`), tạo/điều phối task (`/api/tasks`), hoàn tác (`/api/undo`), đặt lại vòng lặp (`/api/loop/reset`) đều dùng được; các route quản trị nhạy cảm như `/api/lan` chỉ mở trên `localhost`.
   - Khi không cần dùng trên điện thoại nữa, có thể tắt **Chế độ LAN / Điện thoại** ở System Tray để đưa server về `127.0.0.1`.

---

## 5. Lớp Bảo Vệ An Toàn

Sentai Studio tích hợp 4 lớp phòng vệ để hạn chế rủi ro khi nhiều Ranger chạy song song:

1. **Rollback 1-click (Hoàn tác lượt cuối)**:
   - Trước khi Antigravity chỉnh sửa hoặc tạo file trong một lượt prompt, Sentai Studio chụp lại bản sao vào `data/undo/`.
   - Trong bảng chi tiết phiên, bấm **Hoàn tác lượt cuối** để xem danh sách file sẽ được khôi phục/xóa, sau đó bấm xác nhận lần 2 để thực thi.
   - Nếu có file đã bị bạn hoặc công cụ khác sửa thêm sau khi lượt chạy kết thúc quá 5 giây, Sentai Studio tự đánh dấu `changedAfter` và **bỏ qua không ghi đè** để tránh mất công sức mới của bạn.
2. **Danger Guard (Cảnh báo 12 mẫu lệnh rủi ro)**:
   - Tự động gắn cờ cảnh báo đỏ khi phiên gọi các lệnh shell nguy hiểm như: `rm -rf`, `Remove-Item -Recurse -Force` / `rd /s /q` / `del /f /s`, `git reset --hard`, `git push --force`, `git clean -fd`, `DROP DATABASE/SCHEMA/TABLE`, `Format-Volume`/`diskpart`, `docker ... prune`, `curl|iwr ... | sh/iex`, `sudo`, `deploy --prod`/`terraform destroy`, `chmod 777 -R`.
3. **Loop Breaker (Ngắt vòng lặp kẹt)**:
   - Nếu một phiên gọi lặp lại **cùng một công cụ với tham số y hệt** và bị lỗi **3 lần liên tiếp trong vòng 2 phút**, Loop Breaker tự bật trạng thái `stuck` và hiển thị cảnh báo để bạn dừng hoặc gợi ý hướng khác cho Agent, sau đó bấm đặt lại (`/api/loop/reset`).
4. **Vault (Kho lịch sử nén & tìm tiếng Việt không dấu)**:
   - Tự động quét và nén `.gz` các cuộc hội thoại vào `data/vault/`, giữ lại lịch sử ngay cả khi bản gốc trên Antigravity đã dọn dẹp theo chu kỳ.
   - Hỗ trợ tìm kiếm theo từ khóa tiếng Việt có dấu hoặc không dấu (ví dụ gõ `sua loi gio hang` vẫn tìm ra phiên `Sửa lỗi giỏ hàng`).

---

## 6. Tùy Chỉnh `data/squads.json`, Biến Môi Trường & Xử Lý Sự Cố

### 6.1. Tùy chỉnh phân loại Biệt đội (`data/squads.json`)
Mặc định hệ thống dùng file `data/squads.default.json`. Để tùy chỉnh mà không bị ghi đè khi cập nhật mã nguồn, hãy sao chép thành **`data/squads.json`** rồi chỉnh sửa:

```json
[
  {
    "id": "dev",
    "label": "DEV",
    "color": "#1E88E5",
    "priorityKeywords": ["sentai-studio", "antigravity"],
    "keywords": ["app", "api", "server", "web"],
    "markers": ["package.json", ".git"]
  },
  {
    "id": "content",
    "label": "CONTENT",
    "color": "#FB8C00",
    "keywords": ["content", "video", "remotion", "capcut", "studio"],
    "exclude": ["sentai-studio"]
  },
  {
    "id": "support",
    "label": "SUPPORT",
    "color": "#8E24AA",
    "default": true
  }
]
```

- `priorityKeywords`: Ưu tiên khớp trước (kể cả khi thư mục khớp từ khóa của đội khác).
- `keywords`: Khớp theo tên thư mục hoặc đường dẫn workspace.
- `markers`: Tên file/thư mục tồn tại trong workspace (như `package.json`, `.git`).
- `exclude`: Loại trừ các đường dẫn chứa chuỗi này.
- `default: true`: Biệt đội mặc định nếu không khớp luật nào ở trên.

Sau khi lưu `data/squads.json`, chọn **Khởi động lại Server** trong System Tray để áp dụng.

### 6.2. Biến môi trường & Cờ dòng lệnh (CLI)

| Biến môi trường | Cờ CLI tương ứng | Mặc định | Ý nghĩa |
| :--- | :--- | :--- | :--- |
| `SENTAI_PORT` | `--port <số>` | `4320` | Cổng HTTP của Sentai Studio (`1–65535`). |
| `SENTAI_HOST` | `--host <địa_chỉ>` | `127.0.0.1` | Địa chỉ lắng nghe (`127.0.0.1` chỉ nội bộ; `0.0.0.0` mở LAN). |
| `SENTAI_DATA_DIR` | `--data-dir <thư_mục>` | `./data` | Thư mục lưu cấu hình, PIN, Kanban, Undo, Vault, PID và log. |
| `NODE_ENV=development` | `--dev` | `production` | Chạy Next.js ở chế độ phát triển. |
| `ANTIGRAVITY_LS_ADDRESS`, `ANTIGRAVITY_CSRF_TOKEN` | — | *(tuỳ chọn)* | Thông số kết nối Language Server cho tầng điều phối `local_api` (có thể đặt trong `<dataDir>/bridge.json`). |

### 6.3. Xử lý sự cố thường gặp

- **Không mở được `http://localhost:4320` hoặc biểu tượng Tray báo lỗi**:
  1. Kiểm tra hai file nhật ký trong thư mục dữ liệu: **`data/sentai.log`** (stdout) và **`data/sentai.err.log`** (stderr). Log tự động xoay vòng sang `.1` khi vượt quá 2 MB.
  2. Kiểm tra nhanh endpoint sức khỏe:
     ```powershell
     Invoke-WebRequest -Uri http://127.0.0.1:4320/api/health -UseBasicParsing
     ```
     Kết quả khỏe mạnh trả về HTTP `200` với JSON `{"ok":true,"service":"sentai-studio",...}`.
- **Lỗi đụng cổng (`EADDRINUSE` trên cổng 4320)**:
  - Chạy `npm run stop` để dừng tiến trình cũ (hoặc kiểm tra `data/sentai.pid`).
  - Hoặc chạy trên cổng khác:
    ```powershell
    $env:SENTAI_PORT = "4325"
    node server/index.mjs --port 4325
    ```
    Hoặc với System Tray:
    ```powershell
    powershell -NoProfile -ExecutionPolicy Bypass -File scripts/sentai-tray.ps1 -Port 4325
    ```
- **Lỗi sau khi di chuyển thư mục dự án sang ổ đĩa/đường dẫn khác**:
  - Chạy lại `npm run build` rồi chạy `npm run shortcuts` để cập nhật lại bản build `.next` và đường dẫn shortcut Desktop.
- **Không thấy dữ liệu Quota Antigravity**:
  - Đảm bảo Node.js đang dùng là phiên bản `>= 20.9` (khuyến nghị `22.x`) và Antigravity đã đăng nhập ít nhất một lần trên máy Windows hiện tại.
- **Không nghe thấy âm thanh nền hoặc cảnh 3D bị giật**:
  - Nhấp chuột một lần vào trang để trình duyệt mở khóa Web Audio API, kiểm tra công tắc âm thanh trên Topbar.
  - Nếu máy cấu hình thấp hoặc chạy pin, chuyển sang chế độ **2D** trên Topbar hoặc hạ mức **Đồ hoạ** trong **Cài đặt**.
