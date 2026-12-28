# Sentai Studio

> **Trung tâm Điều phối & Giám sát Đa Tác Tử 3D** dành riêng cho **Google Antigravity** trên Windows — lấy cảm hứng từ **5 Anh Em Siêu Nhân (Super Sentai)**.

## Đội Hình & Vai Trò

| Nhân vật | Màu | Vai trò |
| :--- | :--- | :--- |
| **Alpha (Thư ký)** | `#00ACC1` Cyan | Nhận lệnh, quản lý Mini-Kanban, điều phối & tổng hợp báo cáo |
| **Red Ranger** | `#E53935` Đỏ | Architect / Đạo diễn (lập kế hoạch, brainstorming, spec) |
| **Blue Ranger** | `#1E88E5` Xanh dương | Developer / Biên kịch (viết & chỉnh sửa file) |
| **Yellow Ranger** | `#FDD835` Vàng | Researcher / Săn tài liệu (đọc file, tìm kiếm web) |
| **Green Ranger** | `#43A047` Xanh lá | DevOps / Render (terminal, build, FFmpeg/Remotion, server) |
| **Pink Ranger** | `#EC407A` Hồng | QA / Guardian (review code, test, canh gác lệnh nguy hiểm & Rollback) |

Tự động phân loại mọi phiên Antigravity vào **3 Biệt đội**: **Dev Squad**, **Content Squad**, và **Support Squad** (tối đa **9 bàn** hoạt động đồng thời).

## Cấu Trúc Dự Án (Phase 1)

```text
sentai-studio/
├── docs/superpowers/
│   ├── specs/2026-12-28-sentai-studio-design.md   # Bản thiết kế kiến trúc v1.0
│   └── plans/2026-12-28-sentai-studio-phase-1.md  # Kế hoạch triển khai Phase 1
├── data/                                          # Dữ liệu cục bộ (squads, prefs, vault, pin)
├── server/                                        # Backend Node.js ESM sạch (Antigravity-native)
│   ├── config/                                    # data-dir, prefs
│   ├── squads/                                    # Phân loại Dev/Content/Support & 5 màu Ranger
│   ├── brain/                                     # Theo dõi transcript.jsonl (tối đa 9 phiên)
│   ├── accounts/                                  # Đọc Quota Antigravity bằng native node:sqlite
│   ├── safety/                                    # Rollback 1-click, Danger Guard, Loop Breaker
│   ├── vault/                                     # Lưu trữ nén gzip & tìm tiếng Việt không dấu
│   ├── system/                                    # Telemetry Windows CIM
│   └── http/                                      # REST/SSE server & PIN auth (port 4320)
├── src/                                           # Giao diện 3D Three.js + Next.js 16 + Theme Engine
├── public/                                        # Tài nguyên tĩnh 3D & âm thanh
└── tests/unit/                                    # Bộ unit test Node.js
```

## Tài Liệu Liên Quan

- [Bản Thiết Kế Kiến Trúc (Design Spec)](docs/superpowers/specs/2026-12-28-sentai-studio-design.md)
- [Kế Hoạch Triển Khai Phase 1 (Implementation Plan)](docs/superpowers/plans/2026-12-28-sentai-studio-phase-1.md)

## Khởi Chạy (Sau Khi Hoàn Tất Phase 1)

- Nhấp đúp `start-sentai.bat` hoặc chạy `node server/index.mjs` tại `D:\AI\Repos_Tools\sentai-studio`.
- Truy cập: `http://localhost:4320` (đổi cổng qua biến môi trường `SENTAI_PORT`).
