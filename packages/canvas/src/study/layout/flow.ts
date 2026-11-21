/**
 * One flow laid out: what some containers hold, in bands (a lane each, or a container without lanes), layers across
 * and rows down, each shape with what stands under it, and the data several steps share and the shapes no flow joins
 * under the rows.
 */

import { BPMN } from '@core/constants.ts';
import { centerOf, PARTICIPANT_BAND } from '@core/document/outline.ts';
import { isBpmnSubtypeOf } from '@core/notation/bpmn.ts';

import { columnsOf, type Columns } from '@canvas/study/layout/columns.ts';
import { boxOf, COLLAPSED_POOL_WIDTH, EMPTY_BAND, GAP_X, GAP_Y, HEADER, hull, KEPT_ROW, median, PAD, POOL_GAP, setBox } from '@canvas/study/layout/geometry.ts';
import { flowGraph, isPhased, withinBands } from '@canvas/study/layout/graph.ts';
import {
  allLanes, boundaryEvents, dataShapes, flowShapes, holdings, isCollapsedPool, isLane, isOpenContainer, isPool, laneDepth, lanesOf, linkedShapes,
  type Band, type Container,
} from '@canvas/study/layout/holdings.ts';
import { layersOf } from '@canvas/study/layout/layers.ts';
import { alongLine, arrangement } from '@canvas/study/layout/line.ts';
import { cutsOf, LINE_GAP, RETURN_CLEAR, RETURN_MARGIN, type Wrap } from '@canvas/study/layout/lines.ts';
import { roomOf, turn, type Reach, type ReachOf } from '@canvas/study/layout/room.ts';
import { rowsOf } from '@canvas/study/layout/rows.ts';
import { hungEnds, underOf, type Under } from '@canvas/study/layout/under.ts';
import type { SceneNode } from '@canvas/study/scene.ts';
import { isRootElement } from '@canvas/study/scene.ts';
import { COLLAPSED_POOL_HEIGHT, isCollapsed, withDescendants } from '@canvas/study/tree.ts';

/** The contents of containers, laid out: the room they take, and where they go once their corner is known. */
export interface Laid {
  width: number;
  height: number;
  place(x: number, y: number): void;
}

/** How a flow is laid out, beyond what it holds. */
export interface FlowOptions {
  /** The shapes are turned a quarter, for a flow down the page: the page's top is the left here, and a container keeps its name's room there. */
  turned?: boolean;
  /** A flow longer than a line, in one holder without lanes, carries on along further lines (`lines.ts`). */
  wrap?: Wrap;
  /** An open container's flow runs the other way than the flow that holds it: across in one that runs down, down in one that runs across. */
  cross?: boolean;
}

/**
 * Lay out what `holders` hold as one flow, in bands: one to each lane, or to a holder without lanes. `reachWhen` gives
 * what goes with a shape, for a flow down the page (its shapes turned) and for one across it.
 */
