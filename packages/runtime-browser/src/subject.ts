import { PARTICIPANT } from '@core/runCheck';

/** Under any of the spellings in use. */
export function readSubjectId(parameters: Record<string, string>): string | undefined {
  for (const key of ['subject_id', 'subjectId', 'participant_id', 'participantId']) {
    const value = parameters[key];
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return undefined;
}

/** `?participant=k`, 1-based: participant k draws at a random gateway what the k-th instance of a local run draws. */
export function readParticipant(parameters: Record<string, string>): number | undefined {
  const text = parameters[PARTICIPANT]?.trim();
  return text && /^0*[1-9]\d*$/.test(text) ? Number(text) : undefined;
}
