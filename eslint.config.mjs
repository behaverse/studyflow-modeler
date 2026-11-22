import { readdirSync } from 'node:fs'
import js from '@eslint/js'
import globals from 'globals'
import tseslint from 'typescript-eslint'
import reactHooks from 'eslint-plugin-react-hooks'

// The enforced boundaries: core/ is framework-free and names no bpmn-js service; moddle is core/document's, which
// reads and writes BPMN XML with it; the modeler and the browser runtime never import each other (what both need
// lives in core/, their shared localStorage in @core/storage); the modeler reaches the canvas through its index
// only; the modeler's core (src/app/) imports none of its features, and a feature or a skill reaches a feature only
// through that feature's index.ts; and the canvas's study/ needs no DOM.

// What reaches moddle: the library itself, and core/document's modules but its surface (the barrel, the images, the
// digest, the schema body, the outline geometry).
const MODDLE = {
  selector: 'ImportDeclaration[source.value=/^(bpmn-moddle|@core\\/document\\/(?!(index|png|svg|tiff|digest|schema-body|outline)(\\.ts)?$).*)$/]',
  message: 'moddle is core/document\'s: read and write a study through the study model, and BPMN XML through @core/document.',
};
// The bpmn-js services core/ may not name, even as `any`.
const BPMN_JS_SERVICES = {
  selector: 'Identifier[name=/^(modeling|bpmnFactory|elementRegistry|commandStack|eventBus|modeler|injector|popupMenu|contextPad)$/]',
  message: 'core/ is the domain layer: it may not name a bpmn-js service, even as `any`. Accept a port (see `AttributeUpdater`) and let the caller pass the adapter.',
};

// The walk and the checks read no clock and draw no number of their own: a host hands the walk both, and
// core/engine/machine.ts is the one file that names the machine's.
const HOSTS_OWN = 'The engine takes time and chance from its host (Host.clock, stopwatch, random, wait); the machine\'s own are named in engine/machine.ts alone.';
const NO_ARG_DATE = { selector: 'NewExpression[callee.name="Date"][arguments.length=0]', message: HOSTS_OWN };
// Nor does the canvas: a study tells the time by the clock in its options, which is the machine's where none is given.
const STUDYS_OWN = 'The canvas reads no clock and draws no number of its own: a study takes its clock from its options (`clock`), and core/engine/machine.ts names the machine\'s.';

// What the modeler may not import, whichever part of it: the browser runtime, and the canvas past its index.
const MODELER_IMPORTS = [
  { group: ['@runner/*'], message: 'modeler/ may not import from runner/. Move shared code into packages/core/.' },
  { group: ['@canvas/*', '!@canvas/index.ts'], message: 'The canvas\'s surface is packages/canvas/src/index.ts; export what the modeler needs there.' },
];
// The modeler's core is src/app/; each part the app can do without is a folder of src/features/.
const FEATURES = 'packages/modeler/src/features';
const FEATURE_NAMES = readdirSync(FEATURES, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name);
const CORE_IMPORTS_NO_FEATURE = 'The modeler\'s core (src/app/) imports no feature: it reads what the features give through the points it offers, and a feature imports the core.';
const THROUGH_ITS_INDEX = 'A feature is reached only through its index.ts, which says what the rest may use of it.';
const PAST_AN_INDEX = ['@modeler/features/*/**', '!@modeler/features/*/index', '!@modeler/features/*/index.ts'];
// The list of features is the entry's to hand boot; the core reads from it only the type of the bus's commands.
const FEATURE_LIST = { name: '@modeler/features/index.ts', allowTypeImports: true, message: CORE_IMPORTS_NO_FEATURE };
// Nor does a feature or a skill read the lists the entry hands boot: what other features give, it reads through the core.
const THE_ENTRYS = ['@modeler/features/index.ts', '@modeler/skillModules'].map((name) => ({
  name,
  message: 'The list of features and the skills\' features are the entry\'s to hand boot: read what a feature gives through the core\'s points.',
}));
// The files that still reach past that boundary, each until the part it reaches gives what it needs through its index
// or through the core's points. The list only shrinks.
const REACHING_PAST = [
  'packages/modeler/src/app/App.tsx',
  'packages/modeler/src/app/Dialogs.tsx',
  'packages/modeler/src/app/bus.ts',
  'packages/modeler/src/app/commandPalette/CommandPalette.tsx',
  'packages/modeler/src/app/commands/table.ts',
  'packages/modeler/src/app/commands/useCommands.ts',
  'packages/modeler/src/app/composer/Composer.tsx',
  'packages/modeler/src/app/diagram/formats.ts',
  'packages/modeler/src/app/navbar/NavBar.tsx',
  'packages/modeler/src/app/views/ViewsDialog.tsx',
  'packages/modeler/src/features/contextPad/ContextPad.tsx',
  'packages/modeler/src/features/contextPad/actions.ts',
  'packages/modeler/src/features/gallery/examples/entries.ts',
  'packages/modeler/src/features/inspector/sections.tsx',
  'packages/modeler/src/features/provenance/Provenance.tsx',
  'packages/modeler/src/features/reporting/Reporting.tsx',
  'skills/storyboard/modeler/Storyboard.tsx',
];

