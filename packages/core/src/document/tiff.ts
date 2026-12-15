import { STUDY_MIME_TYPE } from '@core/constants';
import { isPng } from '@core/document/png';
import { TAG, TYPE, directory, entryOf, textOf, tiffOf, valueOf, withTags, type TagValue } from '@core/document/tiff-codec';

/*
 * A TIFF carries the study's text in an XMP packet (tag 700), a line saying so in ImageDescription (270), and its pasted
 * images in a private tag.
 */

/** In the range TIFF leaves to anyone (65000 to 65535): each image's id, a NUL, its PNG's length, its PNG. */
const PASTED_IMAGES = 65300;

/** The tags this module owns, and rewrites as one. */
const OWN_TAGS = new Set<number>([TAG.imageDescription, TAG.xmp, PASTED_IMAGES]);

const XMP_NAMESPACE = 'http://behaverse.org/schemas/studyflow/xmp/1.0/';
/** The MIME type the PNG keys its chunk by. */
const FORMAT = STUDY_MIME_TYPE;

export type StudyflowTiffAbout = {
  id?: string;
  name?: string;
  /** The protocol digest `studyflow validate` recomputes. */
  digest: string;
  /** Program and version: `studyflow-modeler/26.11.1`. */
  creatorTool: string;
};

const escapeXml = (text: string): string => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const unescapeXml = (text: string): string => text.replace(/&(#x[0-9a-f]+|#\d+|lt|gt|amp|quot|apos);/gi, (_, name: string) => {
  switch (name.toLowerCase()) {
    case 'lt': return '<';
    case 'gt': return '>';
    case 'amp': return '&';
    case 'quot': return '"';
    case 'apos': return "'";
    default: return String.fromCodePoint(name[1] === 'x' || name[1] === 'X' ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10));
  }
});

/** Room for a tool that edits the packet in place, as the XMP specification suggests: 2 KB of whitespace before the end. */
const XMP_PADDING = Array.from({ length: 20 }, () => ' '.repeat(99)).join('\n');

function xmpPacket(studyflow: string, about: StudyflowTiffAbout): string {
  const title = about.name ?? about.id;
  return [
    '<?xpacket begin="﻿" id="W5M0MpCehiHzreSzNTczkc9d"?>',
    '<x:xmpmeta xmlns:x="adobe:ns:meta/">',
    ' <rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">',
    '  <rdf:Description rdf:about=""',
    '    xmlns:dc="http://purl.org/dc/elements/1.1/"',
    '    xmlns:xmp="http://ns.adobe.com/xap/1.0/"',
    `    xmlns:studyflow="${XMP_NAMESPACE}">`,
    '   <dc:format>image/tiff</dc:format>',
    ...(title ? [`   <dc:title><rdf:Alt><rdf:li xml:lang="x-default">${escapeXml(title)}</rdf:li></rdf:Alt></dc:title>`] : []),
    `   <xmp:CreatorTool>${escapeXml(about.creatorTool)}</xmp:CreatorTool>`,
    `   <studyflow:format>${FORMAT}</studyflow:format>`,
    `   <studyflow:digest>${escapeXml(about.digest)}</studyflow:digest>`,
    `   <studyflow:study>${escapeXml(studyflow)}</studyflow:study>`,
    '  </rdf:Description>',
    ' </rdf:RDF>',
    '</x:xmpmeta>',
    XMP_PADDING,
    '<?xpacket end="w"?>',
  ].join('\n');
}

/** The one line a tool that reads no XMP shows: ASCII, as the tag is. */
function description(about: StudyflowTiffAbout): string {
  const line = `Studyflow study ${about.id ?? about.name ?? ''}, ${about.digest}: studyflow in XMP`;
  return line.replace(/[^\x20-\x7e]/g, '?');
}

export function tiffXmp(content: ArrayBuffer | Uint8Array): string | undefined {
  const tiff = tiffOf(content);
  return textOf(tiff, directory(tiff), TAG.xmp);
}

/**
 * Under whatever prefix the packet binds to the namespace: a tool rewriting the packet may choose another, and may put
 * the study in an attribute.
 */
function studyflowInXmp(xmp: string): string | undefined {
  const prefix = new RegExp(`xmlns:([\\w.-]+)=["']${XMP_NAMESPACE}["']`).exec(xmp)?.[1];
  if (!prefix) return undefined;
  const element = new RegExp(`<${prefix}:study(?:\\s[^>]*)?>([\\s\\S]*?)</${prefix}:study>`).exec(xmp);
  if (element) return unescapeXml(element[1]);
  const attribute = new RegExp(`\\s${prefix}:study=(["'])([\\s\\S]*?)\\1`).exec(xmp);
  return attribute ? unescapeXml(attribute[2]) : undefined;
}

/** The pixels and the pasted images stay as they are. */
export function embedStudyflowIntoTiff(tiff: Uint8Array, studyflow: string, about: StudyflowTiffAbout): Uint8Array {
  const encoder = new TextEncoder();
  return withTags(tiff, new Map<number, TagValue>([
    [TAG.xmp, { type: TYPE.byte, data: encoder.encode(xmpPacket(studyflow, about)) }],
    [TAG.imageDescription, { type: TYPE.ascii, data: encoder.encode(`${description(about)}\0`) }],
  ]), OWN_TAGS);
}

export function extractStudyflowFromTiff(content: ArrayBuffer | Uint8Array): string {
  const xmp = tiffXmp(content);
  const studyflow = xmp === undefined ? undefined : studyflowInXmp(xmp);
  if (studyflow === undefined) throw new Error('The selected TIFF file does not contain embedded Studyflow.');
  return studyflow;
}

/** Replaces whatever images the TIFF carried. */
export function embedPastedImagesIntoTiff(tiff: Uint8Array, images: ReadonlyMap<string, Uint8Array>): Uint8Array {
  const records: Uint8Array[] = [];
  for (const [id, bytes] of images) {
    const name = new TextEncoder().encode(id);
    const record = new Uint8Array(name.length + 5 + bytes.length);
    record.set(name, 0);
    new DataView(record.buffer).setUint32(name.length + 1, bytes.length);
    record.set(bytes, name.length + 5);
    records.push(record);
  }
  const data = new Uint8Array(records.reduce((total, record) => total + record.length, 0));
  let offset = 0;
  for (const record of records) {
    data.set(record, offset);
    offset += record.length;
  }
  return withTags(tiff, new Map([[PASTED_IMAGES, images.size === 0 ? undefined : { type: TYPE.undefined, data }]]), OWN_TAGS);
}

/** A record that holds no PNG is passed over. */
export function extractPastedImagesFromTiff(content: ArrayBuffer | Uint8Array): Map<string, Uint8Array> {
  const tiff = tiffOf(content);
  const images = new Map<string, Uint8Array>();
  const entry = entryOf(directory(tiff), PASTED_IMAGES);
  if (!entry) return images;
  const data = valueOf(tiff, entry);
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  let offset = 0;
  while (offset < data.length) {
    const idEnd = data.indexOf(0, offset);
    if (idEnd < 0 || idEnd + 5 > data.length) break;
    const length = view.getUint32(idEnd + 1);
    const bytes = data.slice(idEnd + 5, idEnd + 5 + length);
    if (bytes.length < length) break;
    if (idEnd > offset && isPng(bytes)) images.set(new TextDecoder().decode(data.subarray(offset, idEnd)), bytes);
    offset = idEnd + 5 + length;
  }
  return images;
}
