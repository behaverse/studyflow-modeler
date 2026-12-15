import { BPMN } from '@core/constants';
import type { Issue } from '@core/checks';
import { quoted } from '@core/checks/graph';
import { DIGEST, digestOf } from '@core/digest';
import type { Element, StudyModel } from '@core/model/index';

/** A file registered by its content; its digest is an attribute, so the protocol digest covers it. */
type Material = { elementId?: string; label: string; uri: string; digest: string; attributes: [uri: string, digest: string] };

/** Its bytes, or why not: an error for no such file, a warning for an address that did not answer or an unread scheme. */
export type MaterialContent = Uint8Array<ArrayBuffer> | { unread: string; severity: Issue['severity'] };

function registeredMaterials(model: StudyModel): Material[] {
  const found: Material[] = [];
  const text = (element: Element, name: string): string => {
    const value = model.attribute(element, name);
    return typeof value === 'string' ? value.trim() : '';
  };
  for (const element of model.all()) {
    const attributes: Material['attributes'] | undefined = model.isA(element, BPMN.StartEvent) ? ['consentFormUri', 'consentFormDigest']
      : model.isA(element, BPMN.ItemAwareElement) ? ['uri', 'digest'] : undefined;
    const digest = attributes && text(element, attributes[1]);
    if (!attributes || !digest) continue;
    found.push({ elementId: model.ownerOf(element), label: quoted(element), uri: text(element, attributes[0]), digest, attributes });
  }
  return found;
}

/** `read` does the I/O. A mismatch names the content's digest, so an author registers a material by pasting it. */
export async function checkMaterials(model: StudyModel, read: (uri: string) => Promise<MaterialContent>): Promise<{ issues: Issue[]; note?: string }> {
  const issues: Issue[] = [];
  let matched = 0;
  for (const { elementId, label, uri, digest, attributes: [uriName, digestName] } of registeredMaterials(model)) {
    const report = (severity: Issue['severity'], message: string): void => { issues.push({ severity, elementId, message }); };
    if (!uri) {
      report('error', `${label} registers a ${digestName} of nothing: set ${uriName}, or drop ${digestName}`);
      continue;
    }
    // A placeholder is read at run time, and a consent form's path from the site's root is the page's to serve.
    if (uri.includes('{') || (uriName === 'consentFormUri' && uri.startsWith('/'))) {
      report('warning', `${label} registers ${uri}, which ${uri.includes('{') ? 'is read at run time' : 'the site that runs the study serves'}, so its content was not checked against ${digestName}`);
      continue;
    }
    const content = await read(uri);
    if (!(content instanceof Uint8Array)) {
      report(content.severity, `${label} registers ${uri} by its ${digestName}, and ${content.unread}`);
      continue;
    }
    const actual = await digestOf(content);
    if (actual === digest) {
      matched += 1;
      continue;
    }
    report('error', DIGEST.test(digest)
      ? `${label} registers ${uri} as ${digest.slice(0, 19)}…, and its content is ${actual}: restore the registered content, or register this one with ${digestName}: ${actual}`
      : `${label} registers ${uri} by ${JSON.stringify(digest)}, which is not a digest (\`sha256:\` and 64 lowercase hex digits): its content is ${actual}, registered with ${digestName}: ${actual}`);
  }
  const note = matched === 0 ? undefined : matched === 1 ? 'the registered material matches its digest' : `the ${matched} registered materials match their digests`;
  return { issues, note };
}
