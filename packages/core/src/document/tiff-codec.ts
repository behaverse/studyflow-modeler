/* Writes the TIFF journals ask for; reads either byte order and rewrites tags without decoding a pixel. */

export const TAG = {
  imageWidth: 256,
  imageLength: 257,
  bitsPerSample: 258,
  compression: 259,
  photometric: 262,
  imageDescription: 270,
  stripOffsets: 273,
  samplesPerPixel: 277,
  rowsPerStrip: 278,
  stripByteCounts: 279,
  xResolution: 282,
  yResolution: 283,
  planarConfiguration: 284,
  resolutionUnit: 296,
  tileOffsets: 324,
  tileByteCounts: 325,
  subIfds: 330,
  xmp: 700,
  exifIfd: 34665,
  gpsIfd: 34853,
  interoperabilityIfd: 40965,
} as const;

/** A tag whose value points at another directory: nothing this module writes, but nothing it may move either. */
const DIRECTORY_POINTERS = new Set<number>([TAG.subIfds, TAG.exifIfd, TAG.gpsIfd, TAG.interoperabilityIfd]);

export const TYPE = { byte: 1, ascii: 2, short: 3, long: 4, rational: 5, undefined: 7 } as const;
/** How many bytes one value of each TIFF type takes; an unknown type is kept as it is found. */
const TYPE_SIZE = [0, 1, 1, 2, 4, 8, 1, 1, 2, 4, 8, 4, 8, 4];

const LZW = 5;
const RGB = 2;
const INCH = 2;
const CENTIMETRE = 3;

/* --- reading --- */

/** The bytes a TIFF takes to say what it is and where its first directory is. */
const TIFF_HEAD = 8;

/** A byte order, then the magic 42 in it. */
export function isTiff(bytes: Uint8Array): boolean {
  if (bytes.length < TIFF_HEAD) return false;
  const little = bytes[0] === 0x49 && bytes[1] === 0x49;
  const big = bytes[0] === 0x4d && bytes[1] === 0x4d;
  return (little && bytes[2] === 42 && bytes[3] === 0) || (big && bytes[2] === 0 && bytes[3] === 42);
}

const INVALID = 'The selected file is not a valid TIFF.';

type Tiff = { bytes: Uint8Array; view: DataView; little: boolean };

export function tiffOf(content: ArrayBuffer | Uint8Array): Tiff {
  const bytes = content instanceof Uint8Array ? content : new Uint8Array(content);
  if (!isTiff(bytes)) throw new Error(INVALID);
  return { bytes, view: new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), little: bytes[0] === 0x49 };
}

const u16 = (tiff: Tiff, at: number): number => tiff.view.getUint16(at, tiff.little);
const u32 = (tiff: Tiff, at: number): number => tiff.view.getUint32(at, tiff.little);

/** `word` is the value when it fits in four bytes, else its offset. */
type Entry = { tag: number; type: number; count: number; word: Uint8Array };

type Directory = { at: number; entries: Entry[]; next: number };

const sizeOf = (entry: Entry): number => (TYPE_SIZE[entry.type] ?? 0) * entry.count;

const inline = (entry: Entry): boolean => sizeOf(entry) <= 4;

/** Meaningful only when the value does not sit in the entry. */
const offsetOf = (tiff: Tiff, entry: Entry): number => new DataView(entry.word.buffer, entry.word.byteOffset, 4).getUint32(0, tiff.little);

/** The first directory, which describes the image. */
export function directory(tiff: Tiff): Directory {
  const at = u32(tiff, 4);
  if (at + 2 > tiff.bytes.length) throw new Error(INVALID);
  const count = u16(tiff, at);
  if (at + 2 + count * 12 + 4 > tiff.bytes.length) throw new Error(INVALID);
  const entries: Entry[] = [];
  for (let i = 0; i < count; i++) {
    const entry = at + 2 + i * 12;
    entries.push({ tag: u16(tiff, entry), type: u16(tiff, entry + 2), count: u32(tiff, entry + 4), word: tiff.bytes.subarray(entry + 8, entry + 12) });
  }
  return { at, entries, next: u32(tiff, at + 2 + count * 12) };
}

export const entryOf = (dir: Directory, tag: number): Entry | undefined => dir.entries.find((entry) => entry.tag === tag);

export function valueOf(tiff: Tiff, entry: Entry): Uint8Array {
  const size = sizeOf(entry);
  if (inline(entry)) return entry.word.subarray(0, size);
  const offset = offsetOf(tiff, entry);
  if (offset + size > tiff.bytes.length) throw new Error(INVALID);
  return tiff.bytes.subarray(offset, offset + size);
}

