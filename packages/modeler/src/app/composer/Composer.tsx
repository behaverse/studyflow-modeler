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

/** Its face (`face.ts`) turns to what is needed; between faces it keeps its place and eases its width. */
export function Composer() {
  const modeler = useModeler();
  const mode = useMode(modeler);
  const selection = useSelection(modeler);
  const blank = useIsBlank(modeler);
  const problems = useProblems(modeler);
  const face = faceOf({ mode, blank, selected: selection.length });
  const modeFace = contributions('faces').find((given) => given.mode === mode);

  // Esc clears the selection last: a dialog, a menu, a field, or a handler that took the key comes first.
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
      className={`${s.root} ${face === 'simulation' || face === 'replay' ? modeFace?.width : s.width[face]} ${s.tint[face]}`}
      data-covers="bottom"
      data-testid="composer"
      data-face={face}
    >
      <div key={face} className={s.face}>
        {face === 'home' && <HomeFace />}

        {(face === 'design' || face === 'selection') && <DesignFace issues={problems} selection={selection} />}

        {(face === 'simulation' || face === 'replay') && modeFace && <modeFace.Face />}

        {face === 'review' && <ReviewFace />}
      </div>
      <Slot name="composer" />
    </div>
  );
}
