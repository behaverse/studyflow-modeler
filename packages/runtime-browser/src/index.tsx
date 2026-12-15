import { createRoot } from 'react-dom/client';
import '#assets/css/app.css';
import { Runner } from '@runner/Runner';

// In the desktop app's own window, assets/css/desktop.css styles the page as the system's.
document.documentElement.classList.toggle('desktop', matchMedia('(display-mode: standalone)').matches);

// The modeler keeps a handle on this tab to navigate it, so it cannot pass `noopener`; the back-reference goes here.
window.opener = null;

createRoot(document.getElementById('root')!).render(<Runner />);
