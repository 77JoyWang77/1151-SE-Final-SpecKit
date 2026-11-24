# Research: 介面與使用體驗設計（002）

本文件記錄 `/speckit-plan` Phase 0 的技術決定。Technical Context 沒有留下 NEEDS CLARIFICATION；
以下每一項都依「Decision／Rationale／Alternatives considered」記錄。編號 U-D1 起，避免與 001 research 的 D1–D14 混淆。

## U-D1 樣式技術：純 CSS＋設計 token，不引入元件庫或 CSS 框架

- **Decision**: 以原生 CSS 撰寫；所有顏色、字級、間距、圓角與陰影定義為 `:root` 上的 CSS 自訂屬性（design token），
  元件只引用 token。樣式檔放在 `frontend/src/styles/`，由 `main.tsx` 匯入一次（Vite 原生支援 CSS 匯入，不需新套件）。
- **Rationale**: constitution VII（本機優先、簡單）與 spec Assumptions 要求不引入大型元件庫；本系統只有 3 個畫面、
  約 10 個元件，純 CSS 足夠。token 讓淺色／深色只需替換一組值（U-D3），也讓對比可自動檢查（U-D9）。
- **Alternatives considered**:
  - shadcn/ui、MUI 等元件庫：會改寫既有元件的 DOM 與可存取名稱，違反 FR-017，並增加依賴。
  - Tailwind CSS：需新增建置設定與大量 className，標記變更範圍大，效益不及成本。
  - CSS Modules／CSS-in-JS：本功能的樣式幾乎都是全站共用，不需要元件層級的隔離。

## U-D2 標記調整原則：盡量用語意元素與 data 屬性，className 為輔

- **Decision**: 先以元素選擇器（`main`、`section`、`h1`–`h3`、`label`、`input`、`select`、`button`、`table`、`dl`）
  建立基礎樣式；狀態以 data 屬性表示（例如 `data-phase="IN_PROGRESS"`、`data-step="current"`、
  `data-received="true"`），版面用途才加少量 className（例如 `card`、`table-scroll`）。
  不改動既有文字、`role`、`aria-*`、`data-testid` 與標籤結構（FR-017）。
- **Rationale**: 001 的測試以角色、標籤、可存取名稱與 testid 定位元素；只加屬性、不改文字與結構，
  可確保 SC-006。data 屬性同時是狀態的唯一來源，CSS 與測試都看同一個值。
- **Alternatives considered**: 全面改用 BEM className：需修改所有元件標記，diff 大且容易誤改可存取名稱。

## U-D3 淺色／深色：`prefers-color-scheme` 自動切換

- **Decision**: `:root` 設 `color-scheme: light dark`，淺色 token 為預設值，
  `@media (prefers-color-scheme: dark)` 內覆寫同名 token。`index.html` 加兩個 `<meta name="theme-color">`（分別帶 media 條件）。
  不提供手動切換（FR-016）。
- **Rationale**: 符合 clarify 的決定（依系統設定自動切換）；`color-scheme` 讓捲軸、表單控制項的原生外觀也跟著切換。
  `<select>` 的背景與文字顏色明確指定，避免 Windows 深色模式下原生下拉選單出現白底白字。
- **Alternatives considered**: 以 class 切換主題並存在 localStorage：需要新增操作，違反 FR-016／FR-017。

## U-D4 字型：系統內建的繁體中文字型，不從網路載入

- **Decision**: `font-family: "Noto Sans TC", "Microsoft JhengHei", "PingFang TC", "Heiti TC", system-ui, sans-serif`；
  活動代碼另用等寬字型堆疊（`ui-monospace, "Cascadia Mono", Consolas, monospace`），數字欄位加 `font-variant-numeric: tabular-nums`。
- **Rationale**: 系統須在單機、可能離線的教室環境運作（constitution VII）；Windows、macOS 都內建上列字型之一，
  不會缺字（FR-006）。活動代碼的字元集已排除 `I`、`O`、`0`、`1`（`backend/src/domain/access.ts` 的 `CODE_ALPHABET`），
  再配合等寬字型與字距，可滿足 US2 情境 1「不會看錯」。
