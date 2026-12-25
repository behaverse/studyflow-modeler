import { expect, test } from '@playwright/test';

import { Study } from '@canvas/index.ts';
import type { Editor } from '@modeler/app/editor/port';
import { publishedNameOf } from '@plugins/behaverse/account';
import { publishStudy } from '@plugins/behaverse/modeler/publish';
import { freshMetamodel } from '@tests/schemas';

const FILE = `id: pilot
schemas:
  studyflow: https://w3id.org/studyflow/core
`;
const LAB = `Lab:
  type: Process
  elements:
    Start: { type: StartEvent }
`;
const POOLS = `Pools:
  type: Collaboration
  studyflow:Study: {}
  participants:
    Person: { processRef: Lab }
`;

test('publishing posts the study under its name, encoded as one path segment, and writes the name in what is sent and, once the server has it, in the open study', async () => {
  const metamodel = freshMetamodel();
  const CASES: { label: string; text: string; status?: number; opened?: string; said?: RegExp; kept?: string }[] = [
    { label: 'a new study', text: FILE + LAB, kept: 'pilot 2/b?' },
    { label: 'a study of pools', text: FILE + POOLS + LAB, kept: 'pilot 2/b?' },
    { label: 'refused, a study keeps the name it has', text: `${FILE}${LAB}  publishedName: pilot-1\n`, status: 500, said: /HTTP 500/, kept: 'pilot-1' },
    { label: 'a name that another account has published', text: FILE + LAB, status: 409, said: /another account/i },
    { label: 'another study opened before the answer is not named', text: FILE + LAB, opened: FILE + POOLS + LAB },
  ];
  const fetchBefore = globalThis.fetch;
  try {
    for (const { label, text, status = 200, opened, said, kept } of CASES) {
      const study = await Study.open(text, { metamodel });
      const posted: { url: string; body: string }[] = [];
      globalThis.fetch = (async (url: string, init: RequestInit) => {
        posted.push({ url, body: String(init.body) });
        if (opened) await study.load(opened);
        return new Response(null, { status });
      }) as typeof fetch;

      const publishing = publishStudy({ study } as unknown as Editor, 'pilot 2/b?', 'k');
      await (said ? expect(publishing, label).rejects.toThrow(said) : publishing);
      expect(posted.map(({ url }) => url), label).toEqual(['https://api.behaverse.org/v1/studies/pilot%202%2Fb%3F/studyflow']);
      const warnings: string[] = [];
      const sent = await Study.open(posted[0].body, { metamodel, onWarning: (warning) => warnings.push(warning) });
      expect([publishedNameOf(sent.model), warnings], `${label}: what is sent`).toEqual(['pilot 2/b?', []]);
      expect(publishedNameOf(study.model), label).toBe(kept);
    }
  } finally {
    globalThis.fetch = fetchBefore;
  }
});
