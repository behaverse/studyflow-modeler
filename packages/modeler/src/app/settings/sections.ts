import type { ComponentType } from 'react';

export type SettingsSection = {
  id: string;
  label: string;
  Component: ComponentType;
};
