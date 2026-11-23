import { control } from '@modeler/app/composer/styles';

/** The simulation's controls, in the composer's control family (`control`). */
export const simulation = {
  /** ▶ simulates: the design faces' one primary, where an AI app puts send. */
  play: control.primaryIcon,
  /** The playback face names its mode in the mode's colour, the colour of its frame round the canvas. */
  label: `${control.label} ${control.mode.playback}`,
  /** The transport: play or pause is the face's primary, in the place ▶ had; a step is quiet. */
  playPause: control.primaryIcon,
  transport: control.quietIcon,
  stop: control.secondary,
} as const;
