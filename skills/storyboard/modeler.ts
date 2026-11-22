/** The storyboard skill's contribution to the modeler: the study as its participant's session, shown in the canvas's
 * place. Loaded when the view is first shown. */
import { lazy } from 'react';
import type { SkillModule } from '@modeler/app/feature';

const module: SkillModule = {
  // It shows the inspector's inline view and opens the tools' Add panel.
  needs: ['inspector', 'palette'],
  canvasViews: [{
    id: 'storyboard',
    label: 'Storyboard',
    View: lazy(() => import('@skills/storyboard/modeler/Storyboard').then(({ Storyboard }) => ({ default: Storyboard }))),
  }],
};

export default module;
