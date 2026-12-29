# Sentai Studio

> **Trung tâm Điều phối & Giám sát Đa Tác Tử 3D** dành riêng cho **Google Antigravity** trên Windows — lấy cảm hứng từ **5 Anh Em Siêu Nhân (Super Sentai)**.

Sentai Studio biến các phiên Antigravity đang chạy trên máy thành một văn phòng 3D sống động với **9 bàn làm việc**, **3 Biệt đội (DEV / CONTENT / SUPPORT)**, **5 Ranger + Thư ký Alpha**, bảng **Mini-Kanban**, **4 thế giới 3D**, âm thanh nền **Web Audio API**, cùng trình khởi chạy **Windows System Tray** gọn nhẹ hằng ngày.

---

## Tính Năng Chính (Hoàn Tất Phase 1 – Phase 4)

### 1. Sentai Core (Phase 1)
- **Đội hình 5 Ranger + Alpha**: Tự động gán màu & khu vực 3D theo công cụ đang dùng:
  | Nhân vật | Màu | Vai trò & Khu vực |
  | :--- | :--- | :--- |
  | **Alpha (Thư ký)** | `#00ACC1` Cyan | Nhận lệnh, quản lý Mini-Kanban, điều phối & tổng hợp báo cáo |
  | **Red Ranger** | `#E53935` Đỏ | Planner / Architect (lập kế hoạch, brainstorming, thiết kế) |
  | **Blue Ranger** | `#1E88E5` Xanh dương | Builder / Developer (viết & chỉnh sửa file) |
  | **Yellow Ranger** | `#FDD835` Vàng | Researcher (đọc file, tìm kiếm tài liệu & web) |
  | **Green Ranger** | `#43A047` Xanh lá | Operator / DevOps (chạy terminal, build, server, render) |
  | **Pink Ranger** | `#EC407A` Hồng | Reviewer / QA (review code, test, canh gác an toàn) |
- **3 Biệt đội tự động (`DEV`, `CONTENT`, `SUPPORT`)**: Phân loại tối đa **9 bàn làm việc** theo từ khóa & file dấu hiệu trong dự án (`data/squads.default.json` hoặc `data/squads.json`).
- **Quota Antigravity (`node:sqlite`)**: Đọc trực tiếp hạn mức tài khoản từ cơ sở dữ liệu cục bộ của Antigravity bằng module chuẩn `node:sqlite`.
- **Lớp bảo vệ & Lưu trữ**:
  - **Rollback 1-click**: Xem trước và hoàn tác các file đã sửa ở lượt cuối cùng (tự bỏ qua file đã sửa thủ công sau đó).
  - **Danger Guard**: Nhận diện 12 nhóm lệnh shell rủi ro cao trước khi thực thi.
  - **Loop Breaker**: Tự động ngắt khi một phiên lặp lỗi giống nhau 3 lần liên tiếp trong 2 phút.
  - **Vault (Kho lịch sử)**: Nén `.gz` lịch sử hội thoại và tìm kiếm tiếng Việt có/không dấu.
  - **System Telemetry**: Theo dõi CPU, RAM và trạng thái hệ thống Windows qua CIM.

### 2. Alpha Thư Ký, Mini-Kanban & Megazord Mode (Phase 2)
- **Bảng việc Alpha (Mini-Kanban 4 cột)**: `Chờ làm` (`queued`) → `Đang chạy` (`active`) → `Cần duyệt` (`attention`) → `Hoàn thành` (`done`).
- **Giao việc từ Chat hoặc Composer**: Dùng `/task <nội dung>` hay `@alpha <nội dung>` trong nhóm chat, hoặc tạo trực tiếp trong tab **Bảng việc Alpha**.
- **Điều phối 3 tầng miễn phí**: Thử `local_api` (Antigravity Language Server bridge) → fallback `cli` (`antigravity`) → fallback `handoff` (tạo prompt bàn giao + nút **Copy & Mở Antigravity**).
- **Megazord Mode**: Tự động kích hoạt huy hiệu `MEGAZORD` trên Topbar khi có từ **3 Ranger trở lên** cùng chạy trên một dự án.

