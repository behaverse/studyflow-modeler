import { t } from '@runner/i18n';

/** Where the participant's answers are: `safe` when closing the page loses none (they were sent, or none were given),
 * `sending` to an observer, `here` on this page alone, or `downloaded`. */
export type Answers = 'safe' | 'sending' | 'here' | 'downloaded';

export const isKept = (answers: Answers): boolean => answers === 'safe' || answers === 'downloaded';

/** What a last screen says of closing the page. */
export function closingWords(answers: Answers): string {
  if (answers === 'sending') return t('Saving your responses. Please keep this page open.');
  if (answers === 'here') return t('Your responses are only on this page. If you close it, they are lost.');
  return t('You can close this page now.');
}

/** The download's button on a last screen; none while the answers are being sent, or once they were. */
export function downloadLabel(answers: Answers): string | undefined {
  if (answers === 'here') return t('Download Your Responses');
  return answers === 'downloaded' ? t('Download Again') : undefined;
}
