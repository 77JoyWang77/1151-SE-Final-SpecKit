# Vibe Coding 課堂搶答系統

本檔案提供 Codex 與其他 AI 代理在此 repository 中工作及進行 Pull Request 審查時應遵循的專案規則。
若本檔案與 `.specify/memory/constitution.md` 衝突，以 constitution 為準。

## Project Context

- 本專案採用 Spec Kit 與 Diagram First Development 流程。
- 規格位於 `specs/<NNN-feature>/`，審查時以變更所屬的那個目錄為準：
  - `specs/001-classroom-buzz-in/`：整個系統的功能（各子功能以 user story 區分，不另開目錄）。
  - `specs/002-ui-ux-design/`：介面與使用體驗（只處理呈現，不改變 001 的行為、API 與資料；唯一新增的操作是 FR-020 作答狀況的顯示切換）。課程需求摘要位於 `docs/requirements.md`。
- 架構與互動藍圖位於 `diagrams/*.puml`；同名 PNG 是由 PlantUML 產生的圖像產物。
- 規劃中的技術棧為 TypeScript、Fastify、React、SQLite、SSE 與 Google Sheets API；前端樣式使用 Tailwind CSS v4（002，建置期依賴，不使用元件庫）。
- 系統只需在單一本機執行，使用多個瀏覽器視窗模擬老師與學生。
- 答案評分、完整帳號系統與對外部署目前不在範圍內（題組版面見 spec FR-018，CSV 匯出見 FR-026、FR-027，兩者皆已納入範圍）。

## Working Rules

- 不得直接修改 `main`；每項變更必須透過範圍明確的 feature branch 與 Pull Request。
- 每個 PR 應聚焦單一子功能或單一文件變更，並對應相關 issue、user story 與 acceptance criteria。
- 變更需求或行為前，先同步更新適用的 spec、contract、data model、tasks 與圖表。
- 程式結構或互動流程偏離 `diagrams/*.puml` 時，必須在同一個 PR 更新圖表並重新產生 PNG。
- 不得將密碼、API key、token、Google service-account JSON、`.env` 內容或其他機敏資料加入程式碼、文件、日誌或提交紀錄。
- 完成功能前必須執行適用的自動化測試，並依該 feature 的 `quickstart.md`（`specs/001-classroom-buzz-in/quickstart.md` 或 `specs/002-ui-ux-design/quickstart.md`）完成人工驗證。

## Review guidelines

審查留言請使用繁體中文；程式碼識別字、檔名與技術名詞保持原文。
以下情況視為 P0（必須阻擋合併）：違反 constitution 標示 NON-NEGOTIABLE 的原則（I、II、IV、V）、洩漏機敏資料、學生可取得他組資料、排序可被客戶端影響、已送出資料遺失。
其餘功能、測試、文件不一致問題視為 P1。純風格問題不要回報。

### Documentation and spec PRs

本專案多數 PR 為文件變更，文件 PR 也必須審查：

- Flag contradictions among `spec.md`, `plan.md`, `tasks.md`, `data-model.md`, `contracts/`, and `diagrams/*.puml`, including field names, state names, endpoints, event names, FR/SC/US identifiers, and task dependencies.
- Flag identifiers or sections that are deleted or renamed but still referenced by other documents, and tasks that map to no requirement or acceptance criterion.
- Flag changes that conflict with `docs/requirements.md` or silently widen or narrow the scope.
- Flag examples, fixtures, or documents that contain real tokens, service-account content, private Google Sheet links, or personal data.
- When a `.puml` file changes, verify that the same-named PNG was regenerated in the same PR.

### Requirements and architecture consistency

- Flag behavior that conflicts with `docs/requirements.md`, the applicable feature specification, API contract, data model, tasks, or constitution.
- Flag code whose components, responsibilities, state transitions, or interaction order conflict with `diagrams/*.puml` unless the same PR intentionally updates the diagrams and related documents.
- Flag scope changes that add an out-of-scope feature or make the SpecKit and OpenSpec implementations functionally inconsistent without a recorded decision.
- The safe path is to update every affected specification artifact and diagram in the same PR before merging the implementation.

