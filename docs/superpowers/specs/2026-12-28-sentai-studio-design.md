# Sentai Studio — Bản Thiết Kế Kiến Trúc (Design Specification)

**Ngày lập:** 2026-12-28  
**Tác giả:** Antigravity Architect (theo yêu cầu & lựa chọn của Chủ dự án)  
**Trạng thái:** Đã phê duyệt (Approved — v1.0)  
**Đường dẫn Repo mục tiêu:** `D:\AI\Repos_Tools\sentai-studio`  
**Phương án kiến trúc đã chốt:** **Phương án A** (Tạo repo mới sạch, viết lại Backend chuẩn mô-đun cho Antigravity, kế thừa & tái cấu trúc lõi 3D Three.js thành World Theme Engine).

---

## 1. Mục Tiêu & Lý Do Xây Dựng (Intent & Why)

Xây dựng **Sentai Studio** — một **Trung tâm Điều phối & Giám sát Đa Tác Tử 3D** thuộc quyền sở hữu mã nguồn 100% của chủ dự án, lấy cảm hứng từ **5 Anh Em Siêu Nhân (Super Sentai)**:

- **Căn cứ chỉ huy 3D** có thể thay đổi không gian làm việc theo cảm hứng (Văn phòng, Khu vườn Zen, Đồi núi, Thành phố).
- **Trợ lý Alpha (Agent Thư ký)** đứng ở trung tâm để nhận yêu cầu, phân loại biệt đội, điều phối và báo cáo.
- **Đội hình 5 Chiến binh** trực quan hóa theo màu sắc & vai trò cho mọi hoạt động của Google Antigravity trên máy.

**Tại sao không tiếp tục sửa vá trên `my-office` / `antigravity_office`?**

- `my-office` gốc thiết kế cho Claude Code trên macOS (`server/index.mjs` dài ~3.600 dòng, ~60% là logic Claude/Codex/macOS, hơn 410 chuỗi giao diện gắn cứng chữ Claude).
- Giao diện hiện tại còn các lỗi dư thừa (`Claude plan: can't read it yet`, `Claude waited 5 min for you today`, `API price ≈ $238` ước lượng sai, 4 phiên gộp chung 1 nhãn `AGY · antigravity_office`, giới hạn cứng 4 bàn).
- Việc dựng thành repo riêng `sentai-studio` giúp cắt sạch nợ kỹ thuật, làm chủ kiến trúc và mở rộng dễ dàng sang Multi-Agent + Đa Theme 3D.

---

## 2. Goals, Non-Goals & Anti-Goals

### Goals (Mục tiêu bắt buộc)

1. **100% Antigravity-Native & Miễn phí ở Giai đoạn 1:** Không phụ thuộc Claude Code, Codex hay API trả phí bên ngoài. Mọi tính năng giai đoạn 1 tận dụng hoàn toàn dữ liệu & công cụ Antigravity có sẵn trên máy Windows.
2. **Bắt sống 100% mọi phiên Antigravity (Zero Missed Tasks):** Mọi phiên làm việc anh chạy trên Antigravity (dù là Dev, Content/Video hay tác vụ lẻ) đều tự động xuất hiện trên bản đồ 3D (hỗ trợ tối đa **9 vị trí đồng thời** khớp đủ 9 bàn làm việc).
3. **Phân loại Biệt đội & 5 Màu Siêu Nhân tự động:** Tự nhận diện dự án thuộc mảng **Dev**, **Content** hay **Support**, đồng thời gán màu áo & khu vực 3D theo vai trò 5 siêu nhân + Agent Thư ký Alpha.
4. **Agent Thư ký (Alpha) & Mini-Kanban giao việc:** Cho phép gửi yêu cầu từ giao diện Web 3D hoặc Điện thoại, quản lý trạng thái task (`Chờ làm → Đang chạy → Cần duyệt → Xong`) và đẩy việc xuống Antigravity miễn phí.
5. **World Theme Engine (Đa Theme 3D):** Tách bản đồ 3D thành lớp Logic Neo (`Anchor Map`) và lớp Giao diện (`Theme Pack`), đổi theme 1-click không làm hỏng đường đi hay hoạt ảnh nhân vật.
6. **Hiển thị đúng Quota & An toàn vận hành:** Thay thế `Claude plan` bằng **Antigravity Plan & Per-Model Quota** đọc trực tiếp từ `state.vscdb` của Antigravity IDE bằng `node:sqlite` (không cần cài `sqlite3.exe` ngoài), giữ lại các lớp bảo vệ thực chiến (One-click Rollback, High-risk Command Guard, Loop Breaker, Vault lưu trữ lịch sử).

