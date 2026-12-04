import { describe, expect, it } from 'vitest';

import {
  applyNumpadKey,
  cashChangeMinor,
  minorToNumpadText,
  numpadTextToMinor,
  quickTenderAmounts,
} from './pos-payment.utils.js';

describe('quickTenderAmounts', () => {
  it('includes exact due and round-ups', () => {
    const amounts = quickTenderAmounts(1250);
    expect(amounts[0]).toBe(1250);
    expect(amounts.length).toBeGreaterThan(1);
  });
});

describe('cashChangeMinor', () => {
  it('returns zero when tendered is less than due', () => {
    expect(cashChangeMinor(1000, 1500)).toBe(0);
  });

  it('returns difference when tendered exceeds due', () => {
    expect(cashChangeMinor(2000, 1250)).toBe(750);
  });
});

describe('numpad', () => {
  it('builds an amount key by key', () => {
    let text = '';
    for (const key of ['5', '0'] as const) {
      text = applyNumpadKey(text, key, 2);
    }
    expect(numpadTextToMinor(text, 2)).toBe(5000);
    text = applyNumpadKey(applyNumpadKey(text, '.', 2), '5', 2);
    expect(text).toBe('50.5');
    expect(numpadTextToMinor(text, 2)).toBe(5050);
  });

  it('rejects a second point, extra decimals and leading zeros', () => {
    expect(applyNumpadKey('1.5', '.', 2)).toBe('1.5');
    expect(applyNumpadKey('1.25', '3', 2)).toBe('1.25');
    expect(applyNumpadKey('0', '5', 2)).toBe('5');
    expect(applyNumpadKey('', '.', 2)).toBe('0.');
    expect(applyNumpadKey('12', '.', 0)).toBe('12');
  });

  it('backspaces, clears and round-trips minor units', () => {
    expect(applyNumpadKey('12.5', 'back', 2)).toBe('12.');
    expect(applyNumpadKey('12.5', 'clear', 2)).toBe('');
    expect(numpadTextToMinor('', 2)).toBeNull();
    expect(minorToNumpadText(1610, 2)).toBe('16.1');
    expect(numpadTextToMinor(minorToNumpadText(2990, 2), 2)).toBe(2990);
    expect(minorToNumpadText(1000, 3)).toBe('1');
  });
});
