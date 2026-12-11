import { dismissNotice, useNotices, type NoticeKind } from '@modeler/app/noticeStore';
import { radius, shadow, surface } from '@modeler/app/ui/styles';
import { ICONS } from '@modeler/app/icons';
import { t } from '@modeler/app/i18n';

/** A notice is a panel: plain for information, tinted for a warning or an error. */
const KIND_STYLES: Record<NoticeKind, string> = {
  error: 'border-danger-200 bg-danger-50 text-danger-900',
  warning: 'border-warning-200 bg-warning-50 text-warning-900',
  info: `border-line ${surface.chrome} text-ink`,
};

export function Notices() {
  const current = useNotices();
  if (current.length === 0) return null;

  return (
    <div
      className="fixed bottom-14 left-1/2 -translate-x-1/2 z-[300] flex flex-col gap-2 max-w-xl w-[calc(100vw-2rem)]"
      data-testid="notices"
    >
      {current.map((notice) => (
        <div
          key={notice.id}
          role={notice.kind === 'error' ? 'alert' : 'status'}
          className={`flex items-start gap-3 ${radius.card} ${shadow.float} border p-4 text-sm whitespace-pre-wrap ${KIND_STYLES[notice.kind]}`}
        >
          <span className="flex-1">{notice.text}</span>
          <button
            type="button"
            aria-label={t('Dismiss')}
            title={t('Dismiss')}
            onClick={() => dismissNotice(notice.id)}
            className="inline-flex items-center justify-center size-5 -mr-1 shrink-0 rounded-md opacity-70 hover:opacity-100 hover:bg-hovered cursor-pointer"
          >
            <i className={ICONS.close} aria-hidden="true" />
          </button>
        </div>
      ))}
    </div>
  );
}