// Importing a module does nothing but give what it exports: a module that registers itself as it is imported hides what
// the importer depends on. A stylesheet and a Prism language are what is left to import for their effect.
const SIDE_EFFECT_IMPORT = {
  selector: 'ImportDeclaration[specifiers.length=0]:not([source.value=/\\.css$|^prismjs\\//])',
  message: 'An import that names nothing runs a module for its side effects. Export what the importer needs, and import that.',
};

// A module keeps no state of its own: what changes is a field of the object that owns it, or an argument. So it
// declares no `let`, and no `Map` or `Set` made empty to be filled later. (A `WeakMap` keyed by an argument, a memo, is
// neither.)
const EMPTY_COLLECTION = 'VariableDeclaration > VariableDeclarator > NewExpression[callee.name=/^(Map|Set)$/][arguments.length=0]';
const MODULE_STATE = {
  selector: ['VariableDeclaration[kind="let"]', EMPTY_COLLECTION]
    .flatMap((declared) => [`Program > ${declared}`, `Program > ExportNamedDeclaration > ${declared}`]).join(', '),
  message: 'A module holds no state: make it a field of the object that owns it, or pass it in.',
};
// The modeler has state the whole page shares (the notices, the settings, the open menu), which no object owns.
const PAGE_STATE = {
  selector: MODULE_STATE.selector,
  message: 'A module holds no state: what belongs to the open study is a field of the editor (app/editor/port.ts), and what the whole page shares is a `cell` (app/cell.ts).',
};
// Boot keeps the features after every module has loaded, so a point is read when it is needed, never as a module loads.
const CONTRIBUTIONS_AT_LOAD = {
  selector: 'CallExpression[callee.name="contributions"]:not(:function CallExpression)',
  message: 'contributions() is empty until boot has run: read a point inside the function or component that needs it.',
};

// A type the code names is named through its map (packages/core/src/constants.ts: `BPMN`, `BPMNDI`, `STUDYFLOW`, `PROV`),
// which lists each once: a slip in a name does not compile, where a slip in a literal reads as a type nothing has. A
// type position may spell one out, and so may a spec, which says the spelling itself.
const LISTED_TYPE = '/^(bpmn|bpmndi|studyflow|prov):[A-Z][A-Za-z0-9]*$/';
const TYPE_NAME = {
  selector: `:not(TSLiteralType) > Literal[value=${LISTED_TYPE}], TemplateLiteral[expressions.length=0] > TemplateElement[value.raw=${LISTED_TYPE}]`,
  message: 'Name a type through the map that lists it (@core/constants): `BPMN.Task`, `BPMNDI.BPMNShape`, `STUDYFLOW.Study`, `PROV.Activity`.',
};

// A qualified name (`bpmn:Task`) is taken apart by packages/core/src/naming.ts alone, so a prefix and a local name are
// the same thing wherever they are read. A split at a colon of something else (a ratio, a place in a run) says what it
// is, in the comment that turns this off for its line.
const NAME_SPLIT = {
  selector: 'CallExpression[callee.property.name=/^(split|indexOf|lastIndexOf)$/][arguments.length=1][arguments.0.value=":"], CallExpression[callee.property.name="split"][arguments.0.regex.pattern=":"]',
  message: 'Take a qualified name apart through @core/naming (`toPrefix`, `toLocalName`, `splitQName`).',
};
// What every source file holds to about names.
const NAMES = [TYPE_NAME, NAME_SPLIT];