### CSV export

- CSV download must be teacher-only, allowed only when the phase is `ended`, and read-only (no `version` bump, no data change).
- Columns are question number, group, blank index, answer, rank; one row per blank per group with an answer; questions nobody answered are omitted. Rank is the position by effective sequence among groups that answered.
- Answers beginning with `=`, `+`, `-`, `@`, tab, carriage return (CR) or line feed (LF) must be prefixed with `'`; commas, quotes and newlines must be escaped per RFC 4180. Flag code that writes unescaped answers or exposes other data to students.

### Dynamic Guided Notes import and export

- Flag any import or export logic that depends on fixed row numbers, column numbers, cell addresses, or one specific Guided Notes template.
- Question numbers and answer locations must be discovered dynamically from the supplied Google Sheet structure. Import must use the online Google Sheet rather than a downloaded local spreadsheet.
- Export must write only to the dynamically identified answer cells in the original sheet and leave unrelated content unchanged.
- Answers beginning with `=`, `+`, `-`, or `@` must be written as plain text and must never execute as spreadsheet formulas.
- Flag logic that cannot safely handle permission failures, changed layouts, partial failures, retries, or repeated exports. Repeating a successful export must be idempotent.
- A question-group layout (one question number with several blanks) is in scope: it must be parsed as one question with N blanks, submitted as one whole answer set per question number (short or extra blanks, or any blank empty after trimming, rejects the whole submission), ranked once per question number, and exported with the i-th answer written to the i-th blank. Flag code that mis-parses it as a single-question layout, ranks sub-questions separately, or writes to the wrong blank.
- The safe path is to keep parsing independent from Google API access and test it against the single-question template, the question-group template, and at least one differently structured single-question fixture.

### Buzz-in fairness and concurrency

