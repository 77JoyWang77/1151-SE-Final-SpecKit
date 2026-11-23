import type { BumpContext, BumpOptions, BumpResult, Repositories } from '../store/repositories.js';
import type { EventBus, SyncChange } from './event-bus.js';

export interface CommitDeps {
  repos: Repositories;
  bus: EventBus;
}

/**
 * 狀態變更的唯一入口（匯入成功、階段變更、接受提交共用）：
 * 1. 在單一交易內遞增版本並執行 fn（失敗則整個回復，且**不發布任何事件**）；
 * 2. 交易成功 commit 之後，才發布事件。
 *
 * withVersionBump 本身絕不發布事件；發布只發生在這裡、且在 commit 之後，
 * 因此客戶端收到事件後立即呼叫 GET /state，看到的版本必然不小於該事件的版本。
 * 發布前若組事件失敗，資料已 commit，不會回復。
 */
export function commitChange<T>(
  deps: CommitDeps,
  sessionId: number,
  opts: BumpOptions,
  fn: (ctx: BumpContext) => T,
  toChange: (result: BumpResult<T>) => SyncChange,
): BumpResult<T> {
  const result = deps.repos.withVersionBump(sessionId, opts, fn);
  deps.bus.publish(sessionId, toChange(result));
  return result;
}
