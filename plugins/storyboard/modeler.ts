/** The storyboard plugin's contribution to the modeler: the study as its participant's session, shown in the canvas's
 * place. Loaded when the view is first shown. */
import { lazy } from 'react';
import type { PluginModule } from '@modeler/app/feature';

const module: PluginModule = {
  description: 'Participant session view',
  // It shows the inspector's inline view and opens the tools' Add panel.
  needs: ['inspector', 'palette'],
  canvasViews: [{
    id: 'storyboard',
    label: 'Storyboard',
    View: lazy(() => import('@plugins/storyboard/modeler/Storyboard').then(({ Storyboard }) => ({ default: Storyboard }))),
  }],
};

export default module;
