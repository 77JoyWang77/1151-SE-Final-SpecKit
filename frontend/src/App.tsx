import { useState } from 'react';
import type { ApiClient } from './api/client';
import { saveIdentity } from './api/session-store';
import type { Identity } from './api/types';
import { Home } from './pages/Home';
import { StudentBoard } from './pages/StudentBoard';
import { TeacherConsole } from './pages/TeacherConsole';
import { navigate, useRoute } from './router';

interface AppProps {
  api: ApiClient;
}

const STORAGE_UNAVAILABLE = '此瀏覽器無法保存登入狀態（可能停用了網站資料），請允許後再試一次。';

export function App({ api }: AppProps) {
  const route = useRoute();
  const [notice, setNotice] = useState<string | null>(null);

  function handleEntered(identity: Identity) {
    // 頁面一律從 sessionStorage 讀回身分；存不進去就留在 Home 並提示。
    if (!saveIdentity(identity)) {
      setNotice(STORAGE_UNAVAILABLE);
      return;
    }
    setNotice(null);
    navigate(identity.role === 'TEACHER' ? '/teacher' : '/student');
  }

  if (route === 'teacher') return <TeacherConsole api={api} />;
  if (route === 'student') return <StudentBoard api={api} />;
  return <Home api={api} onEntered={handleEntered} notice={notice} />;
}
