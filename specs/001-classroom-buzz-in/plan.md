# Implementation Plan: 課堂搶答系統

**Branch**: `001-classroom-buzz-in`（功能代號；實際分支見 tasks.md） | **Date**: 2026-11-21 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `/specs/001-classroom-buzz-in/spec.md`

## Summary

老師匯入線上 Google Sheets 形式的 Guided Notes，開啟與結束搶答；各組學生搶答，以伺服器端序號判定最快者；結束後把搶答成功的答案寫回原 Guided Notes。

技術做法（詳見 [research.md](research.md)）：TypeScript 前後端；Fastify 提供 REST API 與 SSE 即時同步；SQLite 作本機持久儲存；以資料庫自增序號與唯一約束保證搶答順位；Google Sheets 以 service account 直接讀寫，並以純函式依表頭文字動態解析版面；React＋Vite 提供老師端與學生端畫面。系統以 `GuidedNotesGateway` 介面隔離 Google，使其餘子功能能以假實作獨立開發與測試。

## Technical Context

**Language/Version**: TypeScript 5.x on Node.js 24

**Primary Dependencies**: Fastify 5、zod、`googleapis`、`better-sqlite3`、React、Vite

**Storage**: SQLite（本機檔案），重啟後可恢復（FR-024）

**Testing**: Vitest（單元／整合／契約／負載）、Playwright（E2E，選做）

**Target Platform**: 單一本機（Windows／macOS／Linux 皆可），以多個瀏覽器視窗模擬使用者

**Project Type**: web-application（backend＋frontend）

**Performance Goals**: 階段變更於 2 秒內同步到約 500 位使用者（SC-002）；100 組同時搶答順位 100% 正確（SC-003）；匯入 50 題內 10 秒、匯出 15 秒內（SC-001、SC-008）

**Constraints**: 不對外部署（FR-023）；憑證不得進 repo（FR-008）；匯入匯出不得寫死儲存格（FR-002）；資料隔離與權限於伺服器端強制（FR-010、FR-021）

**Scale/Scope**: 一場活動最多 100 組、約數百人；題目數 50 以內；單一活動為主

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| 原則 | 檢查 | 設計前 | 設計後 |
| --- | --- | --- | --- |
| I. Diagram First | 圖表位於 `diagrams/` 並已轉 PNG；plan 以圖為藍圖；implement 後驗證一致 | 通過 | 通過：見「元件對應表」與 research D13 |
| II. GitHub 協作 | 功能分支＋PR，審查依 v1.1.0；小 PR、連結 issue | 通過 | 通過：見「分工與 PR 切分」 |
| III. 子功能拆分 | A–E 各有獨立 story、分支與 PR | 通過 | 通過：見「子功能對應」 |
| IV. 動態匯入匯出 | 解析器依表頭文字定位；匯出前重新解析；以單題範本、題組範本與單題變體驗證 | 通過 | 通過：research D9、D10；quickstart V2–V4、V13 |
| V. 公平且安全的搶答語意 | 序號判定、伺服器端隔離、階段同步、角色強制 | 通過 | 通過：research D3、D5；contracts；data-model 可見性規則 |
| VI. 機敏資料 | 金鑰僅在本機；`.env` 與金鑰路徑被忽略 | 通過 | 通過：`.gitignore` 已排除 `.env`、`.secrets/`、`service-account*.json`；SSE 不以長效 token 放網址 |
| VII. 本機優先、簡單 | 單一行程、SQLite、單一 port；技術棧於本 plan 選定並說明理由 | 通過 | 通過：research D1–D4、D14；無額外複雜度（見 Complexity Tracking） |
| VIII. 已驗證的 AI 輔助開發 | Spec Kit 流程；測試涵蓋 IV、V；人工驗證 | 通過 | 通過：research D12；quickstart 手動驗證情境 |

**結論**：無違規，Complexity Tracking 不需填寫。

## 元件對應表（Diagram First）

下表把 `diagrams/component.puml` 與 `diagrams/class.puml` 的元素對應到程式位置。程式模組與圖表不一致時，須於同一個 PR 更新圖表。