### Non-Goals (Không làm trong Giai đoạn 1)

- **Không gọi API LLM trả phí riêng** (như Gemini API / OpenAI API trả tiền theo token) cho Agent Thư ký chạy ngầm 24/7 khi tắt Antigravity (để dành cho Giai đoạn mở rộng sau nếu cần).
- **Không hỗ trợ macOS, Claude Code, hay Codex.**
- **Không giữ các tính năng mạng xã hội / giải trí gây nhiễu:** `Weekly recap` ảnh share mạng xã hội, hệ thống `Trophies`, tin nhắn tự động poll ăn trưa/trà sữa/sinh nhật giả lập trong Team Chat, và chỉ số `API price` ước lượng ảo.

### Anti-Goals (Những điều bị coi là thất bại dù code chạy được)

- **Không được làm gãy cảm giác mượt mà & thẩm mỹ 3D của engine Three.js gốc** (nhân vật chibi đi xuyên tường, mất ánh sáng, lag khung hình).
- **Không được tạo thêm 1 file `server/index.mjs` phình to hàng nghìn dòng** — mọi chức năng backend phải tách mô-đun độc lập, có unit test riêng.
- **Không để sót bất kỳ chuỗi UI hay thông báo lỗi nào mang tên "Claude", "Codex" hoặc "macOS".**

---

## 3. Ràng Buộc Kỹ Thuật (Constraints)

- **Hệ điều hành mục tiêu:** Windows 10/11 (PowerShell / Node.js `>=20.9`; đọc `state.vscdb` dùng `node:sqlite` tích hợp sẵn trong Node.js 22+).
- **Ngăn xếp công nghệ:** Next.js `16.4.3` + React `19.2.4` + Three.js `0.160.0` + Node.js ESM (`type: "module"`).
- **Cổng chạy mặc định:** `4320` (tùy chỉnh qua `SENTAI_PORT`) để có thể chạy song song đối chiếu với `antigravity_office` (`4310`) trong giai đoạn dựng.
- **Chi phí vận hành Giai đoạn 1:** **0 VNĐ / 0 USD API ngoài**.
- **Bảo mật truy cập di động:** Mặc định chỉ bind `127.0.0.1:4320`; khi bật LAN (`SENTAI_HOST=0.0.0.0`) hoặc Cloudflare Tunnel phải khóa bằng mã **PIN 6–10 số** (từ chối PIN yếu, khóa IP sau 5 lần sai) và chặn mọi thao tác hệ thống nhạy cảm về loopback.
- **Dữ liệu cục bộ:** Toàn bộ lịch sử Vault, task Kanban, cài đặt theme, luật squad lưu cục bộ trong `sentai-studio/data/` (override qua `SENTAI_DATA_DIR`) — không gửi dữ liệu ra ngoài máy.

---

## 4. Các Phương Án Đã Cân Nhắc (Approaches)

| Phương án | Mô tả | Đánh đổi | Quyết định |
| :--- | :--- | :--- | :---: |
| **A. Repo mới + Backend viết lại + Module hóa lõi 3D** | Tạo `D:\AI\Repos_Tools\sentai-studio`, viết mới hoàn toàn `server/` theo mô-đun sạch (~900 dòng), kế thừa engine Three.js chibi và tách bản đồ thành **World Theme Engine**. | Tốn công tách lớp bản đồ 3D ở bước đầu, nhưng giữ trọn độ đẹp 3D hiện có và có mã nguồn sạch 100% để mở rộng dài hạn. | **✅ ĐÃ CHỌN** |
| **B. Sửa tại chỗ trên `antigravity_office`** | Đổi chuỗi i18n và đắp thêm tính năng lên `server/index.mjs` 3.600 dòng hiện có. | Nhanh ở tuần đầu nhưng tiếp tục gánh nợ kỹ thuật Claude/macOS, càng thêm Theme & Thư ký càng khó bảo trì. | Loại |
| **C. Viết mới 100% bằng React Three Fiber** | Tự dựng lại từ đầu toàn bộ nhân vật chibi, animation, pathfinding và nội thất 3D. | Thuần khiết 100% nhưng thời gian đạt lại độ trau chuốt 3D lâu gấp 4–5 lần Phương án A. | Loại |

---

## 5. Kiến Trúc Hệ Thống Chi Tiết

### 5.1. Sơ Đồ Luồng Dữ Liệu Tổng Thể

