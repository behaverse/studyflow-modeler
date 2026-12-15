import { useEffect, useRef } from 'react';
import { t } from '@modeler/app/i18n';
import { useModeler } from '@modeler/app/useModeler';
import { drawMap, onMainPlane, type MapView } from '@modeler/features/provenance/minimap/map';
import { minimap as s } from '@modeler/features/provenance/minimap/styles';

type Props = {
  /** The ids of the elements to ring: the step the replay is at. */
  focus: readonly string[];
  /** The ids of the elements the replay has reached; the rest are faded. */
  reached: ReadonlySet<string>;
  /** A press on the map moved the canvas. */
  onLook: () => void;
  className?: string;
};

/** Draws in a closed shadow root, so its second copy of each element stays out of the page's lookups. */
export function Minimap({ focus, reached, onLook, className = '' }: Props) {
  const editor = useModeler();
  const host = useRef<HTMLDivElement>(null);
  const map = useRef<MapView>(null);
  const looked = useRef(onLook);
  useEffect(() => { looked.current = onLook; });

  useEffect(() => {
    if (!host.current) return undefined;
    const view = drawMap(host.current, editor, () => looked.current());
    map.current = view;
    return () => view.destroy();
  }, [editor]);

  const onMap = (ids: Iterable<string>): string => [...new Set([...ids].flatMap((id) => onMainPlane(editor.study, id)?.id ?? []))].join(' ');
  const ringed = onMap(focus);
  const lit = onMap(reached);
  useEffect(() => {
    map.current?.show(ringed.split(' '), new Set(lit.split(' ')));
  }, [editor, ringed, lit]);

  return (
    <div
      ref={host}
      className={`${s.root} ${className}`}
      title={t('Press or drag to move the view')}
      data-testid="minimap"
      data-focus={ringed}
      data-covers="right"
      aria-hidden="true"
    />
  );
}
