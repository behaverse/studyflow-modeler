import { control } from '@modeler/app/composer/styles';

export const simulation = {
  label: `${control.label} ${control.mode.simulation}`,
  /** Play or pause is the face's one filled control. */
  playPause: control.transport.simulation,
  transport: control.quietIcon,
  stop: control.secondary,
} as const;
