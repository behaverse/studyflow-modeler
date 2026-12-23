import { recording } from '@plugins/behaverse/browser/recording';
import { unity } from '@plugins/behaverse/browser/unity';

/** The run, recorded on the Behaverse Data Server while "Save to Behaverse server" is on. */
export const observers = [recording];

/** The builds with a web export, each its own module: today the Unity one, which refuses a task whose `implementation`
 * names another. */
export const nodes = [unity];