// A colour of the chrome is a token of the theme (assets/css/app.css), which names it by what it is for: a Tailwind
// palette class, black or white at some strength, or a colour written out in a class, typed where it is used, is a
// second owner of that colour. A shadow's own black is the shadow's.
const PALETTE = 'slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose';
const COLOURED = '(text|bg|border(-[trblxy])?|ring|ring-offset|divide|outline|fill|stroke|placeholder|decoration|accent|caret|from|via|to)';
const PALETTE_CLASS = `/(^|[\\s:])${COLOURED}-(${PALETTE})-[0-9]{2,3}(?![\\w-])/`;
const BLACK_OR_WHITE = `/(^|[\\s:])${COLOURED}-(black|white)(?![\\w-])/`;
const WRITTEN_COLOUR = `/(^|[\\s:])${COLOURED}-\\[(#|rgb)/`;
const THEME_COLOUR = {
  selector: [PALETTE_CLASS, BLACK_OR_WHITE, WRITTEN_COLOUR].flatMap((pattern) => [`Literal[value=${pattern}]`, `TemplateElement[value.raw=${pattern}]`]).join(', '),
  message: 'A colour of the chrome or the runner is the theme\'s (assets/css/app.css): `text-ink-muted`, `bg-hovered`, `border-line`, `text-danger-700`, `bg-runner-accent`. Add a token there when none says what this one is for.',
};

// The words an app shows go through `t` (src/i18n.ts in the modeler and the browser runner), written in English where
// they are used and listed in the app's src/locales/en.json, which is what a translator translates. Words are a
// capitalised word or two words together; an id, a class or a key is neither.
const CLASSES = '(text-|bg-|border|flex|items-|justify-|gap-|font-|[pm][trblxy]?-|[wh]-|min-|max-|rounded|grid|leading-|tracking-|line-clamp|truncate|shrink|inline|block|absolute|relative|ring|shadow|cursor-|transition|opacity-|z-)';
const WORDS = `/^(?!.*(^|\\s)${CLASSES})([A-Z][a-z]|.*[a-z]{2,}([ ,:;]|\\. ) ?[a-z]{2,})/`;
const SHOWN = '/^(title|aria-label|placeholder|alt|label|help|hint|description|heading|caption|summary|tooltip|message|empty|subtitle|detail)$/';
// A text is the value itself, or a branch of a choice between two (`a ? 'One' : 'Other'`, `a && 'One'`, `() => 'One'`).
const textIn = (holder) => ['Literal', 'TemplateLiteral > TemplateElement', 'ConditionalExpression > Literal',
  'ConditionalExpression > TemplateLiteral > TemplateElement', 'LogicalExpression > Literal', 'ArrowFunctionExpression > Literal',
  'ArrowFunctionExpression > TemplateLiteral > TemplateElement', 'ArrowFunctionExpression > ConditionalExpression > Literal']
  .map((path) => `${holder} > ${path}`)
  .map((selector) => selector.replace(/(Literal|TemplateElement)$/, (node) => (node === 'Literal' ? `Literal[value=${WORDS}]` : `TemplateElement[value.raw=${WORDS}]`)));
const TEXT_IN_CODE = {
  selector: [
    `JSXText[value=${WORDS}]`,
    ...textIn(`JSXAttribute[name.name=${SHOWN}]`),
    ...textIn(`JSXAttribute[name.name=${SHOWN}] > JSXExpressionContainer`),
    ...textIn(':matches(JSXElement, JSXFragment) > JSXExpressionContainer'),
    ...textIn(`:matches(Property[key.name=${SHOWN}], Property[key.value=${SHOWN}])`),
    `CallExpression[callee.name=/^(notify|confirm|alert)$/] > :matches(Literal[value=/ /], TemplateLiteral)`,
    `CallExpression[callee.property.name=/^(confirm|alert)$/] > :matches(Literal[value=/ /], TemplateLiteral)`,
  ].join(', '),
  message: 'Words an app shows go through `t` (src/i18n.ts): `t(\'Last saved {when}\', { when })`, with the text listed in src/locales/en.json.',
};

// The CLI's entry (packages/cli/src/cli.ts) reads the process once (its environment, its working directory, its id, the
// user's home) and hands each command, the desktop app and the local runtime what they use.
const ENTRYS_OWN = 'Only the CLI\'s entry (packages/cli/src/cli.ts) reads the process and the user\'s home; take what you need as a parameter.';

