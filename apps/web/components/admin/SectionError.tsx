import { adminGhostButtonClass } from '@/components/admin/styles';
import { errorMessage } from '@/lib/error-message';

interface SectionErrorProps {
  error: unknown;
  onRetry: () => void;
  /** 무엇을 불러오지 못했는지. 예: "회원 목록을 불러오지 못했어요". */
  title?: string;
}

/** 표·목록을 불러오지 못했을 때 그 자리에 보이는 오류와 다시 시도 버튼. */
export function SectionError({ error, onRetry, title = '불러오지 못했어요' }: SectionErrorProps) {
  return (
    <div className="flex flex-col items-start gap-3 rounded-2xl bg-surface p-6">
      <p className="font-semibold">{title}</p>
      <p className="text-sm text-muted">{errorMessage(error)}</p>
      <button type="button" className={adminGhostButtonClass} onClick={onRetry}>
        다시 시도
      </button>
    </div>
  );
}
