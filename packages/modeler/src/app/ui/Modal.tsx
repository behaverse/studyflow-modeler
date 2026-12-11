import { useState, type ReactNode } from 'react';
import { Dialog, DialogPanel, DialogTitle } from '@headlessui/react';
import { dialog as d } from '@modeler/app/ui/styles';
import { ICONS } from '@modeler/app/icons';
import { t } from '@modeler/app/i18n';

const SIZES = { sm: d.panelSm, md: d.panelMd, lg: d.panelLg, xl: d.panelXl, full: d.panelFull } as const;

type Props = {
  isOpen: boolean;
  onClose: () => void;
  /** The dialog's name; shown, unless `tabs` stand in its place. */
  title: string;
  /** Tabs the dialog switches between, in the title row in place of the title. */
  tabs?: ReactNode;
  size?: keyof typeof SIZES;
  /** What it holds grows with the room (a view, an editor of code), so it can fill the window. */
  maximizable?: boolean;
  help?: ReactNode;
  actions?: ReactNode;
  /** The dialog's buttons, in its ruled footer; the default one last. */
  footer?: ReactNode;
  testId?: string;
  children: ReactNode;
};

/**
 * The one dialog frame: a title row of the title (or the dialog's tabs), help, the feature's own actions, then the
 * shared window controls; what it holds; and, when it has buttons, a ruled footer. A `maximizable` one can fill the
 * window; Esc and the backdrop close.
 * `transition` must stay on the panel: `dialog.panel` carries the `closed:` classes it activates.
 */
export function Modal({ isOpen, onClose, title, tabs, size = 'lg', maximizable = false, help, actions, footer, testId, children }: Props) {
  const [maximized, setMaximized] = useState(false);
  const panelSize = maximizable && maximized ? SIZES.full : SIZES[size];
  return (
    <Dialog open={isOpen} onClose={onClose} className={d.root}>
      <div className={d.backdrop}>
        <div className={d.centerLayout}>
          <DialogPanel transition className={`${panelSize} ${d.panel}`} data-testid={testId}>
            <div className={d.header}>
              <DialogTitle as="h3" className={tabs ? 'sr-only' : d.title}>{title}</DialogTitle>
              {tabs}
              {help}
              <span className="flex-1" aria-hidden="true" />
              {actions}
              {maximizable && (
                <button
                  type="button"
                  onClick={() => setMaximized((v) => !v)}
                  className={d.headerButton}
                  title={maximized ? t('Restore the dialog') : t('Fill the window')}
                  aria-label={maximized ? t('Restore') : t('Maximize')}
                >
                  <i className={`${maximized ? ICONS.fullscreenExit : ICONS.fullscreen} size-3.5 block`}></i>
                </button>
              )}
              <button type="button" onClick={onClose} className={d.headerButton} title={t('Close (Esc)')} aria-label={t('Close')}>
                <i className={`${ICONS.close} size-3.5 block`}></i>
              </button>
            </div>
            {children}
            {footer && <div className={`${d.footer} justify-end`}>{footer}</div>}
          </DialogPanel>
        </div>
      </div>
    </Dialog>
  );
}
