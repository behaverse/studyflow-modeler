import logo_image from '#assets/img/logo.png';
import { Menu, MenuButton, MenuItem, MenuItems, MenuSeparator } from '@headlessui/react';
import { APP_MENU, commandById, performCommand, shownCommand } from '@modeler/app/commands/table';
import { useCommandContext } from '@modeler/app/commands/useCommands';
import { URLS } from '@modeler/app/constants';
import { ICONS } from '@modeler/app/icons';
import { appMenu as s } from '@modeler/app/navbar/styles';
import { t } from '@modeler/app/i18n';

/** The app's own commands only: the study's are the composer's, the selection's the context pad's. */
export function AppMenu() {
  const context = useCommandContext();
  const groups = APP_MENU.map((ids) => ids.map((id) => shownCommand(commandById(id), context)));

  return (
    <>
      <Menu>
        <MenuButton title={t('Studyflow Menu')} aria-label={t('Studyflow Menu')} className={s.button}>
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
      <a href={URLS.site} target="_blank" rel="noopener" className={s.button} title={t('Studyflow website')} aria-label={t('Studyflow website')}>
        <i className={ICONS.home} aria-hidden="true" />
      </a>
      <div className={s.divider} />
    </>
  );
}
