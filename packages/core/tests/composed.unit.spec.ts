import { expect, test } from '@playwright/test';
import { compose, partsOf, type Composed, type Parts } from '@core/notation/composed';

const of = (template: string): Composed => ({ name: 'whole', template, parts: ['a', 'b', 'c'].map((name) => ({ name })) });

test('a composed attribute is a URI template (RFC 6570) its parts fill and are read back from; a part after an operator may be unset', () => {
  const CASES: [template: string, parts: Parts, whole: string | undefined][] = [
    ['s://{a}', { a: 'x' }, 's://x'],
    ['s://{a}', {}, undefined],
    ['s://{+a}', { a: 'x/y' }, 's://x/y'],
    ['s://{a}{#b}', { a: 'x', b: 'y/z' }, 's://x#y/z'],
    ['s://{a}{.b}', { a: 'x', b: 'y' }, 's://x.y'],
    ['s://{a}{/b}{/c}', { a: 'x', b: 'y' }, 's://x/y'],
    ['s://{a}{;b}', { a: 'x', b: 'y' }, 's://x;b=y'],
    ['s://{a}{?b}{&c}', { a: 'x', b: 'y', c: 'z' }, 's://x?b=y&c=z'],
    ['s://{a}{@b}', { a: 'x', b: '1.2' }, 's://x@1.2'],
    ['s://{a}{@b}', { a: 'x' }, 's://x'],
  ];
  for (const [template, parts, whole] of CASES) {
    expect(compose(of(template), parts), template).toBe(whole);
    if (whole) expect(partsOf(of(template), whole), template).toEqual(parts);
  }
});

test('a whole the template does not read gives no parts: another scheme, or a value the RFC would encode', () => {
  for (const whole of ['t://x', 's://x y', 's://x@1#2', undefined]) expect(partsOf(of('s://{a}{@b}'), whole), whole).toEqual({});
});
