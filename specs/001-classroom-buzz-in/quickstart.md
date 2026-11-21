# Quickstart：驗證指南

**Feature**: `001-classroom-buzz-in` | **Date**: 2026-11-21

本文件說明如何準備環境，並以可執行的情境證明系統運作正確。指令中的 `npm run ...` 於實作階段建立；
API 與資料細節請參閱 [contracts/openapi.yaml](contracts/openapi.yaml)、[contracts/sse-events.md](contracts/sse-events.md)、[data-model.md](data-model.md)，此處不重複。

## 前置條件

| 項目 | 說明 |
| --- | --- |
| Node.js 24 與 npm | 本機已安裝 v24.11.0 |
| Java | 用於轉換 PlantUML（constitution Principle I） |
| `plantuml.jar` | 自行下載，**不納入版控**（已在 `.gitignore`） |
| Google Cloud 專案 | 啟用 **Google Sheets API** |
| Service account 金鑰 | 見下節，**絕不可 commit** |
| 兩份課程範本的副本 | 單題範本、題組＋單題範本，各複製到自己的 Google 雲端硬碟 |

## 設定 Google 授權（對應 issue #9）

1. 在 Google Cloud Console 建立專案並啟用 Google Sheets API。
2. 建立 service account，並下載金鑰 JSON 到**專案目錄以外**或已被忽略的路徑（例如 `.secrets/`）。
3. 把兩份範本副本以「編輯者」身分分享給該 service account 的 email。
4. 複製 `.env.example` 為 `.env`，填入 `GOOGLE_APPLICATION_CREDENTIALS`（金鑰檔路徑）。`.env` 已被忽略。
5. 執行冒煙測試腳本，確認能**讀取**並**寫入**範本副本的作答儲存格。

> 驗收：能寫入合併的作答儲存格，且以 `=1+1` 這類答案寫入後，試算表顯示為純文字而非計算結果。

## 啟動

```text
npm install            # backend 與 frontend 各一次
npm run dev            # 開發模式（Vite 代理 /api）
npm run build && npm start   # 展示模式，單一 port
```

預期：瀏覽器開啟 `http://localhost:3000` 可看到首頁（建立活動／加入活動）。

## 自動化驗證

```text
npm test               # 單元、整合、契約測試（不連網，使用 FakeGuidedNotesGateway）
npm run test:load      # 100 組同時搶同一題；500 條 SSE 連線同步延遲
```

預期：全部通過。

## 手動驗證情境

以多個瀏覽器視窗模擬使用者：1 個老師視窗＋至少 2 個學生視窗（不同組別）。

| # | 情境 | 步驟 | 預期結果 | 對應 |
| --- | --- | --- | --- | --- |
| V1 | 建立活動與密碼規則 | 以 5 字元、65 字元、全空白密碼建立活動 | 皆被拒絕並提示；6–64 字元可成功 | FR-025 |
| V2 | 動態匯入（單題範本） | 老師貼上單題範本副本連結並匯入 | 列出 6 個題號，不顯示題目敘述 | US1、SC-001 |
| V3 | 動態匯入（版面不同） | 在副本中新增題目或移動表頭後再匯入 | 題數與題號仍與文件一致，無需改設定 | US1 情境 2 |
| V4 | 題組版面被拒 | 匯入題組＋單題範本 | 明確顯示「題組版面暫不支援」，不建立活動 | US1 情境 5 |
| V5 | 階段同步 | 老師開啟，再結束搶答 | 所有視窗 2 秒內同步變化；未匯入題目時無法開啟 | US2、SC-002 |
| V6 | 非老師被擋 | 以學生 token 直接呼叫 `start`/`end`/`export` | 皆回 `403`，階段不變 | FR-010、SC-009 |
| V7 | 搶答與順位 | 兩組先後對同一題送出；同組再送 | 先送者為成功；同組重送被拒（`DUPLICATE`） | US3 |
| V8 | 資料隔離 | 進行中以學生 token 呼叫 `GET /submissions`、`GET /results`，並觀察 SSE | 一律拒絕／收不到他組資料；結束後才能看結果 | US5、SC-004 |
| V9 | 老師監看 | 老師端依題號篩選、依順序排序 | 顯示正確且 2 秒內更新 | US4 |
| V10 | 匯出 | 結束後匯出，並開啟原 Guided Notes | 每題答案落在正確作答格，其他內容不變；無人作答的題維持空白；重複匯出結果相同 | US6、SC-005 |
| V11 | 特殊字元答案 | 提交 `=1+1`、`+SUM(A1)` 後匯出 | 試算表顯示為純文字 | FR-006 |
| V12 | 重啟恢復 | 進行中關閉並重啟伺服器 | 提交、順位與階段與重啟前一致 | FR-024、SC-010 |
| V13 | 版面被修改後匯出 | 匯出前在試算表中移動題目列 | 系統重新定位後正確寫入；無法定位的題目明確告知 | 邊界案例 |

## Diagram First 驗證（constitution Principle I）

```text
java -jar plantuml.jar "./diagrams/*.puml"
```

預期：全部成功產生 PNG。再依 [plan.md](plan.md) 的「元件對應表」逐項確認程式模組與圖表一致；若不一致，於同一個 PR 更新 `.puml` 與 PNG。
