# Research: 介面與使用體驗設計（002）

本文件記錄 `/speckit-plan` Phase 0 的技術決定。Technical Context 沒有留下 NEEDS CLARIFICATION；
以下每一項都依「Decision／Rationale／Alternatives considered」記錄。編號 U-D1 起，避免與 001 research 的 D1–D14 混淆。

## U-D1 樣式技術：Tailwind CSS v4＋設計 token，不引入元件庫

- **Decision**: 採用 Tailwind CSS v4（`tailwindcss`＋`@tailwindcss/vite`，皆為 devDependency；4.3.x 的 peer 依賴已涵蓋 Vite 8）。
  顏色、字型與間距先以原始 CSS 變數 `--ui-*` 定義在 `frontend/src/styles/tokens.css`（淺色為預設、深色在 media query 內覆寫），
  再於 `frontend/src/styles/app.css` 以 `@theme inline` 對應為 Tailwind 的主題值（`--ui-surface` → `bg-surface`、`text-surface` 等）。
  元件只使用這些主題 utility，不寫任意色碼（`bg-[#...]`）。`app.css` 由 `main.tsx` 匯入一次。
- **Rationale**: 依使用者決定採用 Tailwind：樣式寫在元件旁、一致的間距與字級尺度、建置時只輸出用到的 class，產物小。
  Tailwind 是建置期工具而非元件庫，不改變 DOM 結構、文字與可存取名稱，與 FR-017、spec Assumptions「不引入大型介面元件庫」相容；
  執行期不新增依賴，符合 constitution VII（理由記錄於 plan Constitution Check）。
  token 仍集中在一個檔案，淺色／深色只換一組值（U-D3），對比也能自動檢查（U-D9）。
- **Alternatives considered**:
  - 原生 CSS＋token（原方案）：依賴最少，但需自行維護一套間距、字級與響應式工具類別；使用者選擇 Tailwind。
  - shadcn/ui、MUI 等元件庫：會改寫既有元件的 DOM 與可存取名稱，違反 FR-017。
  - Tailwind v3＋`tailwind.config.js`：v4 以 CSS 內的 `@theme` 設定，少一個設定檔且與 Vite 外掛整合較簡單。

## U-D2 標記調整原則：只加 className 與 data 屬性，不改文字與結構

- **Decision**: 樣式以 Tailwind utility 寫在既有元素的 `className` 上；狀態以 data 屬性表示
  （例如 `data-phase="IN_PROGRESS"`、`data-step="current"`、`data-received="true"`），
  並以 Tailwind 的 data 變體套用樣式（例如 `data-[step=upcoming]:border-dashed`）。
  重複出現的組合（卡片、按鈕、輸入欄、狀態標示）收斂在 `components/ui/` 的展示元件或 `app.css` 的 `@layer components` 中，避免各處抄寫。
  不改動既有文字、`role`、`aria-*`、`data-testid`、標籤結構與元素順序以外的 DOM（FR-017；老師端區塊順序調整見 U-D6）。
- **Rationale**: 001 的測試以角色、標籤、可存取名稱與 testid 定位元素；只加屬性、不改文字與結構，可確保 SC-006。
  data 屬性是狀態的唯一來源，樣式與測試都看同一個值。
- **Alternatives considered**: 以條件拼接 className 表示狀態（例如 `phase === 'ENDED' ? 'bg-…' : …`）：狀態散在字串裡，測試無法直接斷言。

## U-D3 淺色／深色：預設跟隨 `prefers-color-scheme`，可手動切換

- **Decision**: `:root` 設 `color-scheme: light dark`，`tokens.css` 的淺色 `--ui-*` 為預設值，
  `@media (prefers-color-scheme: dark)` 內覆寫同名變數。因為 Tailwind 主題值引用這些變數，`bg-surface` 等 utility 會自動跟著切換，
  元件不需要另寫 `dark:` 變體（Tailwind v4 的 `dark:` 預設也是依 `prefers-color-scheme`，只在個別例外時使用）。`index.html` 加兩個 `<meta name="theme-color">`（分別帶 media 條件）。
  手動切換（FR-022，使用者後續要求）：`<html data-theme="light|dark">` 覆寫系統設定；使用者尚未切換過時沒有此屬性，由系統設定決定。切換按鈕只在淺色與深色之間切換，不提供「跟隨系統」選項（使用者要求，參考單一太陽／月亮圖示按鈕的設計）。
  `tokens.css` 的深色區塊選擇器為 `@media (prefers-color-scheme: dark) { :root:not([data-theme='light']) {…} }`，
  另有內容完全相同的 `:root[data-theme='dark'] {…}`；兩個深色區塊必須一致，由 `design-tokens.test.ts` 檢查。
  選擇存在 `localStorage`（`buzz-in.theme`），`index.html` 以內嵌腳本在樣式載入前套用，避免閃現。
