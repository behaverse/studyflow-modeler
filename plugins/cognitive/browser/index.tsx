// The cognitive plugin's screens in the browser runtime.
import { instruction } from '@plugins/cognitive/browser/instruction';
import { questionnaire } from '@plugins/cognitive/browser/questionnaire';
import { rest } from '@plugins/cognitive/browser/rest';

export const nodes = [instruction, questionnaire, rest];