- **Alternatives considered**: Google Fonts 載入 Noto Sans TC：離線時失效，且中文字型檔大、首次載入慢。

## U-D5 色彩與狀態標示

- **Decision**: 中性色（背景、文字、邊框）＋一個主色（主要按鈕與焦點框）＋狀態色。
  - 階段：尚未開始＝灰（slate）、進行中＝綠、已結束＝靛藍；標籤一律「色點＋文字」，色點以 CSS `::before` 繪製。
  - 訊息：成功＝綠、錯誤＝紅、提醒＝琥珀、處理中＝主色；均為「淡色底＋深色字＋左側色條」。
  - 已收到＝綠色實心標籤，尚未送出＝灰色外框標籤。
  深色模式使用同色相、提高亮度的版本。所有文字／背景組合須通過 U-D9 的對比檢查。
- **Rationale**: FR-002 要求文字與顏色並用、三種階段明顯可分；選擇色相差距大的三色，色覺差異者仍可靠文字辨識。
  色點用 `::before` 產生，`textContent` 與可存取名稱不變（`data-testid="phase"` 的 `textContent` 仍是「進行中」），
  符合 FR-017 與 001 既有測試。
- **Alternatives considered**: 以圖示字型或 SVG 圖示表示狀態：需新增資源或依賴，且可能改變可存取名稱。

## U-D6 老師端版面與流程引導

- **Decision**:
  - 老師端依 FR-009 排序為：活動資訊與階段 → 匯入題目 → 階段控制 → 作答狀況 → 匯出結果。
    目前程式中「階段控制」在「匯入題目」之前，只調整 JSX 順序，不改任何元件內容。
  - 以純函式 `currentStep(phase, questionCount)` 算出目前該做的步驟（無題目→匯入；有題目且未開始→開始；
    進行中→結束；已結束→匯出），結果以 `data-step="current|upcoming|done"` 標在各區塊上，CSS 依此調整視覺強度。
    函式不呼叫 API、不改資料，只是由既有狀態推導（FR-017）。
  - 活動資訊區以大字顯示活動代碼與階段：`font-size: clamp(2.5rem, 6vw, 5rem)`，在 1920×1080 下約 115px 高，
    依「8 公尺外可讀」約需 7cm 以上字高的經驗值保有餘裕（SC-002；以 quickstart Q2 實測驗證）。
  - 版面行動優先：單欄、`max-width: 72rem` 置中；寬螢幕（≥ 64rem）時活動資訊區固定在頂端（`position: sticky`），
    投影時捲動也看得到代碼與階段。
- **Rationale**: 引導與排序只靠既有狀態與 CSS，不新增操作；sticky 資訊區直接服務投影情境。
- **Alternatives considered**: 兩欄式儀表板：360px 寬度需另一套排版，且投影時資訊分散。

## U-D7 作答狀況預設收起（FR-020、SC-007）

- **Decision**: `SubmissionMonitor` 新增元件內的 `revealed` 狀態（`useState(false)`，不保存）。
  `phase === 'IN_PROGRESS' && !revealed` 時，**不渲染**作答組數、篩選、排序與提交表格，只顯示說明
  「搶答進行中，作答狀況已隱藏。」與按鈕「顯示作答狀況」（`aria-expanded="false"`、`aria-controls` 指向內容區）；
  展開後按鈕文字為「隱藏作答狀況」。`NOT_STARTED` 時沒有提交，照常顯示空狀態；`ENDED` 一律顯示（自動展開）。
- **Rationale**: 從 DOM 移除而非以 CSS 隱藏，投影、螢幕閱讀器與瀏覽器尋找功能都找不到他組資訊，
  SC-007 也能以自動化測試檢查（斷言畫面文字不含組別、答案或名次）。只是畫面切換，不呼叫 API（FR-017）。
- **影響 001 測試**: `frontend/tests/teacher-monitor.test.tsx` 中以 `IN_PROGRESS` 渲染並檢查表格的測試，
  須在斷言前加上「點擊顯示作答狀況」一步；斷言內容不變。001 quickstart V9 的手動步驟同樣加上「先展開作答狀況」。
  spec SC-006 已註明此例外。
