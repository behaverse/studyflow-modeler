import { useEffect, useMemo, useState } from 'react';
import { schemasOfPlugin } from '@core/notation/loader';
import { notify } from '@modeler/app/noticeStore';
import { useModeler } from '@modeler/app/useModeler';
import { newStudy } from '@modeler/app/open/newStudy';
import { filenameStem } from '@modeler/app/diagram/file';
import { supportsFileSystemAccess } from '@modeler/app/diagram/fileHandle';
import { recentFiles, type RecentFile } from '@modeler/app/diagram/recentFiles';
import { galleryCategories, leadingExamples } from '@modeler/features/gallery/examples/catalog';
import { buildInitialEntries, loadExampleEntries, type ExampleEntry } from '@modeler/features/gallery/examples/entries';
import { Recents } from '@modeler/features/gallery/Recents';
import { ICONS } from '@modeler/app/icons';
import { openRecentFile, openStudy } from '@modeler/app/open/openFile';
import { Modal } from '@modeler/app/ui/Modal';
import { border, choice, dialog as d, divider, radius, sectionLabel, surface } from '@modeler/app/ui/styles';
import { t } from '@modeler/app/i18n';

const g = {
  /** The start page scrolls as one where the window is short. */
  page: 'flex flex-col gap-5 flex-1 min-h-0 overflow-y-auto -mx-3 px-3 pb-1',
  head: 'flex items-center justify-between h-6 mb-2',
  label: sectionLabel,
  all: `${choice.base} ${choice.idle} -me-2`,
  row: 'grid grid-cols-2 sm:grid-cols-4 gap-3',

  filters: 'flex flex-wrap items-center gap-1 mb-4 shrink-0',
  back: `${choice.base} ${choice.idle} -ms-2`,
  rule: `${divider.vertical} mx-1`,
  chip: choice.base,
  chipIdle: choice.idle,
  chipActive: choice.selected,
  grid: `grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4
         flex-1 min-h-0 overflow-y-auto -mx-1 px-1 pb-1 content-start`,

  card: `group w-full h-full flex flex-col text-left overflow-hidden ${radius.card} ${surface.card}
         ${border.hairline} hover:border-line-control disabled:cursor-not-allowed transition-colors cursor-pointer`,

  thumb: `relative w-full aspect-[16/9] ${surface.card} border-b ${divider.edge} flex items-center justify-center overflow-hidden`,
  thumbImage: 'max-h-full max-w-full object-contain p-3',
  thumbBusy: 'absolute inset-0 flex items-center justify-center bg-field/70',
  thumbSpinner: `${ICONS.spinner} text-ink-faint animate-spin`,

  body: 'flex flex-col gap-1 px-4 py-3',
  title: 'text-sm font-semibold tracking-tight text-ink-strong line-clamp-2',
  plugin: `text-[0.6875rem] text-ink-muted`,
  error: d.error,

  blankIcon: 'text-[2rem] text-ink-ghost group-hover:text-ink-subtle transition-colors',
} as const;

/** Its plugin's schema's name (`Reachy Mini`), else the plugin's own, capitalised. */
function shelfLabel(shelf: string): string {
  const [schema] = schemasOfPlugin(shelf);
  return schema?.name ?? shelf.replace(/-/g, ' ').replace(/^./, (first) => first.toUpperCase());
}

/** A card by its key, or a recent file; one thing opens at a time. */
type Opening = string | RecentFile | null;

/** The empty study's card, which opens no file. */
const BLANK = '__blank';
/** How many templates the start page shows beside the empty study. */
const LEADING = 3;

type CardsProps = {
  entries: ExampleEntry[];
  /** Names each card's plugin; off on one plugin's shelf, where every card would say the same. */
  tagged: boolean;
  opening: Opening;
  onBlank: () => void;
  onExample: (entry: ExampleEntry) => void;
};

function Cards({ entries, tagged, opening, onBlank, onExample }: CardsProps) {
  return (
    <>
      <li>
        <button
          type="button"
          data-testid="new-diagram-blank"
          aria-label={t('Empty Study')}
          onClick={onBlank}
          disabled={!!opening}
          className={g.card}
        >
          <div className={g.thumb}>
            <i className={`${opening === BLANK ? g.thumbSpinner : ICONS.fileNew} ${g.blankIcon}`}></i>
          </div>
          <div className={g.body}>
            <span className={g.title}>{t('Empty Study')}</span>
          </div>
        </button>
      </li>
      {entries.map((entry) => (
        <li key={entry.filename}>
          <button
            type="button"
            data-testid={`example-${filenameStem(entry.filename)}`}
            aria-label={entry.title}
            title={entry.summary || entry.filename}
            onClick={() => onExample(entry)}
            disabled={!!opening}
            className={g.card}
          >
            <div className={g.thumb}>
              {entry.thumb && (
                <img src={entry.thumb} alt="" loading="lazy" data-testid="example-thumb" className={g.thumbImage} />
              )}
              {opening === entry.filename && (
                <span className={g.thumbBusy}>
                  <i className={g.thumbSpinner}></i>
                </span>
              )}
            </div>
            <div className={g.body}>
              <span className={g.title}>{entry.title}</span>
              {tagged && entry.category && <span className={g.plugin}>{shelfLabel(entry.category)}</span>}
              {entry.error && <span className={g.error}>{entry.error}</span>}
            </div>
          </button>
        </li>
      ))}
    </>
  );
}