- **Rationale**: 預設仍依系統設定；`color-scheme` 讓捲軸、表單控制項的原生外觀也跟著切換。
  `<select>` 的背景與文字顏色明確指定，避免 Windows 深色模式下原生下拉選單出現白底白字。
  手動切換的實際需求：老師電腦為深色設定時，投影可能偏暗，需要能改用淺色（US2 情境 4）。
- **Alternatives considered**:
  - 只依系統設定（原方案）：使用者要求能在畫面上切換。
  - CSS `light-dark()` 函式：可避免重複深色區塊，但只適用顏色值（陰影等仍需另外處理），且會改變對比測試的解析方式；以「重複＋測試保證一致」取代。
  - 存到伺服器：配色是個人瀏覽偏好，不是活動資料，存到伺服器會改變 API（違反 FR-017）。

## U-D4 字型：打包進前端的英文字型＋思源黑體，不從網路載入

- **Decision**: 以 `@fontsource-variable/*`（devDependency，OFL 授權）把字型檔打包進前端，由 `main.tsx` 匯入：
  - 內文：`DM Sans Variable`（英文與數字）＋`Noto Sans TC Variable`（思源黑體，中文）。
  - 標題（`h1`–`h3`）：`Space Grotesk Variable`＋思源黑體（`--ui-font-heading`）。
  - 後備：`Noto Sans TC`、`Microsoft JhengHei`、`PingFang TC`、`system-ui`。
  - 活動代碼仍用等寬字型堆疊（`ui-monospace, "Cascadia Mono", Consolas, monospace`），數字欄位 `tabular-nums`。
- **Rationale**:
  - 原方案只寫字型名稱、不載入；Windows 沒有思源黑體，實際顯示為微軟正黑體，只有兩種字重，和英文字型搭配顯得鬆散。依使用者要求「有氣質一點」，改為打包。
  - 字型檔隨前端一起由本機伺服器提供，離線可用，仍符合「不從網路載入」與 constitution VII。
  - 思源黑體被切成約 100 個 `unicode-range` 片段，瀏覽器只下載畫面上用到的字。
  - 英文字型排在前面，英數字由 DM Sans／Space Grotesk 顯示，中文交給思源黑體；兩者都是低筆畫對比的無襯線字，字重範圍完整。
  - 活動代碼的字元集已排除 `I`、`O`、`0`、`1`（`backend/src/domain/access.ts` 的 `CODE_ALPHABET`），配合等寬字型與字距，可滿足 US2 情境 1「不會看錯」。
- **Alternatives considered**:
  - 只用系統字型（原方案）：沒有依賴，但各平台外觀不一致，Windows 上缺乏字重。
  - Google Fonts 線上載入：離線時失效。
  - 思源宋體作為標題：較典雅，但與幾何無襯線英文的風格對比強；使用者選擇全黑體。

## U-D5 色彩與狀態標示：單一色系

