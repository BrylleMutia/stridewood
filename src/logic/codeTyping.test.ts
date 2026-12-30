import { newlyTyped } from './codeTyping';

const LENGTH = 6;

/** Runs the field's texts through the rule, as the input does: what each change adds. */
const added = (...texts: string[]) => texts.map((text, i) => newlyTyped(text, texts[i - 1] ?? '', null, LENGTH));

describe('typing', () => {
  it('takes each text as it is when the field was emptied in between', () => {
    expect(added('1', '2', '3')).toEqual(['1', '2', '3']);
  });

  it('takes only the new digit when it was not emptied yet (#400)', () => {
    expect(added('1', '12')).toEqual(['1', '2']);
    expect(added('1', '2', '3', '4', '45')).toEqual(['1', '2', '3', '4', '5']);
    expect(added('1', '12', '123', '1234', '12345', '123456')).toEqual(['1', '2', '3', '4', '5', '6']);
  });

  it('takes both digits when two key presses arrive as one change', () => {
    expect(added('1', '123')).toEqual(['1', '23']);
  });

  it('counts a repeated digit twice, emptied or not', () => {
    expect(added('1', '1')).toEqual(['1', '1']);
    expect(added('1', '11', '111')).toEqual(['1', '1', '1']);
  });
});

describe('a text that got shorter', () => {
  it('adds nothing after backspace', () => {
    expect(newlyTyped('1', '12', 'Backspace', LENGTH)).toBe('');
    expect(newlyTyped('', '1', 'Backspace', LENGTH)).toBe('');
  });

  it('is a new digit after any other key, also when it looks like a deletion', () => {
    expect(newlyTyped('1', '12', '1', LENGTH)).toBe('1');
    expect(newlyTyped('1', '12', null, LENGTH)).toBe('1');
  });

  it('is a new digit when it is not what a deletion leaves', () => {
    expect(newlyTyped('2', '12', 'Backspace', LENGTH)).toBe('2');
  });
});

describe('a code filled in by the keyboard', () => {
  it('is taken as a whole', () => {
    expect(newlyTyped('482913', '', null, LENGTH)).toBe('482913');
  });

  it('is taken as a whole when it starts with what was typed last', () => {
    expect(newlyTyped('482913', '4', '4', LENGTH)).toBe('482913');
    expect(newlyTyped('482913', '482913', '3', LENGTH)).toBe('482913');
  });
});
