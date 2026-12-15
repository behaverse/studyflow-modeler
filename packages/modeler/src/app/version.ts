/** Vite writes it in (`vite.shared.ts`); `import.meta` reads only under Vite, so no module a unit spec imports may import this. */
export const APP_VERSION: string = import.meta.env.APP_VERSION;

/** The modeler, as a record names the tool that wrote it. */
export const TOOL = `studyflow-modeler/${APP_VERSION}`;
