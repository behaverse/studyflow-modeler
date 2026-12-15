/** What every tool of one view reads of it: one object, so each tool is handed only its own callbacks beside it. */

import type { HitOptions } from '@canvas/study/hit.ts';
import type { Rules } from '@canvas/study/rules.ts';
import type { Point, Scene, SceneElement, SceneNode } from '@canvas/study/scene.ts';
import type { Viewport } from '@canvas/view/viewport.ts';

export interface ViewContext {
  /** The scene the view draws: another one after a load, an undo or a redo. */
  scene(): Scene;
  /** The container the view is drilled into, which takes what lands on bare background. */
  scope(): SceneNode | undefined;
  rules: Rules;
  viewport: Viewport;
  /** The layer a gesture's previews are drawn in. */
  overlays: SVGGElement;
  /** The element the view shows at a point, in diagram coordinates. */
  hitTest(point: Point, options?: HitOptions): SceneElement | undefined;
  /** A point on the grid, when the view snaps to it. */
  snap(point: Point): Point;
}
