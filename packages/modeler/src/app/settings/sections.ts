import type { ComponentType } from 'react';

/** One page of Settings, a plugin's among them: its entry in the sidebar, and what it shows. */
export type SettingsSection = {
  id: string;
  label: string;
  Component: ComponentType;
};