- **Alternatives considered**:
  - 用 CSS `display:none` 收起：元素仍在 DOM，SC-007 難以證明，也可能被輔助科技或複製貼上取得。
  - 另開「投影模式」畫面：等於新增畫面，clarify 時已排除（選項 D）。

## U-D8 版面細節的通用規則（Web Interface Guidelines）

- **Decision**: 下列規則寫進基礎樣式，於 `/speckit-implement` 後以 web-design-guidelines 審查一次：
  - `:focus-visible` 一律有 3px 主色外框與 2px 間距；不使用沒有替代樣式的 `outline: none`（FR-013）。
  - 按鈕、輸入欄、下拉選單最小高度 44px，`touch-action: manipulation`（FR-011、FR-021）。
  - flex／grid 子元素加 `min-width: 0`；長文字（答案、連結、錯誤訊息）`overflow-wrap: anywhere`（Edge Cases）。
  - 表格外包 `.table-scroll`（`overflow-x: auto`），清單過長時在區塊內捲動（FR-010）。
  - 只對 `color`、`background-color`、`border-color` 做短轉場；`prefers-reduced-motion: reduce` 時全部取消；不使用 `transition: all`。
  - viewport 不加 `user-scalable=no`，確保瀏覽器 200% 縮放可用（Edge Cases）。
- **Rationale**: 這些是 FR-010～FR-015 與 Edge Cases 的直接做法，集中在基礎樣式即可全站套用。
- **Alternatives considered**: 逐元件個別處理：容易漏掉，也違反 FR-001 的一致性。

## U-D9 驗證方式

- **Decision**:
  1. **001 回歸**：前端、後端全部既有測試照常執行（SC-006）。
  2. **對比自動檢查**：新增單元測試 `frontend/tests/design-tokens.test.ts`，讀取 `src/styles/tokens.css` 的淺色與深色 token，
     依 WCAG 2.x 相對亮度公式計算各「文字／背景」與「圖形／背景」組合，斷言 ≥ 4.5:1 或 ≥ 3:1（FR-014、FR-016、SC-005）。
  3. **結構性無障礙檢查**：新增 devDependency `axe-core`，在 jsdom 中對首頁、老師端、學生端各狀態執行 axe，
     斷言沒有 `serious`／`critical` 等級問題（SC-005）。jsdom 無法計算實際顏色，color-contrast 規則改由第 2 點負責。
  4. **新行為測試**：`currentStep` 單元測試；作答狀況收起／展開／結束後自動展開／收起時畫面不含他組資訊（SC-007）的元件測試。
  5. **人工驗證**：依本功能 `quickstart.md` 的 Q1–Q7（第一次使用者計時、投影可讀、360px、深色模式、鍵盤操作、瀏覽器內的 axe 檢查）。
- **Rationale**: 對比與結構可以自動化且可重複；可讀性、上手時間與實機外觀只能人工驗證，分開處理。
- **Alternatives considered**:
  - Playwright＋axe 的真瀏覽器檢查：較完整，但 001 T074 E2E 仍為選做，為此新增整套瀏覽器測試環境不符 VII；列為人工步驟。
  - 視覺回歸截圖測試：需要基準圖管理，本專案時程內不划算。

## U-D10 檔案與元件的組織（對應 ui-class 圖）

- **Decision**: `ui-class.puml` 的四種狀態標示各對應一個小型展示元件，放在 `frontend/src/components/ui/`：
  `PhaseBadge`、`FeedbackMessage`、`ReceivedBadge`、`EmptyState`。它們只負責輸出既有的元素與屬性
  （例如 `FeedbackMessage kind="error"` 輸出 `<p role="alert" data-kind="error">`），文字由呼叫端照舊傳入。
  樣式檔：`tokens.css`（token 與深色覆寫）、`base.css`（元素基礎樣式）、`layout.css`（頁面版面、卡片、步驟強弱）、
  `status.css`（四種狀態標示）。
- **Rationale**: 讓 Diagram First 的對應一目了然（plan「元件對應表」），也讓訊息與狀態樣式只有一個實作（FR-001、FR-003）。
- **Alternatives considered**: 不抽元件、直接在每個 `<p role="alert">` 加 className：重複且容易不一致。
