import type { Phase } from '../../api/types';
import { PHASE_LABEL } from '../SessionStatus';

// 階段標示（002 FR-002、FR-015；data-model §1）。
// 文字與色點並用：色點以 ::before 繪製，textContent 恰為階段文字，可存取名稱不變。
// aria-live="polite" 讓階段改變時螢幕閱讀器能得知；不加 role。
// 顏色用主題 utility（深色模式自動生效）；class 名稱必須寫成完整字串，Tailwind 才掃得到。
// size="lg"：老師端活動資訊的大字版本（投影可讀，FR-008）。class 須為完整字串，Tailwind 才掃得到。
const SIZE = {
  md: 'gap-2 px-3 py-1 text-sm before:size-2.5',
  lg: 'gap-3 px-5 py-2 text-3xl md:text-4xl before:size-5',
} as const;

export function PhaseBadge({ phase, size = 'md' }: { phase: Phase; size?: keyof typeof SIZE }) {
  return (
    <span
      data-phase={phase}
      aria-live="polite"
      className={`${SIZE[size]} inline-flex items-center rounded-full font-bold before:inline-block before:rounded-full before:bg-current before:content-[''] data-[phase=NOT_STARTED]:bg-phase-not-started-bg data-[phase=NOT_STARTED]:text-phase-not-started-fg data-[phase=IN_PROGRESS]:bg-phase-in-progress-bg data-[phase=IN_PROGRESS]:text-phase-in-progress-fg data-[phase=ENDED]:bg-phase-ended-bg data-[phase=ENDED]:text-phase-ended-fg`}
    >
      {PHASE_LABEL[phase]}
    </span>
  );
}
