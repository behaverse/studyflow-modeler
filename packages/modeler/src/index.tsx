import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '#assets/css/app.css';
import '#assets/css/modeler.css';
import { App } from '@modeler/app/App';
import { boot } from '@modeler/app/boot';
import { StartFailed, Starting } from '@modeler/app/Modeler';
import { FEATURES } from '@modeler/features/index.ts';
import { PLUGIN_FEATURES } from '@modeler/pluginModules';

// The desktop app (`studyflow ui`, packages/desktop) is a window of its own: assets/css/desktop.css styles it as the system's.
document.documentElement.classList.toggle('desktop', matchMedia('(display-mode: standalone)').matches);

// The app is rendered once there is an editor for it: until then, and if there never is one, the page says so.
const root = createRoot(document.getElementById('root')!);
root.render(<Starting />);
// The app's own features, then the plugins', which may need them.
boot(document, [...FEATURES, ...PLUGIN_FEATURES]).then(
  (editor) => root.render(<StrictMode><App editor={editor} /></StrictMode>),
  (error: unknown) => {
    console.error('Error creating modeler:', error);
    root.render(<StartFailed error={error} />);
  },
);