type Props = {
  isOpen: boolean;
  onClose: () => void;
};

export function GalleryDialog({ isOpen, onClose }: Props) {
  const modeler = useModeler();
  const [entries, setEntries] = useState<ExampleEntry[]>(() => buildInitialEntries(modeler.study.model.metamodel));
  const [recents, setRecents] = useState<RecentFile[]>();
  const [opening, setOpening] = useState<Opening>(null);
  const [view, setView] = useState<'start' | 'templates'>('start');
  /** Once the page is turned by hand, the button back takes the focus the pressed one gave up. */
  const [turned, setTurned] = useState(false);
  const [filter, setFilter] = useState('all');

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;

    loadExampleEntries(modeler.study.model.metamodel).then((read) => {
      if (!cancelled) setEntries(read);
    });
    recentFiles().then((read) => {
      if (!cancelled) setRecents(read);
    });

    return () => {
      cancelled = true;
    };
  }, [isOpen, modeler]);

  const shelves = useMemo(
    () => galleryCategories(entries.map((entry) => entry.category)),
    [entries],
  );
  const visible = filter === 'all'
    ? entries
    : entries.filter((entry) => entry.category === filter);

  /** Closes the dialog once `opens` succeeds; nothing else opens meanwhile. */
  const open = async (what: NonNullable<Opening>, opens: () => Promise<boolean>, failure: string) => {
    if (opening) return;
    setOpening(what);
    try {
      if (await opens()) onClose();
    } catch (err: any) {
      notify('error', err?.message || failure);
      console.error(err);
    } finally {
      setOpening(null);
    }
  };

  const startBlank = () => open(BLANK, async () => {
    await newStudy(modeler);
    return true;
  }, t('Could not start an empty study. Reload the page and try again.'));

  const selectExample = (entry: ExampleEntry) => open(entry.filename, async () => {
    const content = await (await fetch(entry.url)).arrayBuffer();
    await openStudy(modeler, { filename: entry.filename, content });
    return true;
  }, t('Could not open the template. Try another, or reload the page.'));

  const openRecent = (file: RecentFile) => open(file, async () => {
    const opened = await openRecentFile(modeler, file);
    // A file that was not there has left the list.
    if (!opened) setRecents(await recentFiles());
    return opened;
  }, t('Could not open {name}.', { name: file.name }));

  const turnTo = (next: typeof view) => {
    setView(next);
    setTurned(true);
  };

  const cards = { opening, onBlank: startBlank, onExample: selectExample };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={t('New Study')}
      size="lg"
      testId="gallery-dialog"
    >
      {view === 'start' ? (
        <div className={g.page}>
          <section aria-label={t('Templates')}>
            <div className={g.head}>
              <h4 className={g.label}>{t('Templates')}</h4>
              <button type="button" autoFocus={turned} className={g.all} onClick={() => turnTo('templates')}>
                {t('All Templates')}<i className={ICONS.chevronRight} aria-hidden="true" />
              </button>
            </div>
            <ul className={g.row}>
              <Cards entries={leadingExamples(entries, LEADING)} tagged {...cards} />
            </ul>
          </section>
          {/* A browser without the file pickers keeps no files, so it shows the list only when a server gave one. */}
          {recents && (recents.length > 0 || supportsFileSystemAccess()) && (
            <Recents
              files={recents}
              opening={recents.find((file) => file === opening)}
              disabled={!!opening}
              onOpen={openRecent}
            />
          )}
        </div>
      ) : (
        <>
          <div className={g.filters}>
            <button type="button" autoFocus className={g.back} onClick={() => turnTo('start')}>
              <i className={ICONS.chevronLeft} aria-hidden="true" />
              {t('Back')}</button>
            <span className={g.rule} aria-hidden="true" />
            {['all', ...shelves].map((shelf) => (
              <button
                key={shelf}
                type="button"
                data-testid={`example-filter-${shelf}`}
                aria-pressed={filter === shelf}
                onClick={() => setFilter(shelf)}
                className={`${g.chip} ${filter === shelf ? g.chipActive : g.chipIdle}`}
              >
                {shelf === 'all' ? t('All') : shelfLabel(shelf)}
              </button>
            ))}
          </div>
          <ul className={g.grid}>
            <Cards entries={visible} tagged={filter === 'all'} {...cards} />
          </ul>
        </>
      )}
    </Modal>
  );
}