| 圖表元素 | 程式位置 | 子功能 |
| --- | --- | --- |
| 角色權限檢查（驗證老師密碼） | `backend/src/domain/access.ts`、`backend/src/api/auth.ts`（`authenticate`、`requireTeacher`、`requireStudent`） | B、C、D、E |
| 活動階段管理 / `Session` | `backend/src/domain/session.ts` | B |
| 搶答服務 / `SubmissionPolicy` | `backend/src/domain/submission-policy.ts` | C |
| 結果與可見性控制 / `VisibilityPolicy` | `backend/src/domain/visibility-policy.ts`、`backend/src/api/results.routes.ts`；CSV 匯出 `backend/src/domain/csv-export.ts` | A、D、E |
| 狀態同步通道 | `backend/src/sync/`（`event-bus.ts`、`sse-hub.ts`、`tickets.ts`、`commit.ts`、`state.ts`）、`backend/src/api/events.routes.ts`；前端 `frontend/src/api/sync.ts`、`live-state.ts` | B、C、D |
| Guided Notes 解析器 / `GuidedNotesSource.parseQuestions` | `backend/src/guided-notes/parser.ts`、`select-sheet.ts` | A |
| Guided Notes 回寫器 / `GuidedNotesSource.writeAnswers` | `backend/src/guided-notes/export-plan.ts`（重新定位與寫入計畫）、`google-sheets-gateway.ts`（`writeCells`） | A |
| 活動資料 | `backend/src/store/` | 全部 |
| 老師端介面、學生端介面 | `frontend/src/pages/`（`TeacherConsole`、`StudentBoard`）、`frontend/src/components/` | A、B、C、D、E |
| 線上 Google Sheets | `GuidedNotesGateway` 介面與 `google-sheets-gateway.ts` | A |

## Project Structure

### Documentation (this feature)

```text
specs/001-classroom-buzz-in/
├── plan.md              # 本檔案
├── research.md          # Phase 0：技術決策
├── data-model.md        # Phase 1：資料模型
├── quickstart.md        # Phase 1：驗證指南
├── contracts/           # Phase 1：介面契約
│   ├── openapi.yaml
│   └── sse-events.md
├── checklists/
│   └── requirements.md
└── tasks.md             # Phase 2（/speckit-tasks 產生，本指令不建立）
```

### Source Code (repository root)

```text
backend/
├── package.json
├── tsconfig.json
├── src/
│   ├── server.ts                    # 組裝 Fastify、靜態檔、啟動
│   ├── config.ts                    # 讀取 .env（PORT、DB_PATH、GOOGLE_APPLICATION_CREDENTIALS）
│   ├── api/                         # 路由，對應 contracts/openapi.yaml
│   │   ├── sessions.routes.ts
│   │   ├── teacher.routes.ts
│   │   ├── student.routes.ts
│   │   ├── results.routes.ts        # GET /results（老師與學生共用單一路由）
│   │   └── events.routes.ts         # SSE
│   ├── domain/
│   │   ├── session.ts               # 階段狀態機
│   │   ├── submission-policy.ts
│   │   ├── visibility-policy.ts
│   │   ├── access.ts                # 密碼雜湊、token、角色檢查
│   │   └── csv-export.ts            # 結果 CSV（純函式）
│   ├── store/
│   │   ├── db.ts                    # 連線與 migration
│   │   └── repositories.ts
│   ├── sync/
│   │   ├── event-bus.ts
│   │   ├── sse-hub.ts
│   │   ├── tickets.ts               # SSE 一次性票券
│   │   ├── commit.ts                # 交易 commit 後才發布事件
│   │   └── state.ts                 # GET /state 快照
│   └── guided-notes/
│       ├── gateway.ts               # GuidedNotesGateway 介面
│       ├── parser.ts                # 純函式：grid + merges → 題目或錯誤
│       ├── select-sheet.ts          # 多工作表時選出題目所在的工作表
│       ├── export-plan.ts           # 匯出：重新定位並產生寫入計畫
│       ├── google-sheets-gateway.ts
│       └── fake-gateway.ts          # 測試與開發用
├── scripts/
│   └── sheets-smoke.ts              # 真實 Google Sheets 讀寫冒煙測試（本機執行，npm run smoke）
└── tests/
    ├── unit/
    ├── integration/
    ├── contract/
    ├── load/
    └── fixtures/                    # 範本快照（單題、題組、單題變體）與 50 題快照

frontend/
├── package.json
├── index.html
├── vite.config.ts
├── src/
│   ├── main.tsx
│   ├── api/                         # API client、SSE 同步（sync.ts、live-state.ts）、身分恢復（session-store.ts）
│   ├── pages/                       # Home、TeacherConsole、StudentBoard
│   └── components/
└── tests/

diagrams/                            # 既有 PlantUML 與 PNG
docs/
.env.example                         # 只放變數名稱與範例，不含任何真實憑證
```