### 3. Thế Giới 3D & Âm Thanh Nền Ambient (Phase 3)
- **4 Không gian 3D chuyển đổi 1-click**:
  - `office`: **Văn phòng Sentai HQ** (trụ sở chính, phố nhộn nhịp)
  - `garden`: **Khu vườn Zen** (tre trúc, hồ cá Koi, suối chảy, hoa anh đào & đom đóm đêm)
  - `mountain`: **Đồi núi Cabin** (rừng thông, đỉnh tuyết, sương mù, gió ngàn)
  - `city`: **Thành phố Penthouse** (tầng cao, ánh đèn đêm, mưa rơi)
- **Âm thanh nền Web Audio API (`src/studio/audio/ambient.js`)**: Tổng hợp trực tiếp không cần file MP3 ngoài (`office`, `stream`, `wind`, `rain`), điều chỉnh âm lượng & tắt/mở ngay trên Topbar.
- **Đồng bộ & 2D Lite**: Lưu chủ đề vào `POST /api/prefs`, phát SSE `theme` tới các tab đang mở, và hỗ trợ chuyển nhanh sang **chế độ 2D Lite** tiết kiệm RAM/CPU.

### 4. Đóng Gói Windows Daily-Driver (Phase 4)
- **Khởi chạy ngầm không cửa sổ CMD đen**: Nhấp đúp `Sentai Studio.vbs` để mở biểu tượng **System Tray** dưới khay hệ thống Windows.
- **Menu Tray tiếng Việt đầy đủ**: Mở giao diện, bật/tắt **Chế độ LAN / Điện thoại**, **Khởi động lại Server**, mở **`sentai.log`**, bật/tắt **Tự khởi động cùng Windows**, và **Thoát Sentai Studio**.
- **Quản lý vòng đời chuẩn (`server/lifecycle.mjs`)**: Hỗ trợ cờ CLI (`--port`, `--host`, `--data-dir`, `--dev`), `GET /api/health`, khóa PID `data/sentai.pid`, và xoay vòng log `sentai.log` / `sentai.err.log` khi đạt 2 MB.

---

## Yêu Cầu Hệ Thống

- **Hệ điều hành**: Windows 10 / 11
- **Runtime**: **Node.js `>= 20.9`** (khuyến nghị Node.js 22+ để dùng ổn định `node:sqlite`)
- **Trình duyệt**: Microsoft Edge / Google Chrome (Desktop & Mobile)

---

## Khởi Chạy Hằng Ngày

Trước khi chạy lần đầu (nếu mới clone repo hoặc sau khi cập nhật mã nguồn):

```powershell
npm install
npm run build
```

Sau đó chọn một trong các chế độ khởi chạy sau:

| Chế độ | Lệnh / Thao tác | Mô tả |
| :--- | :--- | :--- |
| **Chạy hằng ngày (Khuyên dùng)** | Nhấp đúp **`Sentai Studio.vbs`** hoặc chạy `npm run tray` | Chạy ngầm không hiện cửa sổ CMD đen, đặt biểu tượng ở Windows System Tray và tự mở `http://localhost:4320`. |
| **Tạo lối tắt Desktop** | `npm run shortcuts` | Tạo shortcut **Sentai Studio** trên Desktop để mở 1-click mỗi ngày. |
| **Chế độ Debug Console** | Nhấp đúp **`start-sentai.bat`** | Mở cửa sổ console hiện log trực tiếp (hữu ích khi kiểm tra lỗi hoặc debug). |
| **Dừng server chạy nền** | `npm run stop` | Dừng sạch tiến trình Sentai Studio đang chạy theo `data/sentai.pid`. |
| **Chế độ phát triển (Dev)** | `npm run dev` | Khởi chạy Next.js dev mode (`--dev`) có hot-reload tại `http://localhost:4320`. |

> Xem hướng dẫn sử dụng chi tiết từng tính năng tại **[docs/USER_GUIDE.md](docs/USER_GUIDE.md)**.

---

## Cấu Trúc Dự Án