- **Decision**: 中性灰（zinc）＋一個主色靛藍（indigo）；淺色與深色使用同一個色相，只調整明度。紅色只用於錯誤。不使用漸層、背景光暈。
  - 中性色：`canvas`（頁面底）、`surface`（卡片與輸入欄）、`ink`／`ink-muted`（文字）、`line`（輸入欄外框，3:1）、`line-subtle`（卡片、表格與標籤的裝飾線）、`shadow-card`（只給目前步驟與固定的活動資訊）。
  - 主色：淺色 `#4f46e5`（白字）、深色 `#818cf8`（深字）；主要按鈕為實心主色。
  - 階段（FR-002，以填色方式＋文字區分）：尚未開始＝中性灰淡底、進行中＝主色實心（最醒目）、已結束＝主色淡底。
  - 訊息：成功＝主色淡底、錯誤＝紅色淡底、提醒＝中性灰底、處理中＝中性灰底＋主色字；均為左側色條。
  - **後續修正（使用者要求）**：色條全部移除：錯誤、操作進度與完成改為右下角同寬的浮動訊息（白底、細框線、錯誤為紅字，FR-024）；其餘狀態說明與載入中改為一行小字。
  - 已收到＝主色實心標籤，尚未送出＝中性外框標籤；搶答結果的勝者列＝主色淡底。
  - 題號、作答組數等大量小標籤共用 `.chip-list`：細框、透明底、等寬欄位網格。
  - 停用的按鈕為實線淡底（虛線只代表「尚未到的步驟」）。
  - 階段標示的顏色寫在 `app.css` 的 `.phase-badge[data-phase=…]`：Tailwind 的 `data-[phase=IN_PROGRESS]` 會把底線轉成空白而比對不到（曾導致「進行中」「尚未開始」沒有顏色），由 `tests/tailwind-classes.test.ts` 防止再犯。
  所有文字／背景組合須通過 U-D9 的對比檢查。
- **Rationale**: 使用者要求擇一色系、風格統一、畫面簡潔。前一版淺色為靛→紫漸層、深色為青→紫漸層，兩種模式像兩套設計；狀態色又有灰、綠、靛、紅、琥珀五種，畫面零碎。改為單一色系後，同一種意義在兩種配色下長相一致，畫面焦點集中在主色（進行中、主要按鈕、目前步驟）。以無頭 Chrome 截圖逐畫面檢查淺色、深色與 390px 寬度。
- **Alternatives considered**:
  - 保留綠色表示「進行中／已收到」：語意直覺，但與單一色系衝突；改以主色實心（最醒目）表示。
  - 提醒維持琥珀色：會讓一般說明文字看起來像警告；改為中性灰。

## U-D6 老師端版面與流程引導

- **Decision**:
  - 老師端依 FR-009 排序為：活動資訊與階段 → 匯入題目 → 階段控制 → 作答狀況 → 匯出結果。
    目前程式中「階段控制」在「匯入題目」之前，只調整 JSX 順序，不改任何元件內容。
  - 以純函式 `currentStep(phase, questionCount)` 算出目前該做的步驟（無題目→匯入；有題目且未開始→開始；
    進行中→結束；已結束→匯出），結果以 `data-step="current|upcoming|done"` 標在各區塊上，CSS 依此調整區塊外觀：`current` 主色粗左框線＋陰影、`done` 一般外框、`upcoming` 虛線外框、無陰影、`canvas` 底色。以區塊外框、陰影與底色區分，不得用 `opacity`、`filter` 或改變文字顏色降低強度（透明度會連文字、錯誤訊息與焦點外框一起淡化，使實際對比低於 FR-014，而 T004 只檢查原始 token）（PR #58 審查）。
    函式不呼叫 API、不改資料，只是由既有狀態推導（FR-017）。
  - 活動資訊區以大字顯示活動代碼與階段：`font-size: clamp(2.5rem, 6vw, 5rem)`，在 1920×1080 下為上限 80px，
    對照「8 公尺外可讀」約需 7cm 以上字高的經驗值，是否足夠取決於投影尺寸（SC-002；以 quickstart Q2 實測驗證）。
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
  SC-007 也能以自動化測試檢查（斷言畫面文字不含組別、答案或順位）。只是畫面切換，不呼叫 API（FR-017）。
- **影響 001 測試**: `frontend/tests/teacher-monitor.test.tsx` 中以 `IN_PROGRESS` 渲染並檢查表格的測試，
  須在斷言前加上「點擊顯示作答狀況」一步；斷言內容不變。001 quickstart V9 的手動步驟同樣加上「先展開作答狀況」。
  spec SC-006 已註明此例外。
- **Alternatives considered**:
  - 用 CSS `display:none` 收起：元素仍在 DOM，SC-007 難以證明，也可能被輔助科技或複製貼上取得。
  - 另開「投影模式」畫面：等於新增畫面，clarify 時已排除（選項 D）。

## U-D8 版面細節的通用規則（Web Interface Guidelines）

