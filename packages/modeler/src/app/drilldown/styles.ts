/** Blue is for focus alone; the trail sits at the nav bar's z (50), under every menu and the pad. */

import { material, radius, space } from '@modeler/app/ui/styles';

export const breadcrumbs = {
  /** Placed by the nav bar, whose row takes no clicks, so the pill takes its own. */
  root: `pointer-events-auto flex items-center ${space.bar} ${material.panel}
         text-sm leading-none select-none`,

  /** An ancestor, the only clickable thing in the bar: muted at rest, darker with a chip under the pointer. */
  crumb: `inline-flex items-center h-7 px-2 ${radius.button} font-semibold cursor-pointer
          text-ink-muted hover:text-ink-strong
          hover:bg-hovered transition-colors duration-[120ms] ease-linear`,

  /** The trail's end, so not a button. */
  crumbCurrent: `inline-flex items-center h-7 px-2 font-semibold text-ink`,

  separator: `px-0.5 text-ink-muted`,
} as const;
