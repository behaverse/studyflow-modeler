import type { Feature } from '@modeler/app/feature';
import { t } from '@modeler/app/i18n';
import { GalleryDialog } from '@modeler/features/gallery/Gallery';
import { TemplatesButton } from '@modeler/features/gallery/TemplatesButton';

/**
 * The New dialog: a start page with the empty study, the examples the skills feature, the files opened lately, and
 * every example on its skill's shelf. With it off, New starts a blank study at once.
 */
export const feature: Feature = {
  id: 'gallery',
  label: t('Templates'),
  description: t('New\'s start page: the empty study, the examples as templates, and the files opened lately.'),
  dialogs: [{ id: 'new', Dialog: GalleryDialog }],
  panels: [{ slot: 'home', Panel: TemplatesButton }],
};