- **Decision**: 下列規則寫進 `app.css` 的 `@layer base`／`@layer components`，於 `/speckit-implement` 後以 web-design-guidelines 審查一次。
  Tailwind 的 Preflight 會清除瀏覽器預設樣式（標題字級、清單符號、表格框線等），因此標題層次、清單與表格須在 `@layer base` 重新定義：
  - `:focus-visible` 一律有 3px 主色外框與 2px 間距；不使用沒有替代樣式的 `outline: none`（FR-013）。
  - 按鈕、輸入欄、下拉選單最小高度 44px，`touch-action: manipulation`（FR-011、FR-021）。
  - flex／grid 子元素加 `min-width: 0`；長文字（答案、連結、錯誤訊息）`overflow-wrap: anywhere`（Edge Cases）。
  - 表格外包 `.table-scroll`（`overflow-x: auto`），清單過長時在區塊內捲動（FR-010）。
  - 只用 `transition-colors` 做短轉場，並加 `motion-reduce:transition-none`；不使用 `transition-all`。
  - viewport 不加 `user-scalable=no`，確保瀏覽器 200% 縮放可用（Edge Cases）。
- **Rationale**: 這些是 FR-010～FR-015 與 Edge Cases 的直接做法，集中在基礎樣式即可全站套用。
- **Alternatives considered**: 逐元件個別處理：容易漏掉，也違反 FR-001 的一致性。

## U-D9 驗證方式

- **Decision**:
  1. **001 回歸**：前端、後端全部既有測試照常執行（SC-006）。
  2. **對比自動檢查**：新增單元測試 `frontend/tests/design-tokens.test.ts`，讀取 `src/styles/tokens.css` 的淺色與深色 `--ui-*` 值，
     依 WCAG 2.x 相對亮度公式計算各「文字／背景」與「圖形／背景」組合，斷言 ≥ 4.5:1 或 ≥ 3:1（FR-014、FR-016、SC-005）。
  3. **結構性無障礙檢查**：新增 devDependency `axe-core`，在 jsdom 中對首頁、老師端、學生端各狀態執行 axe，
     斷言沒有 `serious`／`critical` 等級問題（SC-005）。jsdom 無法計算實際顏色，color-contrast 規則改由第 2 點負責。
  4. **新行為測試**：`currentStep` 單元測試；老師端區塊排序與 `data-step` 測試（`teacher-flow.test.tsx`）；四個狀態元件的文字、角色與 data 屬性測試（`ui-status.test.tsx`）；作答狀況收起／展開／結束後自動展開／收起時畫面不含他組資訊（SC-007）的元件測試。
  5. **人工驗證**：依本功能 `quickstart.md` 的 Q1–Q9（第一次使用者計時、投影可讀、投影不洩漏、360px、2 秒辨識、深色模式、鍵盤操作、長內容、001 回歸）。

  SC-005 由三者合起來滿足：第 2 點（兩種配色的對比）、第 3 點（結構性檢查，jsdom 不套用配色）、quickstart Q6（真瀏覽器中兩種配色各跑一次 Lighthouse 或 axe DevTools）。
- **Rationale**: 對比與結構可以自動化且可重複；可讀性、上手時間與實機外觀只能人工驗證，分開處理。
- **Alternatives considered**:
  - Playwright＋axe 的真瀏覽器檢查：較完整，但 001 T074 E2E 仍為選做，為此新增整套瀏覽器測試環境不符 VII；列為人工步驟。
  - 視覺回歸截圖測試：需要基準圖管理，本專案時程內不划算。

## U-D10 檔案與元件的組織（對應 ui-class 圖）

- **Decision**: `ui-class.puml` 的四種狀態標示各對應一個小型展示元件（第五種 `ResultRow` 只是結果清單 `<li>` 上的 data 屬性，不另建元件），放在 `frontend/src/components/ui/`：
  `PhaseBadge`、`FeedbackMessage`、`ReceivedBadge`、`EmptyState`。它們只負責輸出既有的元素與屬性
  （例如 `FeedbackMessage kind="error"` 輸出 `<p role="alert" data-kind="error">`），文字由呼叫端照舊傳入。
  樣式檔只有兩個：`tokens.css`（`--ui-*` 原始值與深色覆寫）與 `app.css`（`@import "tailwindcss"`、`@theme inline` 對應、
  `@layer base` 元素基礎樣式、`@layer components` 的少量共用組合）。版面與狀態樣式以 utility 寫在元件上。
- **Rationale**: 讓 Diagram First 的對應一目了然（plan「元件對應表」），也讓訊息與狀態樣式只有一個實作（FR-001、FR-003）。
- **Alternatives considered**: 不抽元件、直接在每個 `<p role="alert">` 加 className：重複且容易不一致。

