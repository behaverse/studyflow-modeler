import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '#assets/css/app.css';
import '#assets/css/modeler.css';
import { App } from '@modeler/app/App';
import { boot } from '@modeler/app/boot';
import { StartFailed, Starting } from '@modeler/app/Modeler';
import { FEATURES } from '@modeler/features/index.ts';
import { PLUGIN_FEATURES } from '@modeler/pluginModules';

// `studyflow ui` opens a standalone window, which assets/css/desktop.css styles as the system's.
document.documentElement.classList.toggle('desktop', matchMedia('(display-mode: standalone)').matches);

// Until there is an editor, and if there never is one, the page says so.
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