/** Rationals as quotients. */
function numbersOf(tiff: Tiff, entry: Entry): number[] {
  const value = valueOf(tiff, entry);
  const view = new DataView(value.buffer, value.byteOffset, value.byteLength);
  const numbers: number[] = [];
  for (let i = 0; i < entry.count; i++) {
    switch (entry.type) {
      case TYPE.short: numbers.push(view.getUint16(i * 2, tiff.little)); break;
      case TYPE.long: case 13: numbers.push(view.getUint32(i * 4, tiff.little)); break;
      case TYPE.rational: numbers.push(view.getUint32(i * 8, tiff.little) / (view.getUint32(i * 8 + 4, tiff.little) || 1)); break;
      default: numbers.push(value[i]);
    }
  }
  return numbers;
}

const numberOf = (tiff: Tiff, dir: Directory, tag: number): number | undefined => {
  const entry = entryOf(dir, tag);
  return entry ? numbersOf(tiff, entry)[0] : undefined;
};

export function tiffSize(content: ArrayBuffer | Uint8Array): { width: number; height: number } {
  const tiff = tiffOf(content);
  const dir = directory(tiff);
  const width = numberOf(tiff, dir, TAG.imageWidth);
  const height = numberOf(tiff, dir, TAG.imageLength);
  if (width === undefined || height === undefined) throw new Error(INVALID);
  return { width, height };
}

/** In dots per inch; none without a resolution or a unit. */
export function tiffResolution(content: ArrayBuffer | Uint8Array): { x: number; y: number } | undefined {
  const tiff = tiffOf(content);
  const dir = directory(tiff);
  const unit = numberOf(tiff, dir, TAG.resolutionUnit) ?? INCH;
  const x = numberOf(tiff, dir, TAG.xResolution);
  if (x === undefined || !(x > 0) || (unit !== INCH && unit !== CENTIMETRE)) return undefined;
  const y = numberOf(tiff, dir, TAG.yResolution) ?? x;
  const perInch = unit === CENTIMETRE ? 2.54 : 1;
  return { x: x * perInch, y: (y > 0 ? y : x) * perInch };
}

/* --- rewriting tags --- */

export type TagValue = { type: number; data: Uint8Array };

/**
 * Where a tail of the `own` tags starts, so embedding again replaces it; undefined unless it ends the file and nothing
 * else reaches into it.
 */
function ownTailStart(tiff: Tiff, dir: Directory, own: ReadonlySet<number>): number | undefined {
  let start = dir.at;
  for (const entry of dir.entries) {
    if (own.has(entry.tag) && !inline(entry)) start = Math.min(start, offsetOf(tiff, entry));
  }
  const counts = (tag: number): number[] => {
    const entry = entryOf(dir, tag);
    return entry ? numbersOf(tiff, entry) : [];
  };
  for (const entry of dir.entries) {
    if (own.has(entry.tag)) continue;
    if (!inline(entry) && offsetOf(tiff, entry) + sizeOf(entry) > start) return undefined;
    if (DIRECTORY_POINTERS.has(entry.tag) && numbersOf(tiff, entry).some((at) => at >= start)) return undefined;
    if (entry.tag === TAG.stripOffsets || entry.tag === TAG.tileOffsets) {
      const sizes = counts(entry.tag === TAG.stripOffsets ? TAG.stripByteCounts : TAG.tileByteCounts);
      if (numbersOf(tiff, entry).some((at, i) => at + (sizes[i] ?? 0) > start)) return undefined;
    }
  }
  if (dir.next !== 0 && dir.next >= start) return undefined;
  return start;
}

/**
 * The file's own bytes stay put: new values and a new directory follow them, and the old directory stays,
 * unreferenced. A change of `undefined` drops its tag.
 */
