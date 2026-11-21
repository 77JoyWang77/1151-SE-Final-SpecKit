# SSE 事件契約

**對應**：`diagrams/component.puml` 的「狀態同步通道」、spec FR-011、FR-019、FR-021、FR-024。

## 連線與認證

`EventSource` 無法自訂標頭，且**不可**把長效 token 放進網址（網址會出現在存取日誌與瀏覽器歷史）。因此改用**一次性短效票券（ticket）**：

1. 客戶端先以一般 `Authorization: Bearer <token>` 呼叫 `POST /api/sessions/{code}/events-ticket`，取得 `ticket`。
2. 再以票券建立 SSE 連線：

```text
GET /api/sessions/{code}/events?ticket=<ticket>
Accept: text/event-stream
```

票券規則：

- 有效 **60 秒**、**僅能使用一次**，使用後立即作廢；僅存於伺服器記憶體。
- 票券綁定原 token 的**角色與組別**；伺服器依此決定推送哪些事件。
- 票券無效、過期或已使用時回 `401`。每次（重）連線都要重新取得新票券。
- 伺服器日誌**不得**記錄完整的查詢字串。

## 事件順序與重連一致性（FR-024）

每個活動維護一個遞增的整數 `version`（見 data-model `sessions.version`）。每次階段變更或接受提交，`version` 於**同一個資料庫交易內** +1。

- 所有 SSE 事件都帶 `version`，並以 SSE 的 `id:` 欄位送出。
- `GET /state` 與老師端的 `GET /submissions` 回應都帶有「快照當下的 `version`」。

**客戶端在連線與每次重連時，必須依下列順序處理，才能避免「快照」與「新事件」的排序競態：**

1. 取得票券並建立 SSE 連線，**先開始接收並暫存**事件，尚不套用。
2. 呼叫 `GET /state`（老師端另加 `GET /submissions`），取得快照與其 `version = V`。
3. 以快照取代本地狀態。
4. 依 `version` 由小到大套用暫存事件中 **`version > V`** 者；`version ≤ V` 的事件已包含在快照中，必須丟棄。
5. 之後收到的事件，只在 `version` 大於本地最新 `version` 時才套用（重複或亂序者丟棄）。

> `ack` 事件只送給單一組別，因此對某位學生而言 `version` 可能不連續；客戶端只比較大小，不要求連號。

## 事件

連線後伺服器每 15 秒送一次註解行 `: keep-alive` 維持連線。

### `phase`（老師、學生皆收到）

階段變更時推送。客戶端須在 2 秒內反映（FR-011、SC-002）。

```text
id: 42
event: phase
data: {"phase":"IN_PROGRESS","version":42}
```

`phase` 為 `NOT_STARTED` / `IN_PROGRESS` / `ENDED`。

### `submission`（**僅老師**收到）

有新的提交被接受時推送，供老師端即時更新（FR-019）。**學生連線絕不會收到此事件**。

```text
id: 57
event: submission
data: {"question":3,"groupNumber":12,"answer":"CPU","seq":57,"receivedAt":1763712000123,"version":57}
```

### `ack`（僅該提交者所屬組別的學生連線收到）

只回報**自己組別**的提交結果，不含順位，不含他組資訊。

```text
id: 58
event: ack
data: {"question":3,"version":58}
```

## 不推送的內容

- 學生連線不會收到任何其他組別的提交、順位或答案。
- 任何連線都不會收到密碼雜湊、token、票券或其雜湊。
- 搶答結果（`results`）不經 SSE 推送；`ENDED` 後客戶端透過 `GET /results` 取得，避免階段尚未確定時資料不一致。
