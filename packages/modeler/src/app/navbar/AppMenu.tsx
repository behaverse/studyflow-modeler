import logo_image from '#assets/img/logo.png';
import { Menu, MenuButton, MenuItem, MenuItems, MenuSeparator } from '@headlessui/react';
import { APP_MENU, commandById, performCommand, shownCommand } from '@modeler/app/commands/table';
import { useCommandContext } from '@modeler/app/commands/useCommands';
import { ICONS } from '@modeler/app/icons';
import { appMenu as s } from '@modeler/app/navbar/styles';
import { t } from '@modeler/app/i18n';

/**
 * The app's menu: its logo, and its name where the row has room. It holds the app's own commands and nothing else: the
 * study's are the composer's, and the selection's the context pad's. ⌘K finds all of them by name.
 */
export function AppMenu() {
  const context = useCommandContext();
  const groups = APP_MENU.map((ids) => ids.map((id) => shownCommand(commandById(id), context)));

  return (
    <>
      <Menu>
        <MenuButton title={t('Studyflow menu')} aria-label={t('Studyflow menu')} className={s.button}>
          <img src={logo_image} className={s.logo} alt="" />
          <span className={s.name}>
            <span className={s.nameLight}>{t('Studyflow')}</span>
            <br />
            <span className={s.nameBold}>{t('Modeler')}</span>
          </span>
          <i className={`${ICONS.caretDown} ${s.caret}`} aria-hidden="true" />
        </MenuButton>
        <MenuItems anchor="bottom start" className={s.menu}>
          {groups.map((group, index) => (
            <div key={group[0].id}>
              {index > 0 && <MenuSeparator className={s.separator} />}
              {group.map((entry) => (
                <MenuItem key={entry.id}>
                  <button type="button" className={s.item} onClick={() => { void performCommand(context, entry.id); }}>
                    <i className={`${entry.icon} ${s.itemIcon}`} aria-hidden="true" />
                    <span className={s.itemLabel}>{entry.label}</span>
                    {entry.hint && <span className={s.itemHint}>{entry.hint}</span>}
                  </button>
                </MenuItem>
              ))}
            </div>
          ))}
        </MenuItems>
      </Menu>
      <div className={s.divider} />
    </>
  );
}
