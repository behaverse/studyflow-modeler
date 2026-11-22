import { useEffect } from 'react';
import { contributions } from '@modeler/app/features';
import { useMode } from '@modeler/app/mode';
import { Slot } from '@modeler/app/Slot';
import { useModeler } from '@modeler/app/useModeler';
import { faceOf } from '@modeler/app/composer/face';
import { DesignFace } from '@modeler/app/composer/faces/DesignFace';
import { HomeFace } from '@modeler/app/composer/faces/HomeFace';
import { ReviewFace } from '@modeler/app/composer/faces/ReviewFace';
import { useIsBlank, useProblems } from '@modeler/app/composer/hooks';
import { isKeyTaken } from '@modeler/app/composer/keys';
import { composer as s } from '@modeler/app/composer/styles';
import { useSelection } from '@modeler/app/editor/hooks';

/**
 * The composer: one bar at the bottom of the canvas that turns to what is needed (`app/composer/face.ts` decides which
 * face): a first step on a blank study, the commands and the way to simulate or run while designing, the selection as
 * their context, a simulation's transport while it plays, a replay's while it walks the run trail, and a version
 * written into the file elsewhere while it waits to be accepted or discarded. Between faces it keeps its place and
 * eases its width.
 *
 * This module is the bar itself: it picks the face, each a module of its own (`app/composer/faces/`, and the face a
 * feature gives for a mode it runs, the simulation's playback and the provenance's replay), and holds what outlives one:
 * the plan's problems, and the panels the features place over every face (Run's question).
 */
export function Composer() {
  const modeler = useModeler();
  const mode = useMode(modeler);
  const selection = useSelection(modeler);
  const blank = useIsBlank(modeler);
  const problems = useProblems(modeler);
  const face = faceOf({ mode, blank, selected: selection.length });
  // A mode a feature runs (a simulation, a replay) shows the face that feature gives, as wide as it says.
  const modeFace = contributions('faces').find((given) => given.mode === mode);

  // Esc lets the selection go everywhere it shows: the canvas, the pad, the inspector and the chip. It closes the innermost
  // thing first, so not from inside a dialog or a menu (which hold the focus while open), nor a field being typed in, nor
  // when something else took the key (a name editor, a gesture, the tools' flyout, a popover).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || modeler.canvas.selection.length === 0) return;
      if (isKeyTaken(e.target)) return;
      modeler.canvas.select([]);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [modeler]);

  return (
    <div
      className={`${s.root} ${face === 'playback' || face === 'replay' ? modeFace?.width : s.width[face]} ${s.tint[face]}`}
      data-covers="bottom"
      data-testid="composer"
      data-face={face}
    >
      <div key={face} className={s.face}>
        {face === 'home' && <HomeFace />}

        {(face === 'design' || face === 'selection') && <DesignFace issues={problems} selection={selection} />}

        {(face === 'playback' || face === 'replay') && modeFace && <modeFace.Face />}

        {face === 'review' && <ReviewFace />}
      </div>
      <Slot name="composer" />
    </div>
  );
}
