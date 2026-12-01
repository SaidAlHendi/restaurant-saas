/** Suggested cash tender amounts (minor units), including exact due and common round-ups. */
export function quickTenderAmounts(dueMinor: number): number[] {
  if (dueMinor <= 0) {
    return [];
  }
  const candidates = new Set<number>([dueMinor]);
  const steps = [100, 500, 1000, 5000, 10000, 20000, 50000, 100000];
  for (const step of steps) {
    const rounded = Math.ceil(dueMinor / step) * step;
    if (rounded >= dueMinor) {
      candidates.add(rounded);
    }
  }
  return [...candidates].sort((a, b) => a - b).slice(0, 4);
}

export function cashChangeMinor(tenderedMinor: number, dueMinor: number): number {
  return Math.max(0, tenderedMinor - dueMinor);
}

export type NumpadKey = '0' | '1' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9' | '.' | 'back' | 'clear';

const MAX_INTEGER_DIGITS = 9;

/** Minor units -> editable plain text ("1610" with 2 digits -> "16.1"). */
export function minorToNumpadText(minor: number, digits: number): string {
  if (minor <= 0) {
    return '';
  }
  const value = minor / 10 ** digits;
  return String(Number(value.toFixed(digits)));
}

/** Editable numpad text -> minor units; empty or "." means nothing entered yet. */
export function numpadTextToMinor(text: string, digits: number): number | null {
  if (text === '' || text === '.') {
    return null;
  }
  const [whole = '0', fraction = ''] = text.split('.');
  const padded = fraction.padEnd(digits, '0').slice(0, digits);
  return Number(whole === '' ? '0' : whole) * 10 ** digits + (padded === '' ? 0 : Number(padded));
}

/** One key press on the cash keypad. Rejects a second ".", extra decimals and absurdly long amounts. */
export function applyNumpadKey(text: string, key: NumpadKey, digits: number): string {
  if (key === 'clear') {
    return '';
  }
  if (key === 'back') {
    return text.slice(0, -1);
  }
  if (key === '.') {
    if (digits === 0 || text.includes('.')) {
      return text;
    }
    return text === '' ? '0.' : `${text}.`;
  }
  const [whole = '', fraction] = text.split('.');
  if (fraction !== undefined) {
    return fraction.length >= digits ? text : `${text}${key}`;
  }
  if (whole === '0') {
    return key; // no leading zeros: "0" then "5" -> "5"
  }
  return whole.length >= MAX_INTEGER_DIGITS ? text : `${text}${key}`;
}
