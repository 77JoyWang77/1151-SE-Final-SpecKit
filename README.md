# Vibe Coding 課堂搶答系統

老師把課堂用的「填空式學習單」（Guided Notes，線上 Google Sheets）匯入成搶答題目，學生以組別為單位搶答；
活動結束後，系統把每題搶答成功的答案寫回原本的 Guided Notes，也可以下載結果 CSV。

- **老師**：建立活動（設定活動密碼與組別數量）、匯入 Guided Notes、開啟／結束搶答、即時監看各組作答、
  結束後查看結果、匯出到 Google Sheets、下載 CSV。
- **學生**：以活動代碼與組別編號加入、搶答並可在結束前修改答案、結束後查看結果。
- 題目位置由表頭文字**動態解析**，不寫死任何儲存格；支援「一個題號多個填空」的題組版面，
  也支援小題號「（1）」與答案格分開兩欄的學習單（匯出只寫答案格，不覆蓋小題號）。
- 搶答順序只由伺服器決定；結束前學生看不到他組的答案或順位。
- 老師端的作答狀況在搶答進行中預設收起，投影時全班看不到他組狀況，老師點開才在自己的畫面顯示。
- 所有視窗透過 SSE 即時同步；伺服器重啟後資料與階段都會恢復（SQLite）。
- 介面支援淺色／深色切換、手機寬度、鍵盤操作與足夠的文字對比（002）。

