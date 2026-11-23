import type { AuthContext } from '../domain/access.js';
import { mySubmissionsView } from '../domain/visibility-policy.js';
import type { Repositories, SessionRow } from '../store/repositories.js';

// GET /state 的快照組裝（T028）：單一資料庫交易內讀取，因此內容與 version 互相一致。
// 老師附全部提交（含 seq）與全域 version；學生只附自己組別的提交與學生游標，其餘一律不回傳。

export function buildState(repos: Repositories, session: SessionRow, auth: AuthContext) {
  return repos.readTransaction(() => {
    const fresh = repos.getSessionById(session.id)!;
    const base = {
      code: fresh.code,
      phase: fresh.phase,
      groupCount: fresh.groupCount,
      questions: repos.listQuestions(fresh.id),
    };

    if (auth.role === 'TEACHER') {
      return {
        ...base,
        version: fresh.version,
        submissions: repos.listSubmissions(fresh.id),
      };
    }

    const group = auth.groupNumber!;
    return {
      ...base,
      version: repos.studentCursor(fresh.id, group),
      // 只取自己組別，再經可見性模組去除 seq 等欄位。
      mySubmissions: mySubmissionsView(repos.listGroupSubmissions(fresh.id, group), group),
    };
  });
}