**Structure Decision**：採 web application 結構（`backend/` 與 `frontend/`），兩個套件各自 `npm`，不引入 monorepo 工具。`GuidedNotesGateway` 為唯一與 Google 接觸的邊界，其餘模組皆只依賴此介面。

## 子功能對應

| 子功能 | 範圍 | 主要模組 | 分支建議 | Issue |
| --- | --- | --- | --- | --- |
| A | Guided Notes 匯入／匯出 | `guided-notes/*`、`api` 的 import/export | `feat/guided-notes-sheets` | #3 |
| B | 活動階段控制與同步 | `domain/session.ts`、`sync/*` | `feat/session-phase-sync` | #4 |
| C | 學生搶答與送出答案 | `domain/submission-policy.ts`、`store` | `feat/student-buzz-in` | #5 |
| D | 老師端監看與結果 | `domain/visibility-policy.ts`、老師端頁面 | `feat/teacher-monitor` | #6 |
| E | 學生端結果檢視與資料隔離 | `domain/visibility-policy.ts`、學生端頁面 | `feat/student-results-isolation` | #7 |

## 分工與 PR 切分

**先決：共用基礎**（先完成並 merge，之後才平行開發，避免互相衝突；依 constitution Principle II 拆成 4 個小 PR：`feat/scaffold`、`feat/foundation-core`、`feat/foundation-frontend`、`feat/sync-channel`，其中後兩者可由兩人平行，詳見 tasks.md）

- 專案骨架、設定、資料庫 migration、`GuidedNotesGateway` 介面與 `FakeGuidedNotesGateway`、API 路由與契約測試的骨架、`access.ts`（密碼雜湊與 token）、前端骨架與 API client。
- 提供 `.env.example`；`.gitignore` 已排除 `.env`、`.secrets/`、`service-account*.json`，確保憑證不會被 commit。

**平行開發**

| 成員 | 負責 | 理由 |
| --- | --- | --- |
| 成員 1 | A（Google Sheets 匯入／匯出）、D 的老師端畫面 | A 風險最高且最獨立，以 Gateway 介面隔離，可先用兩份範本快照測試解析器 |
| 成員 2 | B、C、E | 階段、搶答與隔離在伺服器端緊密相關，交給同一人避免互相矛盾 |

**整合與收尾**：端到端串接真實 Google Sheets、Playwright 流程、依元件對應表做全面圖表比對、錄製 Demo。

每個 PR 以單一子功能或單一文件變更為範圍，描述寫 `Closes #N`，審查依 constitution v1.1.0。

## 風險與待辦

- **Google 授權（issue #9）**：越早驗證越好；若 service account 無法寫入，需改用 OAuth（工作量增加，須提前通知 OpenSpec 組）。
- **與 OpenSpec 組對齊（issue #8）**：技術棧不必相同，但功能行為須一致（尤其題組版面的處理（一題號多填空、同時送出）、題目同時開放、老師密碼、持久化）。
- **`better-sqlite3` 安裝**：若 Windows 上失敗，改用 Node 內建 `node:sqlite`。

## Complexity Tracking

無違規，不需填寫。
