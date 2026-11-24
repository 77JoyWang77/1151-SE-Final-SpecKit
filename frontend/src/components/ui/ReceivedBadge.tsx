// 學生端作答狀態標示（002 FR-012；data-model §4、ui-contract §2.1、§2.2）。
// 已收到：沿用 001 的 <p role="status" data-testid="received-status">已收到</p>（綠色實心標籤）。
// 尚未送出：另外顯示，不帶 testid 與 role（外框標籤），因此 001 的
// 「未送出時 received-status 不存在」行為不變。只反映自己組別的狀態。
export function ReceivedBadge({ received }: { received: boolean }) {
  if (received) {
    return (
      <p
        role="status"
        data-testid="received-status"
        data-received="true"
        className="my-2 inline-block rounded-full bg-received-bg px-3 py-1 text-sm font-bold text-received-fg"
      >
        已收到
      </p>
    );
  }
  return (
    <p
      data-received="false"
      className="my-2 inline-block rounded-full border border-current px-3 py-1 text-sm font-bold text-not-sent-fg"
    >
      尚未送出
    </p>
  );
}