## U-D11 互動動畫與 TypeUI 準則的取捨（FR-023，使用者後續要求）

- **來源**：使用者提供的一組元件／動畫提示詞與 TypeUI UI Foundations 準則。準則本身要求「先診斷、只修確認的問題、沿用既有 token」，與 FR-017 一致；動畫提示詞與原本的「不做動畫」衝突，經使用者決定只開放四種（spec Clarifications、FR-023）。
- **Decision（動畫）**：全部以 CSS 實作，不新增動畫函式庫：
  1. 作答狀況展開：內容外層以 `grid-template-rows: 0fr → 1fr` 的 200ms keyframe 由上而下展開，切換按鈕的箭頭旋轉 180°。收起**不做動畫**、立即移除內容，維持 FR-020／SC-007「收起後不在 DOM」。
  2. 焦點框：`:focus-visible` 當下就是完整的 3px 外框（不淡入），只有 `outline-offset` 由 5px 收斂到 2px（200ms）。
  3. 配色圖示：太陽與月亮疊在同一位置，以 `opacity`（150ms）交替；按鈕尺寸不變。
  4. 按下：`:active` 有靜態的按下樣式（次要按鈕淡主色底、主要按鈕內陰影），並 `scale(0.98)`（100ms）；只動 `transform`，版面不跳動。
  - 全站 `@media (prefers-reduced-motion: reduce)` 關閉所有 `animation` 與 `transition`。
  - 由測試讀取 `app.css` 與元件的 className，確保所有時間 ≤ 200ms、沒有 `transition: all`、減少動態效果的區塊存在。
- **Decision（準則，診斷後確認的問題）**：
  - Action feedback：按鈕原本沒有按下回饋 → 加入上述靜態按下樣式。
  - Base surface：上一版每張卡片都有陰影，層次變平 → 一般卡片只留細框，陰影只保留給「目前步驟」與固定在頂端的活動資訊。
  - Status signals：「目前步驟」原本只靠框線顏色與粗細 → 加上文字標籤「下一步」（FR-009）。
  - 已符合、不改：Tabular numbers、Focus visibility（3px、3:1 以上）、Button targets（44px）、Accent borders、Headings（`text-wrap: balance`）。
- **Rejected**：數字滾動（作答組數跳動會分散注意力、投影不宜）、卡片懸停陰影（卡片不可點，會誤導）、彈跳與 spring 效果（FR-019）、Tables 範本的搜尋／分頁／刪除與「儲存格不換行」（新功能，且與長答案須換行的 Edge Case 衝突）、Copy confirm（新增複製功能，超出 FR-017）。

## U-D12 學生端題號清單只在等待時顯示於畫面（使用者後續要求）

- **Decision**: 學生端的題號清單（「第 N 題：M 格」）在「尚未開始」時照常顯示；開始後只在畫面上隱藏（外層加 `sr-only`），清單仍留在 DOM。原本在頁尾的「本組已送出 X / Y 題」移到搶答表單之前，同時提供總題數。
- **Rationale**: 開始後「選擇題號」下拉選單已列出所有題號，選題後也會顯示該題的格數；50 個標籤只是重複資訊，把作答表單推到很下面（手機上尤其明顯）。等待時這份清單是學生唯一能預先看到題目數量與格數的地方，且 001 V16 要求匯入後即時出現，所以保留。
- **為何只在畫面上隱藏**：001 V16 的重連檢查在進行中仍以清單內容確認與伺服器一致；保留在 DOM 可讓 001 測試與螢幕閱讀器的行為完全不變（FR-017），也不改變任何資料。
- **Alternatives considered**: 收成可點開的一行（多一次點擊）；把格數寫進下拉選項（會改變既有選項文字與 001 測試）。

## U-D13 依階段顯示、圖表化結果與首頁分頁（使用者後續要求）