export function withTags(content: ArrayBuffer | Uint8Array, changes: ReadonlyMap<number, TagValue | undefined>, own: ReadonlySet<number>): Uint8Array {
  const tiff = tiffOf(content);
  const dir = directory(tiff);
  const end = ownTailStart(tiff, dir, own) ?? tiff.bytes.length;

  const kept = dir.entries.filter((entry) => !changes.has(entry.tag));
  // A kept value standing in the tail being replaced is written again after it; the rest stay where they are.
  const stays = kept.filter((entry) => inline(entry) || offsetOf(tiff, entry) < end);
  const moved = kept.filter((entry) => !stays.includes(entry))
    .map((entry) => ({ tag: entry.tag, type: entry.type, count: entry.count, data: valueOf(tiff, entry).slice() }));
  const added = [...changes].flatMap(([tag, value]) => (value ? [{ tag, type: value.type, count: value.data.length, data: value.data }] : []));
  // A value longer than its entry's four bytes follows the file, each on an even offset as TIFF asks.
  let length = end + (end % 2);
  const placed = [...moved, ...added].map((value) => {
    const offset = value.data.length > 4 ? length : undefined;
    if (offset !== undefined) length += value.data.length + (value.data.length % 2);
    return { ...value, offset };
  });
  const at = length;
  const entries = [...stays, ...placed].sort((a, b) => a.tag - b.tag);
  length += 2 + entries.length * 12 + 4;

  const out = new Uint8Array(length);
  out.set(tiff.bytes.subarray(0, end));
  const view = new DataView(out.buffer);
  view.setUint32(4, at, tiff.little);
  for (const value of placed) if (value.offset !== undefined) out.set(value.data, value.offset);
  view.setUint16(at, entries.length, tiff.little);
  entries.forEach((entry, i) => {
    const cursor = at + 2 + i * 12;
    view.setUint16(cursor, entry.tag, tiff.little);
    view.setUint16(cursor + 2, entry.type, tiff.little);
    view.setUint32(cursor + 4, entry.count, tiff.little);
    if ('word' in entry) out.set(entry.word, cursor + 8);
    else if (entry.offset !== undefined) view.setUint32(cursor + 8, entry.offset, tiff.little);
    else out.set(entry.data, cursor + 8);
  });
  view.setUint32(at + 2 + entries.length * 12, dir.next, tiff.little);
  return out;
}

/** Trailing NULs dropped. */
export function textOf(tiff: Tiff, dir: Directory, tag: number): string | undefined {
  const entry = entryOf(dir, tag);
  if (!entry) return undefined;
  const value = valueOf(tiff, entry);
  let end = value.length;
  while (end > 0 && value[end - 1] === 0) end--;
  return new TextDecoder().decode(value.subarray(0, end));
}

/* --- writing --- */

/** Rows top to bottom; a pixel is 1 (grey), 3 (RGB) or 4 (RGBA) bytes. */
export type Raster = { width: number; height: number; channels: 1 | 3 | 4; pixels: Uint8Array };

/** A strip holds about this much before compression: one strip of a small image, a few dozen of a figure. */
const STRIP_BYTES = 1 << 20;

/** Whole when it is, else to a ten-thousandth. */
const rational = (value: number): [number, number] => (Number.isInteger(value) ? [value, 1] : [Math.round(value * 10000), 10000]);

/** An alpha is flattened on white. */
function rgbRows(raster: Raster, from: number, to: number): Uint8Array {
  const { width, channels, pixels } = raster;
  const out = new Uint8Array((to - from) * width * 3);
  const count = (to - from) * width;
  let read = from * width * channels;
  for (let i = 0, write = 0; i < count; i++, write += 3) {
    if (channels === 1) {
      out[write] = out[write + 1] = out[write + 2] = pixels[read++];
    } else if (channels === 3) {
      out[write] = pixels[read++];
      out[write + 1] = pixels[read++];
      out[write + 2] = pixels[read++];
    } else {
      const alpha = pixels[read + 3];
      const white = 255 * (255 - alpha) + 127;
      out[write] = (pixels[read] * alpha + white) / 255;
      out[write + 1] = (pixels[read + 1] * alpha + white) / 255;
      out[write + 2] = (pixels[read + 2] * alpha + white) / 255;
      read += 4;
    }
  }
  return out;
}

