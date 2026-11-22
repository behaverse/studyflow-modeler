/** The behaverse skill's contribution to the modeler: its page of Settings (the account, and recording runs), and
 * "Save" to the Behaverse server. */
import { ICONS } from '@modeler/app/icons';
import type { ModelerModule } from '@modeler/skillModules';
import { AccountSection } from '@skills/behaverse/modeler/AccountSection';
import { PublishPanel } from '@skills/behaverse/modeler/PublishPanel';

const module: ModelerModule = {
  settings: [{ id: 'behaverse', label: 'Behaverse', icon: 'tabler--user-circle', Component: AccountSection }],
  destinations: [{ id: 'cloud', label: 'Cloud', icon: ICONS.cloudUpload, hint: 'Upload to the Behaverse server', Panel: PublishPanel }],
};

export default module;
