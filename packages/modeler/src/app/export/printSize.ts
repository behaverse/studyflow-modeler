/** A diagram unit is a fixed length on paper (a 36-unit event prints 7.2 mm across), so a figure stays readable. */
export type PrintSize = { widthMm: number; dpi: number };

export const MM_PER_UNIT = 0.2;
export const DEFAULT_DPI = 300;

/** The width on paper of a drawing `units` wide, to a tenth of a millimetre. */
export const widthOnPaper = (units: number): number => Math.round(units * MM_PER_UNIT * 10) / 10;

export const pixelsAcross = (widthMm: number, dpi: number): number => Math.max(1, Math.round((widthMm / 25.4) * dpi));