export function layoutFlow(holders: readonly Container[], reachWhen: (turned: boolean) => ReachOf, options: FlowOptions = {}): Laid {
  const { turned = false, wrap, cross = false } = options;
  const reachAt = reachWhen(turned);
  let bands: Band[] = holders.flatMap((holder) => {
    const lanes = lanesOf(holder);
    return lanes.length > 0 ? lanes.map((lane) => ({ holder, lane })) : [{ holder }];
  });
  const laneBand = (node: SceneNode): number => {
    for (let p = node.parent; p; p = p.parent) {
      const at = bands.findIndex((band) => band.lane === p);
      if (at >= 0) return at;
    }
    return -1;
  };
  // A shape in no lane stands in its holder's first band.
  const holderBand = (node: SceneNode): number => {
    for (let p = node.parent; p; p = p.parent) {
      const at = bands.findIndex((band) => band.holder === p);
      if (at >= 0) return at;
    }
    return Math.max(0, bands.findIndex((band) => isRootElement(band.holder)));
  };
  const bandOf = (node: SceneNode): number => {
    const lane = laneBand(node);
    return lane >= 0 ? lane : holderBand(node);
  };

  // The end a boundary event leads to hangs under its activity, out of the flow's layers and rows.
  const events = holders.flatMap(boundaryEvents);
  const hung = hungEnds(holders.flatMap(flowShapes), events);
  const hosts = new Set([...hung.values()].map(({ host }) => host));
  const shapes = holders.flatMap(flowShapes).filter((shape) => !hung.has(shape));
  const flow = flowGraph(shapes, events);
  const loose = shapes.filter((shape) => flow.after.get(shape)!.length === 0 && flow.before.get(shape)!.length === 0 && !hosts.has(shape) && shapes.length > 1);
  const placed = shapes.filter((shape) => !loose.includes(shape));
  const band = new Map(placed.map((shape) => [shape, bandOf(shape)] as const));
  // An open container is laid out inside first: that is its size.
  // Laid out the other way, what it holds is turned a quarter while it is measured and while it is placed.
  const crosswise = (shape: SceneNode): Laid => {
    const held = withDescendants([shape]).filter((node) => node !== shape);
    const turnHeld = (): void => held.forEach(turn);
    turnHeld();
    const laid = layoutFlow([shape], reachWhen, { ...options, turned: !turned });
    turnHeld();
    return {
      width: laid.height,
      height: laid.width,
      place(x, y) {
        turnHeld();
        laid.place(y, x);
        turnHeld();
      },
    };
  };
  const insides = new Map(shapes.filter(isOpenContainer).map((shape) => [shape, cross ? crosswise(shape) : layoutFlow([shape], reachWhen, options)] as const));
  // Its name's room stands over its contents on the page; its size is on whole units, as its box will be.
  const header = turned ? { x: HEADER, y: 0 } : { x: 0, y: HEADER };
  const sizeOf = (node: SceneNode): { width: number; height: number } => {
    const inside = insides.get(node);
    return inside ? { width: Math.round(inside.width + header.x), height: Math.round(inside.height + header.y) } : { width: node.width, height: node.height };
  };
  // What goes with a shape, at the size it is laid out at.
  const reach = (node: SceneNode): Reach => reachAt(node, sizeOf(node));

  // A data shape stands with the steps it links to, a lane's in its lane; what no flow joins, with its holder. The data
  // only one step uses stands under that step, with the ends its boundary events lead to.
  const data = holders.flatMap(dataShapes);
  // Where what no flow joins stands when the flow is on several lines: under the last.
  let lastLine: number | undefined;
  const dataBand = (node: SceneNode): number => {
    const lane = laneBand(node);
    const linked = linkedShapes(node, placed).find((shape) => holderBand(shape) === holderBand(node));
    return lane >= 0 ? lane : linked ? band.get(linked)! : lastLine ?? holderBand(node);
  };
  const userOf = (node: SceneNode): SceneNode | undefined => {
    const linked = linkedShapes(node, placed);
    return linked.length === 1 && dataBand(node) === band.get(linked[0]) ? linked[0] : undefined;
  };
  const messaging = (shape: SceneNode): boolean => [...shape.incoming, ...shape.outgoing].some((edge) => isBpmnSubtypeOf(edge.type, BPMN.MessageFlow));
  const under = new Map<SceneNode, Under>();
  for (const shape of placed) {
    const { width } = sizeOf(shape);
    const ends = [...hung].filter(([, { host }]) => host === shape).map(([node, { middle }]) => ({ node, want: middle(Math.round(width)) }));
    const below = underOf(width, ends, data.filter((node) => userOf(node) === shape), messaging(shape), reach);
    if (below) under.set(shape, below);
  }
  // The room a shape takes round its box: what goes with it, and what stands under it and over it.
  const roomRound = (shape: SceneNode): Reach => {
    const own = reach(shape);
    const below = under.get(shape);
    if (!below) return own;
    const row = (height: number): number => (height > 0 ? GAP_Y + height : 0);
    return { left: Math.max(own.left, below.left), top: own.top + row(below.overHeight), right: Math.max(own.right, below.right), bottom: own.bottom + row(below.height) };
  };

  // A shape much wider than most spans the layers its room covers at their usual width (none past its own).
  const roomWidth = (shape: SceneNode): number => sizeOf(shape).width + roomRound(shape).left + roomRound(shape).right;
  const usual = median(placed.map(roomWidth));
  const span = new Map(placed.map((shape) => [shape, Math.max(0, Math.floor((roomWidth(shape) + GAP_X) / (usual + GAP_X)) - 1)] as const));
  const spanOf = (shape: SceneNode): number => span.get(shape) ?? 0;

  // Phases are laid out as flows of their own: the flows from one into the next set no layer.
  const bandAt = (node: SceneNode): number => band.get(node)!;
  // Down the page lanes stay bands across it, as BPMN draws them, and the flow runs down through them: here, turned,
  // they stand side by side along the flow, each a flow of its own as a phase is.
  const beside = (b: Band): boolean => turned && !!b.lane;
  let phased = isPhased(bands, placed, flow, bandAt) || bands.some(beside);
  let layered = phased ? withinBands(flow, bandAt) : flow;
  let layer = layersOf(placed, layered, bandAt, spanOf);
  // A flow too long for a line carries on along the next: each line is a band, laid out as a phase is.
  const cuts = wrap && bands.length === 1 && !bands[0].lane ? cutsOf(placed, flow, layer, spanOf, roomWidth, wrap.width) : [];
  if (cuts.length > 0) {
    const whole = layer;
    for (const shape of placed) band.set(shape, cuts.filter((cut) => whole.get(shape)! > cut.after).length);
    const [{ holder }] = bands;
    bands = Array.from({ length: cuts.length + 1 }, () => ({ holder }));
    lastLine = cuts.length;
    phased = true;
    layered = withinBands(flow, bandAt);
    layer = layersOf(placed, layered, bandAt, spanOf);
  }
  const lines = cuts.length > 0;
  const row = rowsOf(placed, layer, layered, bandAt, spanOf);
  const groups = phased ? bands.map((_, index) => placed.filter((shape) => band.get(shape) === index)) : [placed];
  const columns = new Map<SceneNode, Columns>();
  for (const members of groups) {
    const set = columnsOf(members, layer, spanOf, roomWidth, roomRound);
    for (const shape of members) columns.set(shape, set);
  }
  const flowWidth = Math.max(0, ...[...new Set(columns.values())].map((set) => set.width));
  const centreX = (shape: SceneNode): number => columns.get(shape)!.centreX(shape);

  // The data several steps share stands in a row under its band's rows, under the middle of those steps.
  const linkedData = data.filter((node) => !userOf(node) && linkedShapes(node, placed).length > 0);
  const notes = holders.flatMap(holdings).filter((node) => node.type === BPMN.TextAnnotation && node.incoming.length + node.outgoing.length === 0);
  const kept = [...loose, ...data.filter((node) => linkedShapes(node, placed).length === 0), ...notes];
  const wantedX = (node: SceneNode): number => {
    const linked = linkedShapes(node, placed);
    return linked.reduce((sum, shape) => sum + centreX(shape), 0) / linked.length;
  };

  // Per band: its rows, each as tall as its shapes and what goes with them, then its data row, then what it keeps.
  const framed = (b: Band): boolean => !!b.lane || (!isRootElement(b.holder) && !isCollapsed(b.holder));
  const leadOf = (b: Band): number => (isPool(b.holder) ? PARTICIPANT_BAND : 0) + PARTICIPANT_BAND * laneDepth(b.lane);
  // Turned, the band a pool's or a lane's name runs up, on the page's left, is over it here: its pool's, and one for
  // each lane it is in.
  const leadOver = (b: Band): number => (turned ? (isPool(b.holder) && !isCollapsedPool(b.holder) ? PARTICIPANT_BAND : 0) + PARTICIPANT_BAND * laneDepth(b.lane) : 0);
  // Inside a frame, lines leave room on both sides for the flow that comes back round them.
  const margin = lines && bands.some(framed) ? RETURN_MARGIN : 0;
  const contentLeft = Math.max(0, ...bands.map((b) => (turned ? 0 : leadOf(b)) + (framed(b) ? PAD : 0))) + margin;
  const measured = bands.map((b, index) => {
    const members = placed.filter((shape) => band.get(shape) === index);
    const rows = Math.max(0, ...members.map((shape) => row.get(shape)! + 1));
    const north = Array.from({ length: rows }, () => 0);
    const south = Array.from({ length: rows }, () => 0);
    for (const shape of members) {
      const r = row.get(shape)!;
      north[r] = Math.max(north[r], sizeOf(shape).height / 2 + roomRound(shape).top);
      south[r] = Math.max(south[r], sizeOf(shape).height / 2 + roomRound(shape).bottom);
    }
    const line: number[] = [];
    let down = 0;
    for (let r = 0; r < rows; r += 1) {
      line[r] = down + north[r];
      down = line[r] + south[r] + GAP_Y;
    }
    const rowsHeight = rows > 0 ? down - GAP_Y : 0;
    const dataRow = linkedData.filter((node) => dataBand(node) === index).sort((p, q) => wantedX(p) - wantedX(q));
    const dataRooms = dataRow.map((node) => roomOf(node, reach(node)));
    const dataAt = alongLine(dataRooms.map((room, i) => ({ want: wantedX(dataRow[i]), size: room.width })));
    const dataHeight = Math.max(0, ...dataRooms.map((room) => room.height));
    const keep = kept.filter((node) => dataBand(node) === index);
    const keptBox = keep.length > 0 ? arrangement(keep, reach, Math.max(flowWidth, KEPT_ROW)) : undefined;
    const parts = [rowsHeight, dataHeight, keptBox?.height ?? 0].filter((height) => height > 0);
    const content = parts.reduce((sum, height) => sum + height + GAP_Y, -GAP_Y);
    // A frame pads its band; round lines, only above the first and under the last.
    const pad = framed(b) ? PAD : 0;
    const padTop = (lines && index > 0 ? 0 : pad) + leadOver(b);
    const padBottom = lines && index < cuts.length ? 0 : pad;
    const least = lines ? 0 : b.lane ? EMPTY_BAND : isPool(b.holder) ? (isCollapsedPool(b.holder) ? (turned ? COLLAPSED_POOL_WIDTH : COLLAPSED_POOL_HEIGHT) : EMPTY_BAND) : 0;
    const height = parts.length > 0 ? Math.max(least, padTop + content + padBottom) : least;
    const dataWidth = Math.max(0, ...dataRooms.map((room, i) => dataAt[i] + room.width));
    const width = Math.max(dataWidth, keptBox?.width ?? 0);
    // How long a lane beside the others is: its own flow, in its frame.
    const length = 2 * pad + Math.max(width, members.length > 0 ? columns.get(members[0])!.width : 0);
    return { members, line, rowsHeight, dataRow, dataRooms, dataAt, dataHeight, keep, keptBox, padTop, height, width, length };
  });
  const inner = Math.max(flowWidth, ...measured.map((m) => m.width));
  // A holder's bands are stacked, or stand beside each other, as tall as the tallest and as long as all of them.
  const live = bands.map((_, index) => index).filter((index) => measured[index].height > 0);
  const liveOf = (holder: Container): number[] => live.filter((index) => bands[index].holder === holder);
  const tallOf = (holder: Container): number => {
    const heights = liveOf(holder).map((index) => measured[index].height);
    return liveOf(holder).some((index) => beside(bands[index])) ? Math.max(0, ...heights) : heights.reduce((sum, one) => sum + one, 0);
  };
  const holding = [...new Set(live.map((index) => bands[index].holder))];
  const lengths = holding.map((holder) => liveOf(holder).filter((index) => beside(bands[index])).reduce((sum, index) => sum + measured[index].length, 0));
  const width = Math.max(contentLeft + inner + margin + (bands.some(framed) ? PAD : 0), ...lengths);
  const height = holding.reduce((sum, holder) => sum + tallOf(holder), 0) + POOL_GAP * Math.max(0, holding.length - 1) + LINE_GAP * cuts.length;

  return {
    width,
    height,
    place(x, y) {
      const left = x + contentLeft;
      let top = y;
      let holder: Container | undefined;
      let holderTop = y;
      const close = (): void => {
        if (holder && !isRootElement(holder) && isPool(holder)) setBox(holder, { x, y: holderTop, width, height: top - holderTop });
      };
      // The middle of the room above each line after the first.
      const corridor: number[] = [];
      let along = x;
      let started: Container | undefined;
      for (const [index, b] of bands.entries()) {
        const m = measured[index];
        if (m.height === 0) continue;
        if (b.holder !== holder) {
          close();
          if (holder) top += POOL_GAP;
          holder = b.holder;
          holderTop = top;
        } else if (lines) {
          top += LINE_GAP;
          corridor[index] = top - LINE_GAP / 2;
        }
        // A lane beside the others starts where the last one ended; the last one runs to the holder's end.
        if (b.holder !== started) along = x;
        started = b.holder;
        const last = liveOf(b.holder).at(-1) === index;
        const length = last ? x + width - along : m.length;
        const bandLeft = beside(b) ? along + PAD : left;
        if (b.lane && beside(b)) {
          const drop = leadOver(b) - PARTICIPANT_BAND;
          setBox(b.lane, { x: along, y: top + drop, width: length, height: tallOf(b.holder) - drop });
        } else if (b.lane) {
          const indent = leadOf(b) - PARTICIPANT_BAND;
          setBox(b.lane, { x: x + indent, y: top, width: width - indent, height: m.height });
        }
        const rowsTop = top + m.padTop;
        for (const shape of m.members) {
          const size = sizeOf(shape);
          const box = { x: bandLeft + centreX(shape) - size.width / 2, y: rowsTop + m.line[row.get(shape)!] - size.height / 2, ...size };
          setBox(shape, box);
          insides.get(shape)?.place(shape.x + header.x, shape.y + header.y);
          // What stands under it and over it, from its box as it was set, on whole units.
          const below = under.get(shape);
          const belowTop = shape.y + shape.height + reach(shape).bottom + GAP_Y;
          const overTop = shape.y - reach(shape).top - GAP_Y - (below?.overHeight ?? 0);
          below?.nodes.forEach((node, i) => setBox(node, { x: shape.x + below.at[i].x, y: (below.over[i] ? overTop : belowTop) + below.at[i].y, width: node.width, height: node.height }));
        }
        let below = rowsTop + m.rowsHeight + (m.rowsHeight > 0 ? GAP_Y : 0);
        // The data row: each data shape under the steps it links to, none on another.
        for (const [i, node] of m.dataRow.entries()) {
          const room = m.dataRooms[i];
          setBox(node, { x: bandLeft + m.dataAt[i] + node.x - room.x, y: below + node.y - room.y, width: node.width, height: node.height });
        }
        if (m.dataRow.length > 0) below += m.dataHeight + GAP_Y;
        // Shapes no flow joins keep their own arrangement, under the rest.
        for (const node of m.keep) {
          const at = m.keptBox!.at.get(node)!;
          const box = { x: bandLeft + at.x, y: below + at.y, ...sizeOf(node) };
          setBox(node, box);
          insides.get(node)?.place(node.x + header.x, node.y + header.y);
        }
        along += length;
        if (!beside(b)) top += m.height;
        else if (last) top += tallOf(b.holder);
      }
      close();
      // The flow that carries on leaves its line on the right, comes back between the lines and enters the next from the left.
      cuts.forEach(({ edge }, i) => {
        const [from, to] = [centerOf(edge.source!), centerOf(edge.target!)];
        const [right, back, between] = [left + inner + RETURN_CLEAR, left - RETURN_CLEAR, corridor[i + 1]];
        wrap!.returns.push({ edge, turned, path: [from, { x: right, y: from.y }, { x: right, y: between }, { x: back, y: between }, { x: back, y: to.y }, to] });
      });
      // A lane divided into lanes is drawn round them, deepest first.
      const divided = holders.flatMap(allLanes).filter((lane) => lane.children.some(isLane)).sort((p, q) => laneDepth(q) - laneDepth(p));
      for (const lane of divided) {
        const box = hull(lane.children.filter(isLane).map(boxOf));
        if (turned) setBox(lane, { ...box, y: box.y - PARTICIPANT_BAND, height: box.height + PARTICIPANT_BAND });
        else setBox(lane, { ...box, x: box.x - PARTICIPANT_BAND, width: box.width + PARTICIPANT_BAND });
      }
    },
  };
}
