# SSE 事件契約

**對應**：`diagrams/component.puml` 的「狀態同步通道」、spec FR-011、FR-019、FR-021。

## 連線

```text
GET /api/sessions/{code}/events?token=<token>
Accept: text/event-stream
```

- `EventSource` 無法自訂標頭，因此 token 以查詢參數帶入。token 為老師或學生 token；無效時回 `401`。
- 伺服器依 token 的**角色**決定推送哪些事件，不得推送該角色不該看到的資料（FR-021）。
- 連線建立與**每次重連**後，客戶端必須先呼叫 `GET /api/sessions/{code}/state`（以及老師端的 `GET /submissions`）重新取得完整狀態，再繼續處理事件，避免漏事件（FR-024）。
- 伺服器每 15 秒送一次註解行 `: keep-alive` 維持連線。

## 事件

### `phase`（老師、學生皆收到）

階段變更時推送。客戶端須在 2 秒內反映（FR-011、SC-002）。

```text
event: phase
data: {"phase":"IN_PROGRESS"}
```

`phase` 為 `NOT_STARTED` / `IN_PROGRESS` / `ENDED`。

### `submission`（**僅老師**收到）

有新的提交被接受時推送，供老師端即時更新（FR-019）。**學生連線絕不會收到此事件**。

```text
event: submission
data: {"question":3,"groupNumber":12,"answer":"CPU","seq":57,"receivedAt":1763712000123}
```

### `ack`（僅該提交者所屬組別的學生連線收到）

只回報**自己組別**的提交結果，不含順位，不含他組資訊。

```text
event: ack
data: {"question":3}
```

## 不推送的內容

- 學生連線不會收到任何其他組別的提交、順位或答案。
- 任何連線都不會收到密碼雜湊、token 或 token 雜湊。
- 搶答結果（`results`）不經 SSE 推送；`ENDED` 後客戶端透過 `GET /results` 取得，避免階段尚未確定時資料不一致。
