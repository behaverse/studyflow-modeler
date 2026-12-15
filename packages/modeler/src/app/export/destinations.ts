import type { ComponentType } from 'react';

/** A button beside Local; its panel, shown when picked, asks what it needs and sends the study itself. */
export type SaveDestination = {
  id: string;
  label: string;
  hint: string;
  Panel: ComponentType<{ onClose: () => void }>;
};