```mermaid
flowchart TB
    subgraph LocalMachine["Máy Windows của Chủ Dự Án"]
        AGY_BRAIN["~/.gemini/antigravity/brain/*/transcript.jsonl"]
        AGY_DB["Antigravity IDE state.vscdb (Account & Quota)"]
        AGY_SVC["Antigravity Local Bridge (ConversationService / agy CLI)"]
    end

    subgraph Backend["Sentai Studio Server (Node.js ESM - Modular)"]
        BW["brain/watcher.mjs<br>(Đọc realtime, tối đa 9 phiên)"]
        SC["squads/classifier.mjs<br>(Dev/Content/Support & 5 màu Ranger)"]
        SEC["secretary/dispatcher.mjs<br>(Agent Thư ký Alpha + Mini-Kanban)"]
        QUOTA["accounts/quota.mjs<br>(Đọc Quota qua native node:sqlite)"]
        SAFE["safety/*<br>(Undo, Danger Guard, Loop Breaker)"]
        VAULT["vault/archive.mjs<br>(Nén gzip & Tìm kiếm tiếng Việt)"]
        SYS["system/telemetry.mjs<br>(Windows CIM RAM/CPU/TCP)"]
        HTTP["http/server.mjs & auth.mjs<br>(REST API + SSE /stream + PIN Auth)"]
    end

    subgraph Frontend["Sentai Studio 3D UI (Next.js 16 + Three.js)"]
        THEME["World Theme Engine<br>(Anchor Map + 4 Theme Packs)"]
        RANGERS["5 Sentai Rangers + Alpha<br>(Chibi Rig + Màu áo + Phụ kiện)"]
        DASH["Command Center UI<br>(Squad Filter, Secretary Inbox, Kanban, Quota Bar)"]
    end

    AGY_BRAIN --> BW --> SC --> HTTP
    AGY_DB --> QUOTA --> HTTP
    HTTP <--> SEC
    SEC --> AGY_SVC
    BW --> SAFE --> HTTP
    BW --> VAULT --> HTTP
    SYS --> HTTP
    HTTP <-->|SSE & REST| Frontend
```

### 5.2. Mô Hình Đội Hình 5 Siêu Nhân & Biệt Đội (Squads & Rangers)

#### A. Tự Động Phân Loại Biệt Đội Theo Workspace (`server/squads/classifier.mjs`)

Cấu hình qua file `data/squads.json` (fallback về `data/squads.default.json` nếu chưa tạo, có thể tùy chỉnh thêm thư mục bất cứ lúc nào):

| Biệt đội (Squad) | Quy tắc nhận diện mặc định (Workspace / Đường dẫn) | Huy hiệu hiển thị |
| :--- | :--- | :--- |
| **Dev Squad** (`dev`) | Chứa `antigravity`, `sentai`, `app`, `api`, `server`, `web`, `ai project`, hoặc có `package.json` / `.git` | `DEV` (`#1E88E5`) |
| **Content Squad** (`content`) | Chứa `content`, `video`, `remotion`, `capcut`, `thansohoc`, `moneyprinter`, `studio` (trừ `sentai-studio`) | `CONTENT` (`#FB8C00`) |
| **Support Squad** (`support`) | Các phiên tác vụ chung không thuộc 2 nhóm trên (dọn ổ đĩa, phân tích Google Drive, hỏi đáp nhanh) | `SUPPORT` (`#8E24AA`) |

> **Quan trọng:** 100% mọi phiên Antigravity đều được hiển thị; bộ lọc cột trái (**Tất cả · Dev · Content · Support**) chỉ giúp lọc góc nhìn, không bao giờ ẩn mất dữ liệu nền.

#### B. Đội Hình 5 Màu Siêu Nhân & Agent Thư Ký (Alpha)