- **老師端只顯示當下會用到的區塊**（取代 U-D6 的步驟強弱與 U-D11 的「下一步」標籤）：`visibleSteps(phase)` 決定顯示哪些區塊；進行中沒有匯出、已結束沒有匯入與階段控制。按鈕原本的停用邏輯不變；不顯示的區塊本來在該階段就無法操作。
- **作答狀況直條圖**（dataviz 規則：單一系列主色、條寬上限 24px、頂端 4px 圓角、條間 2px、細基線、文字用一般文字色、滑鼠提示）：每題一根，高度＝作答組數／組數；軸只標第 1、每 5 題與最後一題且不換行。下方的提交表格即資料的表格檢視。清單文字（「第 N 題：M 組」）保留在每個項目中，只在畫面上隱藏。
- **搶答結果**：先放「各組搶答成功題數」橫條圖（成功題數多到少、無人作答題數），再放題號格子（只顯示題號與組別）；點選格子才在下方顯示完整答案，再點一次收起。避免長答案把網格撐得參差不齊。結束後結果放在作答明細之前。
- **學生端**：結束後不顯示作答表單（內容與「本組的答案與順位」重複）；「本組的答案與順位」獨立成最上方的區塊，以表格式排列（仍是清單，每列文字不變）；「每題搶答成功」同樣點選才看答案；「搶答已結束，僅提供結果檢視。」只留給螢幕閱讀器。
- **首頁**：「我是學生／我是老師」分段切換＋老師的「建立新活動／重新登入」分頁（WAI-ARIA tabs，方向鍵切換）。未選取的面板 `inert` 並隱藏，仍留在 DOM，輸入內容在切換間保留；表單的 h2 由分頁取代，只留給螢幕閱讀器。
- **001 測試的調整**：見 spec SC-006 的例外清單；每處都只把「按鈕停用／鎖定表單」改為「不顯示」，保護的行為（結束前不能匯出、結束後不能重新開啟或作答）不變。
- **後續修正（同日）**：搶答結果改為**下拉選單選題查看**（選項寫出搶到的組別，下方顯示該題組別與完整答案），取代題號格子；逐題清單只留給螢幕閱讀器（文字不變）。學生端「本組」只以顏色區分，不另加文字以免換行；移除「每題搶答成功」小標。老師端拆成獨立區塊：搶答結果（結束後）、作答狀況（作答組數圖）、作答明細（篩選、排序、表格；進行中同樣預設收起，切換按鈕的 `aria-controls` 指向兩個區塊）。頁面標題「老師端」「學生端」只留給螢幕閱讀器。老師端階段標示與標籤之間加間距。
- **再修正**：「各組搶答成功題數」改用與「各題作答組數」相同的直條圖（每組一根，含 0 題的組）；選題查看結果移到「作答狀況」區塊、各題作答組數圖的下方（同屬每一題的資訊），「搶答結果」區塊只放各組的成績；答案區塊不加左側色條。
- **用詞與焦點框**：「組數」改為「組別數量」；老師重新登入的欄位畫面上為「活動代碼」「活動密碼」，前面的「重新登入」只給螢幕閱讀器（三份表單都在 DOM 中，需與學生的「活動代碼」區分）；焦點框改為 2px，收斂距離 3px→2px。
- **再修正（同日）**：開啟／結束搶答按鈕移到活動資訊卡片內（寬螢幕時固定在頂端，隨時按得到；`PhaseControl variant="inline"`，標題只留給螢幕閱讀器）；原「作答明細」改名「搶答結果」，答案欄只在畫面上隱藏（001 測試仍比對該欄；要看答案以選題查看）；原結束後的「搶答結果」區塊改名「各組成績」；收起時不再顯示「搶答進行中，作答狀況已隱藏。」，只有切換按鈕。作答狀況經使用者確認維持預設收起（001 FR-021，PR #53 的 P0）。

## 等寬數字（使用者回報小題號寬度不一）

- **發現**：內附的 DM Sans 沒有 tabular 字形，`tabular-nums` 無效（實測 40px 時「(1)」42.3px、「(2)」52.9px）；Space Grotesk 支援（三者皆 55.0px）。
- **決定**：需要對齊的數字（小題號、圖表軸標籤與提示、題號清單、表格的題號／組別／排名、`.tabular-nums`）改用 Inter 的等寬數字（token `--ui-font-num`，`@fontsource-variable/inter` 打包、離線可用）；答案等一般文字仍用 DM Sans，中文由 Noto Sans TC 顯示。
- **替代方案**：先試 Space Grotesk（標題字型，有等寬數字），使用者認為字形不好看；比較 Inter、Manrope、IBM Plex Sans、Roboto 後使用者選 Inter。DM Sans 的 Google 新版同樣沒有等寬數字。