- Submission order must be determined only by a server-side sequence or server receive time. Never trust a client-provided timestamp for ranking.
- While the phase is `in_progress`, a group may resubmit the same question: the new whole answer set replaces the old one and receives a new server-assigned sequence (the group's effective sequence is its last accepted one; only the latest submission is kept). The phase check, version bump and upsert must be one atomic transaction. A rejected submission (invalid, or after `ended`) must not change the existing answer or sequence. A question's winner is the group with the smallest effective sequence. Flag code that rejects legitimate revisions, keeps the old sequence on revision, or lets a submission or revision succeed after the session ended.
- Flag race conditions between submissions and the transition from `in_progress` to `ended`, including check-then-write logic that is not protected by a transaction or equivalent serialization.
- Phase transitions may only move from `not_started` to `in_progress` to `ended`; an ended session must not reopen.
- Refreshing, reconnecting, or restarting the server must not lose accepted submissions, change their order, duplicate them, or restore the wrong phase.
- The safe path is to enforce ranking, uniqueness, and phase checks in the server and database, with integration or concurrency tests covering simultaneous requests.

### Authorization and data isolation

- Teacher-only operations must be authorized on the server. Hiding a button or route in the frontend is not authorization.
- Before a session ends, student-facing APIs, SSE events, page payloads, logs, and error responses must not reveal another group's submission status, order, or answer.
- Teacher passwords must be salted and hashed. Plaintext passwords must not be stored, returned, or logged.
- Flag credentials, secrets, private keys, tokens, real `.env` values, or service-account files committed anywhere in the repository.
- Flag SQL built by string concatenation; require parameterized queries. Flag request input (group, question number, answer text) that reaches SQLite or Google Sheets without server-side validation of type, length, and range.
- Flag session or teacher tokens that are logged, placed in URLs, or accepted without server-side verification, including on the SSE endpoint.
- Flag error responses, logs, or test fixtures that include Google API credentials, service-account fields, or raw Google API responses containing sensitive content.
- Flag server bindings or CORS settings that needlessly expose the service beyond the local machine.
- The safe path is to apply server-side role and visibility policies before data is serialized, and to keep secrets in ignored local configuration only.

### Synchronization and persistence

- All connected clients must observe session phase changes within the two-second requirement, and a newly connected client must immediately receive the authoritative current phase.
- SSE reconnect behavior must not expose unauthorized data, produce an impossible phase transition, or cause accepted submissions to be replayed as new submissions.
- SQLite persistence must preserve sessions, questions, groups, submissions, ranking, and phase across a server restart.
- Flag implementations that rely on frontend state as the source of truth for authorization, phase, ranking, or persistence.
- The safe path is to keep the server and database authoritative and test refresh, disconnect, reconnect, and restart scenarios.

### UI and styling (002)

- Styling must not change existing text, `role`, `aria-*`, `data-testid`, form labels or accessible names (002 FR-017, `ui-contract.md` §1). Only the attributes listed in `ui-contract.md` §2 may be added; flag any 001 test edited for a styling change, except the exceptions listed in 002 SC-006 (the "顯示作答狀況" step, assertions changed to "not shown" for phase-based blocks, and the user-requested label renames recorded in `ui-contract.md` §1.2).
- While the phase is `in_progress`, the teacher monitor's counts, filters, submission list, groups, ranks and answers must not be rendered until the teacher expands it; CSS-only hiding is not enough (002 FR-020, SC-007). Flag any regression as P0, because the teacher console is projected to students.
- Student screens must not show any data they could not see before (002 FR-018; 001 FR-021, FR-029).
- Colours must come from the `--ui-*` tokens through Tailwind theme utilities; flag arbitrary colour values (`bg-[#…]`) or the default palette (`bg-green-600`), which bypass dark mode and the contrast test. Flag `opacity`, `filter` or blend modes on text or its ancestors (disabled controls excepted), which lower the real contrast below FR-014.
- Flag `outline: none` without a visible replacement, `transition-all`, `user-scalable=no`, and status shown by colour alone (002 FR-002, FR-013).

### Tests and verification

- Require tests for changed behavior, with priority on Google Sheets parsing, export safety, phase transitions, concurrent submissions, uniqueness, authorization, visibility, SSE synchronization, and restart recovery.
- A bug fix must include a regression test that fails before the fix and passes afterward when practical.
- Contract or externally visible behavior changes must update the feature's `contracts/` directory (`specs/001-classroom-buzz-in/contracts/` for API and SSE, `specs/002-ui-ux-design/contracts/ui-contract.md` for UI markup and design tokens) and their affected tests.
- Do not treat formatting, lint, or compilation success as evidence that acceptance criteria are satisfied.
- AI-generated changes require human confirmation against the requirements, diagrams, and applicable quickstart scenarios before merge.

### Pull request hygiene

- Flag a PR that mixes unrelated sub-features or combines a document change with unrelated code, per constitution Principle II and III.
- Flag a PR that does not link its issue, user story, or acceptance criteria.
- Flag commit messages or branch names that do not follow the Conventional Commits and descriptive-branch rules in the constitution.
- Per constitution Principle II, Codex findings must be confirmed by a human author and recorded on the PR; confirmed P0 findings must be resolved before merge, while P1 findings may be deferred only with a written justification on the PR.

### Review output

- Report only actionable defects introduced or exposed by the PR. Prioritize correctness, data isolation, security, data loss, concurrency, and requirement violations.
- For each finding, identify the triggering condition, expected behavior, actual behavior, and the smallest safe correction.
- Include precise file and line references. Avoid comments about personal style unless the style creates a concrete correctness or maintenance risk.
- If no blocking issue is found, state which critical behaviors were checked and identify any verification that could not be completed.
