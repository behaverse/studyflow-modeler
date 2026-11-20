// The cognitive skill's screens in the browser runtime.
import { instruction } from '@skills/cognitive/browser/instruction';
import { questionnaire } from '@skills/cognitive/browser/questionnaire';
import { rest } from '@skills/cognitive/browser/rest';

export const nodes = [instruction, questionnaire, rest];
