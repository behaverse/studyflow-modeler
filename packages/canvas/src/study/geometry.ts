import type { Bounds, Point } from '@canvas/study/scene.ts';

/** Whether two boxes share some area: touching edges do not. */
export function overlaps(a: Bounds, b: Bounds): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

/** The box round `boxes`, of which there is at least one. */
export function hull(boxes: readonly Bounds[]): Bounds {
  const left = Math.min(...boxes.map((box) => box.x));
  const top = Math.min(...boxes.map((box) => box.y));
  const right = Math.max(...boxes.map((box) => box.x + box.width));
  const bottom = Math.max(...boxes.map((box) => box.y + box.height));
  return { x: left, y: top, width: right - left, height: bottom - top };
}

/** Whether `point` lies in `box`, its edges included, grown by `padding` on every side. */
export function pointInBox(point: Point, box: Bounds, padding = 0): boolean {
  return point.x >= box.x - padding && point.x <= box.x + box.width + padding
    && point.y >= box.y - padding && point.y <= box.y + box.height + padding;
}

/** A copy of `points` that shares no object with them. */
export function copyPoints(points: readonly Point[]): Point[] {
  return points.map(({ x, y }) => ({ x, y }));
}