/** Little-endian 8-bit RGB in LZW strips; the study goes in after, with {@link embedStudyflowIntoTiff}. */
export function encodeTiff(raster: Raster, dpi: number | { x: number; y: number }): Uint8Array {
  const { width, height } = raster;
  if (!(width > 0 && height > 0) || raster.pixels.length < width * height * raster.channels) throw new Error('The image has no pixels to write.');
  const resolution = typeof dpi === 'number' ? { x: dpi, y: dpi } : dpi;
  const rowsPerStrip = Math.max(1, Math.min(height, Math.floor(STRIP_BYTES / (width * 3))));
  const strips: Uint8Array[] = [];
  for (let row = 0; row < height; row += rowsPerStrip) strips.push(lzwEncode(rgbRows(raster, row, Math.min(height, row + rowsPerStrip))));

  // The strips first, then the values too long for their entries, then the directory, last: a tag rewrite then has
  // nothing beyond its reach to keep.
  let length = TIFF_HEAD;
  const stripOffsets = strips.map((strip) => {
    const offset = length;
    length += strip.length + (strip.length % 2);
    return offset;
  });
  const values: Array<{ tag: number; type: number; count: number; data: Uint8Array; offset?: number }> = [];
  const little = true;
  const shorts = (...numbers: number[]): Uint8Array => {
    const data = new Uint8Array(numbers.length * 2);
    numbers.forEach((n, i) => new DataView(data.buffer).setUint16(i * 2, n, little));
    return data;
  };
  const longs = (...numbers: number[]): Uint8Array => {
    const data = new Uint8Array(numbers.length * 4);
    numbers.forEach((n, i) => new DataView(data.buffer).setUint32(i * 4, n, little));
    return data;
  };
  const rationals = (value: number): Uint8Array => longs(...rational(value));
  const entry = (tag: number, type: number, count: number, data: Uint8Array): void => {
    const offset = data.length > 4 ? length : undefined;
    if (offset !== undefined) length += data.length + (data.length % 2);
    values.push({ tag, type, count, data, offset });
  };
  entry(TAG.imageWidth, TYPE.long, 1, longs(width));
  entry(TAG.imageLength, TYPE.long, 1, longs(height));
  entry(TAG.bitsPerSample, TYPE.short, 3, shorts(8, 8, 8));
  entry(TAG.compression, TYPE.short, 1, shorts(LZW));
  entry(TAG.photometric, TYPE.short, 1, shorts(RGB));
  entry(TAG.stripOffsets, TYPE.long, strips.length, longs(...stripOffsets));
  entry(TAG.samplesPerPixel, TYPE.short, 1, shorts(3));
  entry(TAG.rowsPerStrip, TYPE.long, 1, longs(rowsPerStrip));
  entry(TAG.stripByteCounts, TYPE.long, strips.length, longs(...strips.map((strip) => strip.length)));
  entry(TAG.xResolution, TYPE.rational, 1, rationals(resolution.x));
  entry(TAG.yResolution, TYPE.rational, 1, rationals(resolution.y));
  entry(TAG.planarConfiguration, TYPE.short, 1, shorts(1));
  entry(TAG.resolutionUnit, TYPE.short, 1, shorts(INCH));
  const at = length;
  length += 2 + values.length * 12 + 4;

  const out = new Uint8Array(length);
  const view = new DataView(out.buffer);
  out.set([0x49, 0x49, 42, 0]);
  view.setUint32(4, at, little);
  strips.forEach((strip, i) => out.set(strip, stripOffsets[i]));
  view.setUint16(at, values.length, little);
  values.forEach((value, i) => {
    const cursor = at + 2 + i * 12;
    view.setUint16(cursor, value.tag, little);
    view.setUint16(cursor + 2, value.type, little);
    view.setUint32(cursor + 4, value.count, little);
    if (value.offset !== undefined) {
      out.set(value.data, value.offset);
      view.setUint32(cursor + 8, value.offset, little);
    } else out.set(value.data, cursor + 8);
  });
  view.setUint32(at + 2 + values.length * 12, 0, little);
  return out;
}

/* --- LZW, as TIFF spells it --- */

const CLEAR = 256;
const END = 257;
const FIRST = 258;
/** Codes grow from 9 to 12 bits; at this many entries the table is cleared, as libtiff clears it. */
const TABLE_FULL = 4094;
/** The hash table over (prefix, byte): a prime past the table's size, so a probe always finds a slot. */
const HASH_SIZE = 9001;

/**
 * A Clear code first, codes packed most significant bit first, nine bits wide until entry 511 is in the table, then
 * ten, eleven and twelve.
 */
function lzwEncode(data: Uint8Array): Uint8Array {
  const out = new Uint8Array(Math.ceil(data.length * 1.5) + 16);
  let write = 0;
  let bits = 0;
  let held = 0;
  let width = 9;
  const emit = (code: number): void => {
    bits = (bits << width) | code;
    held += width;
    while (held >= 8) {
      out[write++] = (bits >>> (held - 8)) & 0xff;
      held -= 8;
    }
    bits &= (1 << held) - 1;
  };
  const keys = new Int32Array(HASH_SIZE).fill(-1);
  const codes = new Uint16Array(HASH_SIZE);
  let next = FIRST;

  emit(CLEAR);
  if (data.length === 0) {
    emit(END);
  } else {
    let prefix = data[0];
    for (let i = 1; i < data.length; i++) {
      const byte = data[i];
      const key = (prefix << 8) | byte;
      let slot = (Math.imul(key, 0x9e3779b1) >>> 0) % HASH_SIZE;
      while (keys[slot] !== -1 && keys[slot] !== key) slot = slot + 1 === HASH_SIZE ? 0 : slot + 1;
      if (keys[slot] === key) {
        prefix = codes[slot];
        continue;
      }
      emit(prefix);
      keys[slot] = key;
      codes[slot] = next++;
      prefix = byte;
      if (next === TABLE_FULL) {
        emit(CLEAR);
        keys.fill(-1);
        next = FIRST;
        width = 9;
      } else if (next > (1 << width) - 1) {
        width++;
      }
    }
    emit(prefix);
    emit(END);
  }
  if (held > 0) out[write++] = (bits << (8 - held)) & 0xff;
  return out.slice(0, write);
}
