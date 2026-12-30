/**
 * What the player just typed into a code input's hidden field.
 *
 * The app empties that field after every change, but React Native ignores the command when another
 * key press has already happened. So `text` is either everything the field held plus what is new, or
 * only what is new.
 *
 * @param text what the field holds now
 * @param held what it held at the change before this one
 * @param lastKey the last key pressed (`onKeyPress`), or null
 * @param length how many characters a whole code has
 */
export function newlyTyped(text: string, held: string, lastKey: string | null, length: number): string {
  // "12" → "1" is either a deletion, or a 1 typed into the emptied field. Only the key tells.
  if (lastKey === 'Backspace' && text.length < held.length && held.startsWith(text)) return '';
  const added = text.length > held.length && text.startsWith(held) ? text.slice(held.length) : text;
  // A keyboard that fills in the code puts all of it into the emptied field at once. If it starts
  // with the last typed digit, that digit is part of the code.
  return added.length > 1 && text.length >= length ? text : added;
}