| Nhân vật | Màu áo 3D | Vai trò (Dev / Content tương ứng) | Kích hoạt tự động theo Tool / Subagent | Khu vực neo 3D |
| :--- | :--- | :--- | :--- | :--- |
| **Alpha (Thư ký)** | Cyan `#00ACC1` | Nhận yêu cầu từ anh, tạo thẻ Kanban, điều phối & tổng hợp báo cáo | Luôn túc trực tại quầy Trung tâm / Phòng chỉ huy | `SecretaryHub` |
| **Red Ranger** | Đỏ `#E53935` | **Architect / Đạo diễn:** Lập kế hoạch, brainstorming, tạo spec | `exit_plan_mode`, `enter_plan_mode`, `update_steps`, `brainstorming` | `WorkDesks` / Phòng họp |
| **Blue Ranger** | Xanh dương `#1E88E5` | **Developer / Biên kịch:** Viết & chỉnh sửa code, kịch bản, tài liệu | `write_file`, `edit_file`, `write_to_file`, `replace_file_content`, `multi_replace_file_content` | `WorkDesks` |
| **Yellow Ranger** | Vàng `#FDD835` | **Researcher / Săn tài liệu:** Đọc file, tìm web, phân tích repo | `read_file`, `view_file`, `search_web`, `research` subagent | `ResearchZone` (Thư viện) |
| **Green Ranger** | Xanh lá `#43A047` | **DevOps / Render:** Chạy lệnh terminal, build, FFmpeg/Remotion, server | `run_command` | `ServerZone` (Phòng Server) |
| **Pink Ranger** | Hồng `#EC407A` | **QA / Guardian:** Review code, chạy test, canh gác lệnh nguy hiểm & Rollback | Subagent reviewer/test, lệnh test runner, cảnh báo nguy hiểm | `WorkDesks` / Cạnh nhân vật |

- **Cơ chế hiển thị:** Mỗi phiên Antigravity chiếm 1 trong 9 vị trí (`Desk 0..8`), hiển thị tên dự án rõ ràng + tiêu đề task. Khi chuyển công cụ, nhân vật di chuyển sang vùng neo tương ứng và đổi màu/vòng sáng vai trò. Khi có `>= 3` chiến binh cùng hoạt động song song cho 1 dự án, giao diện bật trạng thái **Megazord Active**.

### 5.3. Cơ Chế Hoạt Động Của Agent Thư Ký Alpha (Miễn Phí 100%)

1. **Tiếp nhận lệnh (Secretary Inbox):** Người dùng gõ yêu cầu trong khung Chat của Sentai Studio (web hoặc điện thoại), chọn dự án + vai trò (hoặc tự động phân loại bằng luật từ khóa cục bộ — 0 đồng API).
2. **Quản lý Mini-Kanban (`data/tasks.json`):** 4 cột trạng thái: `Chờ làm (queued)` → `Đang chạy (active)` → `Cần duyệt (attention)` → `Hoàn thành (done)`.
3. **Đẩy việc xuống Antigravity (`server/secretary/dispatcher.mjs`) — 3 tầng dự phòng:**
   - **Tầng 1 (Local API):** Khi có `ANTIGRAVITY_LS_ADDRESS` & `ANTIGRAVITY_CSRF_TOKEN` (env hoặc `data/bridge.json`), gọi `POST /product.v1.ConversationService/CreateConversation`.
   - **Tầng 2 (CLI cục bộ):** Nếu có `agy` CLI trong `PATH`, gọi qua CLI.
   - **Tầng 3 (Smart Handoff Fallback):** Đóng gói sẵn prompt chuẩn (Workspace + vai trò Siêu nhân), giữ thẻ ở `Chờ làm` kèm nút **Copy & Mở Antigravity** 1-click; ngay khi anh dán vào IDE, `brain/watcher.mjs` tự bắt sóng và chuyển trạng thái `Đang chạy → Hoàn thành`.

### 5.4. Đọc Quota Antigravity Thực Tế Trên Windows (`server/accounts/quota.mjs`)

- Máy Windows dùng Node.js v22+ nhưng không cài sẵn `sqlite3.exe`.
- Dùng trực tiếp module native **`node:sqlite` (`DatabaseSync` với `{ readOnly: true }`)** kết hợp bộ giải mã protobuf để đọc các key `antigravityUnifiedStateSync.oauthToken`, `antigravityUnifiedStateSync.userStatus`, `antigravityUnifiedStateSync.modelPreferences` trong `User/globalStorage/state.vscdb`.
- Khi tệp `state.vscdb` không tồn tại, bị khóa hoặc chạy trên phiên bản Node chưa có `node:sqlite`, module trả về `{ available: false, error, account: null, picked: 0, rows: [] }` mà không làm crash server.

### 5.5. Kiến Trúc World Theme Engine (`src/studio/themes/`)

```js
// Hợp đồng chuẩn cho mọi Theme Pack trong src/studio/themes/<id>/index.js
export const ThemeContract = {
  id: 'office', // 'office' | 'garden' | 'mountain' | 'city'
  label: { vi: '...', en: '...' },
  palette: { skyDay, skyNight, fogColor, floorColor, wallColor, accentGlow },
  lighting: { sunColor, ambientIntensity, nightLamps },
  buildBackdrop(group, reachBox, ctx) {},
  applyInteriorTheme(refs, ctx) {},
  updateAmbient(dt, t, ctx) {},
  ambientSound: 'office', // 'office' | 'stream' | 'wind' | 'rain'
};
```

