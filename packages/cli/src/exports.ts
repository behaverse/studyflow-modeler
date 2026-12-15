import { writeFileSync } from 'node:fs';

import type { RunEvent } from '@core/engine';
import { readRecord } from '@cli/record';
import { ocelOf } from '@runtime-local/ocel';
import { provOf } from '@runtime-local/w3c';

function written(events: RunEvent[], text: string, as: string, output: string | undefined): string {
  if (!output) return text;
  writeFileSync(output, text.endsWith('\n') ? text : `${text}\n`);
  return `${output}: ${events.filter((event) => event.event === 'started').length} run(s) as ${as}`;
}

/** In Turtle. */
export function prov(record: string, output?: string): string {
  const events = readRecord(record);
  return written(events, provOf(events), 'W3C PROV', output);
}

/** In JSON. */
export function ocel(record: string, output?: string): string {
  const events = readRecord(record);
  const log = ocelOf(events);
  return written(events, JSON.stringify(log, null, 1), `OCEL 2.0, ${log.events.length} events on ${log.objects.length} objects`, output);
}
