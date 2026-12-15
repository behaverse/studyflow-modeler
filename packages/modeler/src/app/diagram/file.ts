import { compoundExtensions } from '@modeler/app/diagram/formats';

/** Compound extensions count as one. */
export const filenameStem = (filename: string): string => {
  const lower = filename.toLowerCase();
  const compound = compoundExtensions().find((extension) => lower.endsWith(extension.toLowerCase()));
  if (compound) return filename.slice(0, -compound.length);
  return filename.replace(/\.[^/.]+$/, '');
};