- **Anchor Map cố định:** Giữ nguyên tọa độ đi lại (`DESK_SPOTS`, `STATIONS`, `NODES`, `inside()`), chỉ hot-swap Backdrop + vật liệu sàn/tường + ánh sáng + âm thanh nền.
- **4 Theme trong lộ trình:**
  1. `office`: **Văn phòng Sentai HQ** (mặc định — hoàn thiện ở Phase 1).
  2. `garden`: **Khu vườn Zen** (Phase 3).
  3. `mountain`: **Đồi núi Cabin** (Phase 3).
  4. `city`: **Thành phố Penthouse** (Phase 3).

### 5.6. Giao Diện Command Center (Thêm & Bớt Rõ Ràng)

| Khu vực UI | Giữ lại & Nâng cấp | Loại bỏ hoàn toàn |
| :--- | :--- | :--- |
| **Topbar** | Logo **Sentai Studio**, đồng hồ, **3D/2D**, **Antigravity Plan & Quota Pill**, **PC RAM/CPU**, **Theme Switcher**, **Alpha Chat**, **Settings** | `Claude plan: can't read it yet` |
| **Cột trái (Squads & Sessions)** | Bộ lọc **Tất cả · Dev · Content · Support**, tối đa 9 phiên kèm màu Ranger & tên dự án rõ ràng, ô tìm kiếm | Nhãn chung `AGY · antigravity_office` trùng lặp |
| **Cột phải (Activity & Mini-Kanban)** | Tab **Hoạt động Live** & **Bảng việc Alpha (Kanban)**; nút **Hoàn tác lượt cuối (Rollback)**; cảnh báo lỗi & lệnh nguy hiểm | `Weekly recap`, `Trophies`, `Claude waited...`, `API price ≈ $238` |
| **Khung Chat (Alpha HQ)** | Nhắn giao việc cho **Alpha**, thông báo hoàn thành/cảnh báo vòng lặp, phê duyệt từ điện thoại | Tin nhắn poll ăn trưa, gọi trà sữa, sinh nhật giả lập |

---

## 6. Lộ Trình Triển Khai 4 Giai Đoạn

1. **Phase 1 — Sentai Core:** Tạo repo `D:\AI\Repos_Tools\sentai-studio`, viết mới Backend mô-đun sạch (`config`, `squads`, `brain`, `accounts/quota`, `safety`, `vault`, `system`, `http`), kế thừa engine 3D Chibi, đổi 100% thương hiệu & i18n sang **Sentai Studio**, gắn 5 màu Siêu nhân + Alpha, nâng lên 9 bàn, hiển thị **Antigravity Quota** thực tế, bỏ tính năng thừa.
2. **Phase 2 — Alpha Secretary & Mini-Kanban:** Hoàn thiện `secretary/dispatcher.mjs` (3 tầng miễn phí), `data/tasks.json`, giao diện **Alpha Inbox + Mini-Kanban**, hiệu ứng **Megazord Mode**, đồng bộ mobile PIN 6 số.
3. **Phase 3 — 3D World Theme Engine:** Tách `src/studio/themes/` theo `ThemeContract`, triển khai đủ 4 Theme (`office`, `garden`, `mountain`, `city`) + Ambient Soundscape.
4. **Phase 4 — Đóng Gói Dùng Hằng Ngày Trên Windows:** Khởi chạy nền gọn không hiện CMD đen (System Tray / launcher 1-click), kiểm thử E2E & tài liệu sử dụng.

---

## 7. Các Chi Tiết Trao Quyền Cho Kỹ Sư Triển Khai (Left to the Builder)

- Cấu trúc CSS/Tailwind chi tiết, tên class nội bộ, cấu hình ESLint/TypeScript.
- Thuật toán merge geometry trong các Theme Pack (`garden`, `mountain`, `city`) miễn đạt `>= 45–60 FPS` trên GPU tích hợp.
- Bộ từ khóa mặc định phân loại `dev` / `content` / `support` (lưu trong `data/squads.default.json` để chủ dự án tùy chỉnh qua `data/squads.json`).
- Tạo hình chi tiết phụ kiện/huy hiệu 5 màu siêu nhân trên rig `chibi-rig.js`.
