/**
 * The version this build carries, the repo's one, which Vite writes in (`vite.shared.ts`). A module of its own, since
 * `import.meta` is read only under Vite: a module a unit spec imports must not import this one.
 */
export const APP_VERSION: string = import.meta.env.APP_VERSION;

/** The modeler, as a record names the tool that wrote it. */
export const TOOL = `studyflow-modeler/${APP_VERSION}`;