export default [
  // `.claude/worktrees` holds other checkouts of this repo, each linted in its own.
  { ignores: ['dist', '**/dist', 'docs', 'playwright-report', 'test-results', 'coverage', '.claude'] },
  // The repo's JavaScript is Node scripts: the release, the example renderer, the Electron shell, a dev proxy.
  {
    files: ['**/*.mjs'],
    languageOptions: { globals: globals.node },
    rules: js.configs.recommended.rules,
  },

  ...tseslint.configs.recommended.map((config) => ({
    ...config,
    files: ['**/*.{ts,tsx}'],
  })),
  {
    files: ['**/*.{ts,tsx}'],
    languageOptions: {
      globals: globals.browser,
      parserOptions: { ecmaFeatures: { jsx: true }, sourceType: 'module' },
    },
    rules: {
      // `tsc --noUnusedLocals` already reports these program-wide.
      '@typescript-eslint/no-unused-vars': 'off',
      // The moddle boundary is untyped; a thousand warnings nobody reads is worse than none.
      '@typescript-eslint/no-explicit-any': 'off',
    },
  },

  {
    files: ['packages/modeler/src/**/*.{ts,tsx}', 'packages/runtime-browser/src/**/*.{ts,tsx}', 'skills/*/browser/**/*.{ts,tsx}', 'skills/*/modeler/**/*.{ts,tsx}'],
    plugins: { 'react-hooks': reactHooks },
    rules: reactHooks.configs['recommended-latest'].rules,
  },
  // Each app may import itself but not the other.
  {
    files: ['packages/modeler/src/**/*.{ts,tsx}', 'skills/*/modeler.ts', 'skills/*/modeler/**/*.{ts,tsx}'],
    rules: { 'no-restricted-imports': ['error', { patterns: MODELER_IMPORTS }] },
  },
  // The modeler's core imports none of its features. These blocks replace the one above for their files, so they
  // carry its patterns too.
  {
    files: ['packages/modeler/src/app/**/*.{ts,tsx}'],
    ignores: REACHING_PAST,
    rules: {
      'no-restricted-imports': ['error', {
        paths: [FEATURE_LIST],
        patterns: [...MODELER_IMPORTS, { group: ['@modeler/features/**', '!@modeler/features/index.ts'], message: CORE_IMPORTS_NO_FEATURE }],
      }],
    },
  },
  // A feature reaches another only through that feature's index.ts, and a skill's modeler code reaches one so too.
  ...FEATURE_NAMES.map((name) => ({
    files: [`${FEATURES}/${name}/**/*.{ts,tsx}`],
    ignores: REACHING_PAST,
    rules: {
      'no-restricted-imports': ['error', {
        paths: THE_ENTRYS,
        patterns: [...MODELER_IMPORTS, { group: [...PAST_AN_INDEX, `!@modeler/features/${name}/**`], message: THROUGH_ITS_INDEX }],
      }],
    },
  })),
  {
    files: ['skills/*/modeler.ts', 'skills/*/modeler/**/*.{ts,tsx}'],
    ignores: REACHING_PAST,
    rules: {
      'no-restricted-imports': ['error', { paths: THE_ENTRYS, patterns: [...MODELER_IMPORTS, { group: PAST_AN_INDEX, message: THROUGH_ITS_INDEX }] }],
    },
  },
  {
    // The browser runtime, and a skill's `browser/` folder, one of its node modules.
    files: ['packages/runtime-browser/src/**/*.{ts,tsx}', 'skills/*/browser/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': ['error', {
        patterns: [
          { group: ['@modeler/*'], message: 'runner/ may not import from modeler/. Move shared code into packages/core/.' },
        ],
      }],
    },
  },

  // The canvas draws in the document it is handed: a view in its container's, a picture in the one `renderSvg` is
  // given. So two pages (a frame, jsdom beside a browser) never share one.
  {
    files: ['packages/canvas/src/**/*.ts'],
    rules: {
      'no-restricted-globals': ['error', { name: 'document', message: 'The canvas draws in the document it is handed: a container\'s `ownerDocument`, or the one a picture is given.' }],
    },
  },

  // The canvas's study/ is the part that runs without a DOM (Node, tests, the CLI): it imports only itself and core,
  // and names no DOM global.
  {
    files: ['packages/canvas/src/study/**/*.ts'],
    rules: {
      'no-restricted-imports': ['error', {
        patterns: [
          { group: ['@canvas/*', '!@canvas/study'], message: 'study/ runs without a DOM: import only study/ and @core.' },
        ],
      }],
      'no-restricted-globals': ['error',
        ...['document', 'window', 'navigator', 'getComputedStyle', 'requestAnimationFrame', 'ResizeObserver', 'XMLSerializer',
          'DOMParser', 'Node', 'Element', 'HTMLElement', 'SVGElement', 'Event'].map((name) => ({
          name, message: 'study/ runs without a DOM; drawing and input belong to render/, interaction/ and view/.',
        })),
      ],
    },
  },

  // A view writes only through the study: its verbs, and `settle` for what a gesture moved in place. The mutator is
  // study/'s own, and so is keeping a caption in step with its owner.
  {
    files: ['packages/canvas/src/**/*.ts'],
    ignores: ['packages/canvas/src/study/**'],
    rules: {
      'no-restricted-imports': ['error', {
        patterns: [{ group: ['@canvas/study/mutator.ts'], message: 'A view writes through the study (its verbs, settle), never the mutator.' }],
        paths: [
          { name: '@canvas/study/Study.ts', importNames: ['studyMutator'], message: 'A view writes through the study (its verbs, settle), never the mutator.' },
          { name: '@canvas/study/labels.ts', importNames: ['syncLabel', 'mintLabel', 'dropLabel'], message: 'A view reads an element\'s caption (`element.label`); the study keeps it in step.' },
        ],
      }],
    },
  },

  // The <studyflow-canvas> element is built on the canvas's index alone: what it needs, any host has.
  {
    files: ['packages/canvas/src/element.ts'],
    rules: {
      'no-restricted-imports': ['error', {
        patterns: [{ regex: '^(?!\\./index\\.ts$)', message: 'element.ts is built on the index alone: export what it needs there.' }],
      }],
    },
  },

  {
    files: ['packages/core/src/**/*.ts'],
    rules: {
      'no-restricted-imports': ['error', {
        patterns: [
          { group: ['react', 'react-dom', 'react/*', 'react-dom/*'], message: 'core/ is the shared framework-free model: no React.' },
          { group: ['bpmn-js', 'bpmn-js/*', 'diagram-js', 'diagram-js/*'], message: 'core/ is the shared framework-free model: no bpmn-js or diagram-js.' },
          { group: ['@modeler/*', '@runner/*'], message: 'core/ may not depend on either app.' },
        ],
      }],
      // Import bans miss services passed in as `any`; ban the names too.
      'no-restricted-syntax': ['error', BPMN_JS_SERVICES, SIDE_EFFECT_IMPORT, MODULE_STATE, ...NAMES],
    },
  },
  {
    files: ['packages/core/src/**/*.ts'],
    ignores: ['packages/core/src/document/**'],
    rules: { 'no-restricted-syntax': ['error', BPMN_JS_SERVICES, MODDLE, SIDE_EFFECT_IMPORT, MODULE_STATE, ...NAMES] },
  },
  {
    files: ['packages/core/src/engine/**/*.ts', 'packages/core/src/checks/**/*.ts'],
    ignores: ['packages/core/src/engine/machine.ts'],
    rules: {
      'no-restricted-properties': ['error',
        { object: 'Date', property: 'now', message: HOSTS_OWN },
        { object: 'performance', property: 'now', message: HOSTS_OWN },
        { object: 'Math', property: 'random', message: HOSTS_OWN },
      ],
      'no-restricted-globals': ['error', ...['setTimeout', 'setInterval', 'setImmediate'].map((name) => ({ name, message: HOSTS_OWN }))],
      'no-restricted-syntax': ['error', BPMN_JS_SERVICES, MODDLE, SIDE_EFFECT_IMPORT, MODULE_STATE, NO_ARG_DATE, ...NAMES],
    },
  },
  // The one file that writes a type's name out, and the one that takes a name apart.
  {
    files: ['packages/core/src/constants.ts'],
    rules: { 'no-restricted-syntax': ['error', BPMN_JS_SERVICES, MODDLE, SIDE_EFFECT_IMPORT, MODULE_STATE, NAME_SPLIT] },
  },
  {
    files: ['packages/core/src/naming.ts'],
    rules: { 'no-restricted-syntax': ['error', BPMN_JS_SERVICES, MODDLE, SIDE_EFFECT_IMPORT, MODULE_STATE, TYPE_NAME] },
  },
  {
    files: ['packages/*/src/**/*.{ts,tsx}', 'skills/**/*.{ts,tsx}'],
    ignores: ['packages/core/src/**', 'skills/*/tests/**'],
    rules: { 'no-restricted-syntax': ['error', MODDLE, SIDE_EFFECT_IMPORT, ...NAMES] },
  },
  // The browser runner's screens take their colours from the theme too.
  {
    files: ['packages/runtime-browser/src/**/*.{ts,tsx}', 'skills/*/browser/**/*.{ts,tsx}'],
    rules: { 'no-restricted-syntax': ['error', MODDLE, SIDE_EFFECT_IMPORT, THEME_COLOUR, ...NAMES] },
  },
  {
    files: ['packages/runtime-browser/src/**/*.{ts,tsx}'],
    ignores: ['**/styles.ts'],
    rules: { 'no-restricted-syntax': ['error', MODDLE, SIDE_EFFECT_IMPORT, THEME_COLOUR, TEXT_IN_CODE, ...NAMES] },
  },
  {
    files: ['packages/canvas/src/**/*.ts'],
    rules: {
      'no-restricted-properties': ['error',
        { object: 'Date', property: 'now', message: STUDYS_OWN },
        { object: 'performance', property: 'now', message: STUDYS_OWN },
        { object: 'Math', property: 'random', message: STUDYS_OWN },
      ],
      'no-restricted-syntax': ['error', MODDLE, SIDE_EFFECT_IMPORT, MODULE_STATE, { ...NO_ARG_DATE, message: STUDYS_OWN }, ...NAMES],
    },
  },
  {
    files: ['packages/modeler/src/**/*.{ts,tsx}', 'skills/*/modeler.ts', 'skills/*/modeler/**/*.{ts,tsx}'],
    rules: { 'no-restricted-syntax': ['error', MODDLE, SIDE_EFFECT_IMPORT, PAGE_STATE, CONTRIBUTIONS_AT_LOAD, THEME_COLOUR, ...NAMES] },
  },
  // The modeler's words are its language file's; an export's own text (draw.io's, LinkML's) is the file's.
  {
    files: ['packages/modeler/src/**/*.{ts,tsx}'],
    ignores: ['packages/modeler/src/features/drawio/drawio.ts', 'packages/modeler/src/features/linkml/linkml.ts', 'packages/modeler/src/features/provenance/records.ts', '**/styles.ts', 'packages/modeler/src/app/icons.ts'],
    rules: { 'no-restricted-syntax': ['error', MODDLE, SIDE_EFFECT_IMPORT, PAGE_STATE, CONTRIBUTIONS_AT_LOAD, THEME_COLOUR, TEXT_IN_CODE, ...NAMES] },
  },
  // The provenance's lanes are a categorical palette of their own: each lane's class beside its hex, which the replay's
  // SVG token is drawn in.
  {
    files: ['packages/modeler/src/features/provenance/records.ts'],
    rules: { 'no-restricted-syntax': ['error', MODDLE, SIDE_EFFECT_IMPORT, PAGE_STATE, CONTRIBUTIONS_AT_LOAD, ...NAMES] },
  },
  {
    files: ['packages/cli/src/**/*.ts', 'packages/desktop/*.ts', 'packages/runtime-local/src/**/*.ts'],
    ignores: ['packages/cli/src/cli.ts'],
    rules: {
      'no-restricted-properties': ['error', ...['env', 'cwd', 'pid'].map((property) => ({ object: 'process', property, message: ENTRYS_OWN }))],
      'no-restricted-imports': ['error', { paths: [{ name: 'node:os', importNames: ['homedir'], message: ENTRYS_OWN }] }],
    },
  },
  // An e2e spec takes `test` from tests/e2e.ts, whose fixture is how `npm run coverage` sees what the browser ran.
  {
    files: ['**/*.spec.ts'],
    ignores: ['**/*.unit.spec.ts', '**/*.webkit.spec.ts'],
    rules: {
      'no-restricted-imports': ['error', {
        paths: [{ name: '@playwright/test', importNames: ['test'], message: 'An e2e spec takes `test` from tests/e2e.ts (`@tests/e2e`), so `npm run coverage` records what its pages run.' }],
      }],
    },
  },
]
