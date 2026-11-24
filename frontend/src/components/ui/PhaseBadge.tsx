import type { Phase } from '../../api/types';
import { PHASE_LABEL } from '../SessionStatus';

// 階段標示（002 FR-002、FR-015；data-model §1）。
// 文字與色點並用：色點以 ::before 繪製，textContent 恰為階段文字，可存取名稱不變。
// aria-live="polite" 讓階段改變時螢幕閱讀器能得知；不加 role。
// 顏色由 app.css 的 .phase-badge[data-phase=…] 決定（Tailwind 的 data-[…] 會把底線轉成空白，比對不到 IN_PROGRESS）。
// size="lg"：老師端活動資訊的大字版本（投影可讀，FR-008）。class 須為完整字串，Tailwind 才掃得到。
const SIZE = {
  md: 'gap-2 px-3 py-1 text-sm before:size-2.5',
  lg: 'gap-2.5 px-4 py-1.5 text-2xl md:text-3xl before:size-3.5',
} as const;

export function PhaseBadge({ phase, size = 'md' }: { phase: Phase; size?: keyof typeof SIZE }) {
  return (
    <span
      data-phase={phase}
      aria-live="polite"
      className={`${SIZE[size]} inline-flex items-center rounded-full font-bold phase-badge before:inline-block before:rounded-full before:bg-current before:content-['']`}
    >
      {PHASE_LABEL[phase]}
    </span>
  );
}
