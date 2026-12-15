import { useSyncExternalStore } from 'react';
import { Menu, MenuButton, MenuItem, MenuItems } from '@headlessui/react';
import { commandById, performCommand, shownCommand } from '@modeler/app/commands/table';
import { useCommandContext } from '@modeler/app/commands/useCommands';
import { runButton as s } from '@modeler/app/composer/styles';
import type { RunWay } from '@modeler/app/feature';
import { contributions } from '@modeler/app/features';
import { ICONS } from '@modeler/app/icons';
import { getSettings, setSettings, subscribeSettings } from '@modeler/app/settings/store';
import { t } from '@modeler/app/i18n';

const lastWay = (): string => getSettings().runWay;

const NOTHING: string[] = [];
const useNoStops = (): string[] => NOTHING;

/** `useStops` is a hook, so each way gets a component of its own. */
function useWay(way: RunWay) {
  const context = useCommandContext();
  const useStops = way.useStops ?? useNoStops;
  const stops = useStops();
  return { context, stops, command: shownCommand(commandById(way.command), context) };
}

/** A stopped way reads as off, yet a press still reaches the command, which shows the reasons. */
function Main({ way, alone }: { way: RunWay; alone: boolean }) {
  const { context, stops, command } = useWay(way);
  const off = stops.length > 0;
  const look = (alone ? s.only : s.main)[off ? 'off' : 'on'];
  return (
    <button
      type="button"
      aria-disabled={off || undefined}
      title={[command.label, ...stops].join('\n')}
      className={look}
      data-testid="run"
      data-way={way.command}
      onClick={() => performCommand(context, way.command)}
    >
      <i className={off ? `${ICONS.warning} ${s.why}` : ICONS.play} aria-hidden="true" />
      <span className={off ? s.offWord : undefined}>{t('Run')}</span>
    </button>
  );
}

/** Pressing a row makes Run repeat that way. */
function Row({ way, last }: { way: RunWay; last: boolean }) {
  const { context, stops, command } = useWay(way);
  const off = stops.length > 0;
  return (
    <MenuItem>
      <button
        type="button"
        className={s.item}
        title={off ? stops.join('\n') : undefined}
        data-way={way.command}
        onClick={() => {
          setSettings({ runWay: way.command });
          return performCommand(context, way.command);
        }}
      >
        <i className={`${command.icon} ${s.itemIcon}`} aria-hidden="true" />
        <span className={`${s.itemLabel} ${off ? s.offWord : ''}`}>{command.label}</span>
        {off && <i className={`${ICONS.warning} ${s.why}`} aria-hidden="true" />}
        {!off && last && <i className={`${ICONS.check} ${s.itemMark}`} aria-hidden="true" />}
      </button>
    </MenuItem>
  );
}

/** One button for every way the features run the study, repeating the way pressed last. */
export function RunButton() {
  const kept = useSyncExternalStore(subscribeSettings, lastWay, lastWay);
  const ways = contributions('runs');
  if (ways.length === 0) return null;
  const way = ways.find(({ command }) => command === kept) ?? ways[0];
  if (ways.length === 1) return <Main key={way.command} way={way} alone />;
  return (
    <Menu as="div" className={s.group}>
      <Main key={way.command} way={way} alone={false} />
      <MenuButton className={s.more} title={t('Ways to Run')} aria-label={t('Ways to Run')} data-testid="run-ways">
        <i className={ICONS.caretDown} aria-hidden="true" />
      </MenuButton>
      <MenuItems anchor="top end" className={s.menu}>
        {ways.map((each) => <Row key={each.command} way={each} last={each.command === way.command} />)}
      </MenuItems>
    </Menu>
  );
}
