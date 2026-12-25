/** The question a study with changes in no file asks before another opens in its place; `UnsavedQuestion.tsx` is its dialog. */
import { cell, useCell } from '@modeler/app/cell';

type Answer = (mayReplace: boolean) => void;

const question = cell<Answer | null>(null);

/** One question at a time: opening another study meanwhile answers no to the first. */
export function mayReplaceStudy(): Promise<boolean> {
  question.get()?.(false);
  return new Promise((resolve) => {
    const answer: Answer = (mayReplace) => {
      // A save that ends after its question was answered leaves a later one up.
      if (question.get() === answer) question.set(null);
      resolve(mayReplace);
    };
    question.set(answer);
  });
}

export const useUnsavedQuestion = (): Answer | null => useCell(question);

/** While it is up, the study it asks about stays the one on the canvas. */
export const asksAboutUnsaved = (): boolean => question.get() !== null;
