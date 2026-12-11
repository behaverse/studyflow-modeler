import type { Feature } from '@modeler/app/feature';
import { t } from '@modeler/app/i18n';
import { GalleryDialog } from '@modeler/features/gallery/Gallery';
import { TemplatesButton } from '@modeler/features/gallery/TemplatesButton';

/**
 * The New Study dialog: a start page with the empty study, the examples the plugins feature, the files opened lately, and
 * every example on its plugin's shelf. With it off, New Study starts a blank study at once.
 */
export const feature: Feature = {
  id: 'gallery',
  description: t('New Study\'s start page: templates and recent files.'),
  dialogs: [{ id: 'new', Dialog: GalleryDialog }],
  panels: [{ slot: 'home', Panel: TemplatesButton }],
};