本專案以 [Spec Kit](https://github.com/github/spec-kit) 與 Diagram First Development 開發，
規格、計畫與任務在 [`specs/001-classroom-buzz-in/`](specs/001-classroom-buzz-in/)（系統功能）與 [`specs/002-ui-ux-design/`](specs/002-ui-ux-design/)（介面與使用體驗）。

## 技術棧

| 部分 | 使用 |
| --- | --- |
| 後端 | Node.js 24、TypeScript、Fastify、SQLite（better-sqlite3）、SSE |
| 前端 | React 19、Vite、TypeScript；樣式為 Tailwind CSS v4，設計 token 在 `frontend/src/styles/tokens.css`；字型以 `@fontsource` 打包，不連外網 |
| Google Sheets | googleapis（service account，`spreadsheets.get` 讀取、`values.batchUpdate` 以 `RAW` 寫入） |
| 測試 | Vitest、Testing Library、axe-core（無障礙檢查） |

系統只在本機執行（伺服器綁定 `127.0.0.1`），以多個瀏覽器視窗模擬老師與學生。

## 快速開始

### 前置條件

- Node.js 24 以上與 npm
- 要連接真實 Google Sheets 時：Google Cloud 專案與 service account 金鑰（見下方「設定 Google 授權」）
- 要重新產生圖表時：Java 與 `plantuml.jar`（不納入版控）

### 安裝

所有指令都**從 repo 根目錄**執行。`backend/` 與 `frontend/` 是兩個獨立的 npm 套件，用 `--prefix` 指定，不需要 `cd`：

```bash
npm --prefix backend install
npm --prefix frontend install
cp .env.example .env
```

### 啟動

**開發模式**（兩個終端機，都從 repo 根目錄執行）：

```bash
npm --prefix backend run dev     # API 與 SSE：http://localhost:3000
npm --prefix frontend run dev    # 畫面：http://localhost:5173（/api 代理到 3000）
```

瀏覽器開啟 `http://localhost:5173`。

**展示模式**（單一 port）：

```bash
npm --prefix frontend run build  # 產生 frontend/dist
npm --prefix backend start       # API 與畫面都在 http://localhost:3000
```

瀏覽器開啟 `http://localhost:3000`。

### 使用流程

1. 老師在首頁選「我是老師 → 建立新活動」，設定活動密碼（6–64 字元）與組別數量（1–100），取得 6 碼活動代碼。
2. 老師貼上 Guided Notes 的 Google Sheets 連結並匯入，畫面列出題號與各題填空數量。
3. 學生在另一個視窗選「我是學生」，以活動代碼與組別編號加入。
4. 老師按「開啟搶答」；學生選題、填完該題所有填空後送出，結束前可修改（以最後一次送出為準）。
   老師要查看作答狀況時按「顯示作答狀況」（投影時保持收起）。
5. 老師按「結束搶答」後，可查看各組成績、各題搶到的組別與答案，並「匯出至 Guided Notes」或「下載 CSV」。

老師關閉分頁後可在「我是老師 → 重新登入」以活動代碼與活動密碼回到老師端；學生以同一組別重新加入即可，既有答案不受影響。
老師端與學生端左上角的「返回首頁」只切換頁面、不登出；每個畫面右上角可切換淺色／深色。

## 設定 Google 授權

匯入與匯出會直接讀寫你自己雲端硬碟上的 Google Sheets（不下載檔案）。系統使用 **service account**：

1. 到 [Google Cloud Console](https://console.cloud.google.com/) 建立專案，在「API 和服務 → 程式庫」啟用 **Google Sheets API**。
2. 在「IAM 與管理 → 服務帳戶」建立服務帳戶（不需要指派角色），到該帳戶的「金鑰」分頁新增 **JSON** 金鑰並下載。
   - 若顯示金鑰建立已停用，通常是學校帳號的組織政策；改用個人 Google 帳號建立專案。
3. 在 repo 根目錄建立 `.secrets/` 資料夾，把下載的檔案**移動**進去並改名為 `service-account.json`
   （`.env.example` 預設的路徑；`.secrets/` 與 `.env` 都已被 `.gitignore` 排除）。
4. 把要使用的 Guided Notes（例如課程範本的副本）按「共用」，加入服務帳戶的 email（`…@….iam.gserviceaccount.com`），
   權限選 **編輯者**（匯出需要寫入）。
5. 確認檔案是 **Google 試算表**格式，而不是上傳到雲端硬碟的 `.xlsx`。

> 金鑰檔、`.env` 與試算表連結**絕不可 commit**，也不要貼到 issue、PR 或文件中。

### 用真實試算表驗證（選用）

在 `.env` 填入範本副本的連結後，執行冒煙測試。它會走完匯入、寫入與匯出流程，並在結束後把作答格還原成原本的內容：

```bash
npm --prefix backend run smoke
# 第一次使用 50 題試算表時，先把一份單題範本副本擴充成 50 題：
npm --prefix backend run smoke -- --prepare-fifty
```

## 環境變數（`.env`）

| 變數 | 預設值 | 說明 |
| --- | --- | --- |
| `PORT` | `3000` | 伺服器埠號 |
| `DB_PATH` | `data/buzz-in.sqlite` | SQLite 檔案位置（相對於 repo 根目錄；資料夾會自動建立） |
| `GOOGLE_APPLICATION_CREDENTIALS` | `.secrets/service-account.json` | service account 金鑰檔路徑 |
| `SMOKE_SINGLE_URL` | （空） | 冒煙測試用：單題範本副本的連結 |
| `SMOKE_GROUP_URL` | （空） | 冒煙測試用：題組＋單題範本副本的連結 |
| `SMOKE_FIFTY_URL` | （空） | 冒煙測試用：50 題試算表的連結 |

相對路徑一律以 repo 根目錄為基準，與執行指令時所在的目錄無關。

## 測試

```bash
npm --prefix backend test            # 單元、整合、契約測試（不連網，使用 FakeGuidedNotesGateway）
npm --prefix backend run test:load   # 負載測試：100 組同時搶同一題、500 條 SSE 連線
npm --prefix frontend test           # 前端測試
```

手動驗證情境：系統功能（多視窗、重啟恢復、匯出等）見 [`001 quickstart.md`](specs/001-classroom-buzz-in/quickstart.md)，
介面（投影、手機寬度、配色與無障礙等）見 [`002 quickstart.md`](specs/002-ui-ux-design/quickstart.md)。

## 專案結構

```text
backend/
├── src/
│   ├── server.ts            # 組裝 Fastify、靜態檔、啟動（只綁 127.0.0.1）
│   ├── config.ts            # 讀取 .env（以 repo 根目錄解析路徑）
│   ├── api/                 # 路由，對應 contracts/openapi.yaml
│   │                        #   sessions、teacher、student、results、events（SSE）、auth
│   ├── domain/              # 階段狀態機、提交與可見性規則、密碼與 token、CSV
│   ├── store/               # SQLite 連線、migration 與資料存取
│   ├── sync/                # 事件匯流排、SSE 連線管理、票券、狀態快照
│   └── guided-notes/        # 解析器、選工作表、匯出計畫、Google 與假的 gateway
├── scripts/sheets-smoke.ts  # 真實 Google Sheets 冒煙測試（本機執行）
└── tests/                   # unit、integration、contract、load、fixtures（範本快照）

frontend/
├── src/
│   ├── api/                 # API client、SSE 同步、即時狀態、身分恢復
│   ├── pages/               # Home、TeacherConsole、StudentBoard
│   ├── components/          # 匯入、階段控制、監看（圖表）、匯出、學生作答與結果等區塊
│   │   └── ui/              # 共用元件：階段標示、浮動訊息、答案呈現、分頁、配色切換等
│   ├── styles/              # tokens.css（設計 token）、app.css（Tailwind 與元件樣式）
│   └── theme.ts             # 淺色／深色偏好（只存在瀏覽器）
└── tests/

diagrams/                    # PlantUML 圖表（.puml）與產生的 PNG
specs/001-classroom-buzz-in/ # 系統功能：spec、plan、research、data-model、contracts、quickstart、tasks
specs/002-ui-ux-design/      # 介面與使用體驗：spec、plan、research、data-model、ui-contract、quickstart、tasks
docs/requirements.md         # 課程需求摘要
```

## 開發流程

- 規格先行：修改需求或行為前，先更新所屬 feature（`specs/001-classroom-buzz-in/` 或 `specs/002-ui-ux-design/`）的 spec、contract、data model 與 tasks。
- Diagram First：程式結構或互動流程與 `diagrams/*.puml` 不一致時，在同一個 PR 更新圖表並重新產生 PNG：
  `java -jar plantuml.jar -charset UTF-8 -tpng diagrams/*.puml`
- 不直接修改 `main`；每個 PR 聚焦單一子功能或單一文件變更，連結對應的 issue 與任務。
- 專案原則見 [`.specify/memory/constitution.md`](.specify/memory/constitution.md)，PR 審查規則見 [`AGENTS.md`](AGENTS.md)。