```text
sentai-studio/
├── Sentai Studio.vbs                             # Trình khởi chạy ngầm Windows (không CMD đen)
├── start-sentai.bat                              # Khởi chạy kèm cửa sổ console debug
├── package.json                                  # Scripts: dev, build, start, tray, stop, shortcuts, test, test:e2e
├── app/                                          # Next.js 16 App Router pages & favicon
├── docs/
│   ├── USER_GUIDE.md                             # Hướng dẫn vận hành & sử dụng hằng ngày (Tiếng Việt)
│   └── superpowers/
│       ├── specs/2026-12-28-sentai-studio-design.md  # Bản thiết kế kiến trúc hệ thống
│       └── plans/                                # Kế hoạch triển khai Phase 1 – Phase 4
├── data/                                         # Dữ liệu runtime (squads, prefs, pin, tasks, undo, vault, pid, logs)
├── scripts/
│   ├── sentai-tray.ps1                           # Quản lý Windows System Tray, LAN toggle, log & health check
│   └── install-shortcuts.ps1                     # Tạo/gỡ shortcut Desktop & Startup
├── server/                                       # Backend Node.js ESM
│   ├── index.mjs                                 # Entrypoint server
│   ├── lifecycle.mjs                             # CLI flags, sentai.pid, xoay vòng log 2 MB
│   ├── config/                                   # data-dir, prefs (lang, theme)
│   ├── squads/                                   # Phân loại DEV/CONTENT/SUPPORT & 5 màu Ranger
│   ├── brain/                                    # Theo dõi Antigravity brain (tối đa 9 phiên)
│   ├── accounts/                                 # Đọc Quota Antigravity bằng node:sqlite
│   ├── secretary/                                # Mini-Kanban tasks, dispatcher 3 tầng & Megazord
│   ├── safety/                                   # Rollback 1-click, Danger Guard, Loop Breaker
│   ├── vault/                                    # Lưu trữ nén gzip & tìm tiếng Việt không dấu
│   ├── system/                                   # Telemetry Windows CIM
│   └── http/                                     # REST/SSE server, /api/health, /api/lan, /api/tasks, PIN auth
├── src/                                          # Frontend Next.js 16 + Three.js
│   ├── components/office/                        # React UI components (TopBar, ActivityPanel, SettingsPanel, PhoneModal...)
│   ├── i18n/                                     # Bộ ngôn ngữ vi / en
│   └── studio/
│       ├── themes/                               # Theme Contract & 4 gói 3D: office, garden, mountain, city
│       ├── audio/                                # Web Audio API: ambient.js (4 soundscapes) & sfx.js
│       ├── world/                                # Dựng không gian 3D, bàn làm việc, theme-refs
│       ├── people/                               # Nhân vật Ranger, hoạt ảnh, hành vi
│       └── ui/                                   # Kanban, theme-switcher, vault, undo-view, lite mode
└── tests/
    ├── unit/                                     # Bộ unit test Node.js (`node --test tests/unit/*.test.mjs`)
    └── e2e/                                      # Bộ E2E test tiến trình thật (`tests/e2e/sentai-e2e.test.mjs`)
```

---

## Kiểm Thử & Build Xác Minh

Chạy lần lượt trên Windows PowerShell:

```powershell
# 1. Toàn bộ unit tests
npm test

# 2. Kiểm tra kiểu TypeScript
npx tsc --noEmit

# 3. Build production Next.js
npm run build

# 4. Bộ E2E kiểm thử tiến trình thật (6 test cases)
npm run test:e2e
```

---

## Tài Liệu Tham Khảo

- **[Hướng Dẫn Sử Dụng Hằng Ngày (USER_GUIDE.md)](docs/USER_GUIDE.md)**
- **[Bản Thiết Kế Kiến Trúc (Design Spec)](docs/superpowers/specs/2026-12-28-sentai-studio-design.md)**
- Kế hoạch triển khai:
  - [Phase 1 — Sentai Core](docs/superpowers/plans/2026-12-28-sentai-studio-phase-1.md)
  - [Phase 2 — Alpha Secretary & Mini-Kanban](docs/superpowers/plans/2026-12-29-sentai-studio-phase-2.md)
  - [Phase 3 — 3D World Theme Engine](docs/superpowers/plans/2026-12-29-sentai-studio-phase-3.md)
  - [Phase 4 — Windows Packaging, E2E & Docs](docs/superpowers/plans/2026-12-29-sentai-studio-phase-4.md)
