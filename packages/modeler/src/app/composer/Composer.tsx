import { useContext, useEffect } from 'react';
import { ModeContext } from '@modeler/app/contexts';
import { useModeler } from '@modeler/app/useModeler';
import { faceOf } from '@modeler/app/composer/face';
import { DesignFace } from '@modeler/app/composer/faces/DesignFace';
import { HomeFace } from '@modeler/app/composer/faces/HomeFace';
import { PlaybackFace } from '@modeler/features/simulation/PlaybackFace';
import { ReplayFace } from '@modeler/features/provenance/ReplayFace';
import { ReviewFace } from '@modeler/app/composer/faces/ReviewFace';
import { useIsBlank, useProblems } from '@modeler/app/composer/hooks';
import { isKeyTaken } from '@modeler/app/composer/keys';
import { RunQuestion } from '@modeler/features/run/RunQuestion';
import { composer as s } from '@modeler/app/composer/styles';
import { useSelection } from '@modeler/app/editor/hooks';

/**
 * The composer: one bar at the bottom of the canvas that turns to what is needed (`app/composer/face.ts` decides which
 * face): a first step on a blank study, the commands and the way to simulate or run while designing, the selection as
 * their context, a simulation's transport while it plays, a replay's while it walks the run trail, and a version
 * written into the file elsewhere while it waits to be accepted or discarded. Between faces it keeps its place and
 * eases its width.
 *
 * This module is the bar itself: it picks the face, each a module of its own (`app/composer/faces/`, the simulation's
 * playback in `features/simulation/`, the replay in `features/provenance/`), and holds what outlives one, the plan's
 * problems and Run's question.
 */
export function Composer() {
  const modeler = useModeler();
  const { mode, exitReplay } = useContext(ModeContext);
  const selection = useSelection(modeler);
  const blank = useIsBlank(modeler);
  const problems = useProblems(modeler);
  const face = faceOf({ mode, blank, selected: selection.length });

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
      className={`${s.root} ${s.width[face]} ${s.tint[face]}`}
      data-covers="bottom"
      data-testid="composer"
      data-face={face}
    >
      <div key={face} className={s.face}>
        {face === 'home' && <HomeFace />}

        {(face === 'design' || face === 'selection') && <DesignFace issues={problems} selection={selection} />}

        {face === 'playback' && <PlaybackFace />}

        {face === 'replay' && <ReplayFace onClose={exitReplay} />}

        {face === 'review' && <ReviewFace />}
      </div>
      <RunQuestion />
    </div>
  );
}
