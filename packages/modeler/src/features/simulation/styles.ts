import { control } from '@modeler/app/composer/styles';

/** The simulation's controls, in the composer's control family (`control`). */
export const simulation = {
  /** The playback face names its mode in the mode's colour. */
  label: `${control.label} ${control.mode.playback}`,
  /** The transport: play or pause is the face's one filled control, in the mode's colour; a step is quiet. */
  playPause: control.transport.playback,
  transport: control.quietIcon,
  stop: control.secondary,
} as const;
