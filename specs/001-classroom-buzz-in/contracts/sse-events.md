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
- 票券無效、過期或已使用時回 `401`。
- 伺服器日誌**不得**記錄完整的查詢字串。

## 重連由客戶端自行管理

瀏覽器內建的 `EventSource` 自動重連會**重送同一個網址**（含已用過的票券），伺服器必然回 `401`，而 `EventSource` 遇到非 200 回應會永久關閉。因此：

- 客戶端**不得依賴**原生自動重連。收到 `error` 事件時，必須先呼叫 `source.close()`，再從頭執行下方的「連線與同步流程」（重新取得票券、建立新的 `EventSource`）。
- 重連間隔採退避：1 秒、2 秒、4 秒…，上限 10 秒；連線成功並完成同步後歸零。
- 不使用 `Last-Event-ID` 補送事件；缺漏一律靠重新抓取快照補齊。

## 版本號與事件順序（FR-024）

事件與快照中的 `version` 是**依連線角色而定的同步游標**（見 data-model `sessions.version`、`sessions.public_version`、`group_versions`）：

- **老師**：游標為全域 `sessions.version`，每次狀態變更（階段變更、匯入、任何組別的提交或修改）都 +1。
- **學生**：游標為 `public_version + 該組 own_version`，只因階段變更、匯入與**自己組別**的提交而遞增。學生端**絕不可**收到全域 `sessions.version` 或 `seq`，否則可由數值跳動推知他組提交，並直接得知自己的序號（FR-021、FR-029）。
- 兩種游標都滿足「每次對該角色可見的變更恰好 +1、同一交易內完成」，客戶端的排序與去重規則相同。

- **每一次狀態變更使該角色可見的游標恰好 +1**，且與該狀態變更在**同一個資料庫交易內**完成。會影響 `GET /state` 內容的變更**共有三種**，缺一不可：
  1. 階段變更（開啟、結束搶答）；
  2. 題目匯入成功（會改變 `questions`）；
  3. 接受一筆提交（**含同組同題的修改**；每次修改也使 `version` 恰好 +1，並與換新 `seq` 在同一個交易內完成）。
- 由**同一次狀態變更**產生、送給**同一角色**的事件共用該角色的游標值。例如一筆被接受的提交，老師的 `submission` 帶全域 `version`，該組學生的 `ack` 帶該組的學生游標，兩種游標**各自依自己的規則計算**，數值可能偶然相等（例如活動尚無他組提交時），這是允許的；重點是學生游標不得因他組提交而變動，也不可由它推得 `seq` 或他組動態。`phase`、`questions` 對老師帶全域 `version`、對每位學生帶各自的學生游標。
- 所有 SSE 事件都帶 `version`，並以 SSE 的 `id:` 欄位送出。同一位客戶端對同一次狀態變更至多收到一個事件。
- `GET /state` 回應包含「快照當下的 `version`」。快照在**單一資料庫交易**內讀取，因此其內容與 `version` 互相一致。

## 連線與同步流程

客戶端在首次連線與每次重連時，必須依下列順序處理，才能避免「快照」與「新事件」的排序競態：

1. 取得票券並建立 SSE 連線，**先開始接收並暫存**事件，尚不套用。
2. 呼叫 `GET /state`，取得快照與其 `version = V`。**老師端與學生端都只呼叫這一個端點**：回應依角色附上老師的全部提交（`submissions`）或學生組別自己的提交（`mySubmissions`），因此全部內容共用同一個 `V`，不需要再分次取得其他快照。
3. 以快照取代本地狀態。
4. 依 `version` 由小到大套用暫存事件中 **`version > V`** 者；`version ≤ V` 的事件已包含在快照中，必須丟棄。
5. 之後收到的事件，只在 `version` 大於本地最新 `version` 時才套用（重複或亂序者丟棄）。

> 學生游標只因對自己可見的變更而遞增，因此對學生而言是連續的；老師游標也是連續的。客戶端只比較大小。

老師端另有 `GET /submissions`（依題號篩選、依順序排序），僅用於**畫面上的檢視**，不參與同步；老師端畫面的資料以快照與事件為準。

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

### `questions`（老師、學生皆收到）

題目匯入成功時推送，內含**完整的題號清單**。先加入活動、尚未取得題目的學生，因此不必等到重新整理就能看到題目。老師在開始搶答前重新匯入時，每次成功都會推送一次，客戶端以新清單**取代**舊清單。

```text
id: 9
event: questions
data: {"questions":[{"number":1,"blankCount":1},{"number":2,"blankCount":3},{"number":3,"blankCount":1}],"version":9}
```

### `submission`（**僅老師**收到）

有新的提交被接受時推送（**含修改**），供老師端即時更新（FR-019）。`revised` 為 `true` 表示這是同組同題的修改：老師端須依 `question` + `groupNumber` **取代**舊資料（不是新增一列），並依新的 `seq` 重新排序。`seq` 為該組此題的新有效序號。**學生連線絕不會收到此事件**。

```text
id: 57
event: submission
data: {"question":3,"groupNumber":12,"answers":["CPU"],"seq":57,"revised":false,"receivedAt":1763712000123,"version":57}
```

### `ack`（僅該提交者所屬組別的學生連線收到）

只回報**自己組別**的提交結果（首次送出或修改皆會送出），含該組最新答案，讓同組其他成員的畫面同步；不含順位，不含他組資訊。與上方 `submission` 由**同一筆提交**產生，但 `version` 是該組的**學生游標**（`public_version + own_version`），與老師的全域 `version` 各自依規則計算（數值可能偶然相等，這是允許的），且不可由它推得 `seq` 或他組的提交次數。

```text
id: 4
event: ack
data: {"question":3,"answers":["CPU"],"revised":false,"version":4}
```

## 不推送的內容

- 學生連線不會收到全域 `sessions.version`、`seq`、`rank`，也不會收到任何其他組別的提交、順位或答案；`ack` 與重連後的快照只含自己組別的資料。
- 重連不會把已接受的提交當成新送出重播：客戶端只依 `version` 套用，且不會自動重送任何答案；修改一律由學生明確操作觸發。
- 任何連線都不會收到密碼雜湊、token、票券或其雜湊。
- 搶答結果（`results`）不經 SSE 推送；`ENDED` 後客戶端透過 `GET /results` 取得，避免階段尚未確定時資料不一致。
