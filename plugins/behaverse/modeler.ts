/** The behaverse plugin's contribution to the modeler: its page of Settings (the account, and recording runs), and
 * "Save" to the Behaverse server. */
import type { PluginModule } from '@modeler/app/feature';
import { AccountSection } from '@plugins/behaverse/modeler/AccountSection';
import { PublishPanel } from '@plugins/behaverse/modeler/PublishPanel';

const module: PluginModule = {
  settings: [{ id: 'behaverse', label: 'Behaverse', Component: AccountSection }],
  destinations: [{ id: 'cloud', label: 'Cloud', hint: 'Upload to the Behaverse server', Panel: PublishPanel }],
};

export default module;
