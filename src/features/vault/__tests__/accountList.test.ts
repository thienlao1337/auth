import { describe, expect, it } from 'vitest';

import { makeAccount, makeHotpAccount } from '@/core/storage/__tests__/fakes';

import {
  countdownTone,
  filterAccounts,
  normalizeForSearch,
  sortAccounts,
  totpPeriods,
  windowsEnteringWarning,
} from '../accountList';

const gh = makeAccount({ issuer: 'GitHub', accountName: 'octocat' });
const aws = makeAccount({ issuer: 'AWS Root', accountName: 'root@corp.example' });
const proton = makeAccount({ issuer: 'Prötön', accountName: 'alice@proton.me', period: 60 });
const noIssuer = makeAccount({ issuer: '', accountName: 'bob@example.com' });
const list = [gh, aws, proton, noIssuer];

describe('filterAccounts', () => {
  it('returns everything (as a copy) for an empty or blank query', () => {
    const out = filterAccounts(list, '   ');
    expect(out).toEqual(list);
    expect(out).not.toBe(list);
  });

  it('matches issuer or account, case- and accent-insensitively', () => {
    expect(filterAccounts(list, 'github')).toEqual([gh]);
    expect(filterAccounts(list, 'PROTON')).toEqual([proton]);
    expect(filterAccounts(list, 'corp')).toEqual([aws]);
    expect(filterAccounts(list, 'bob')).toEqual([noIssuer]);
  });

  it('requires every term to match (AND), across issuer and account', () => {
    expect(filterAccounts(list, 'aws root')).toEqual([aws]);
    expect(filterAccounts(list, 'aws alice')).toEqual([]);
    expect(filterAccounts(list, 'proton alice')).toEqual([proton]);
  });

  it('does not search secrets', () => {
    expect(filterAccounts(list, 'GEZDGNBV')).toEqual([]);
  });
});

describe('sortAccounts', () => {
  it('sorts by issuer (or account when no issuer), then account, then creation', () => {
    const a1 = makeAccount({ issuer: 'Same', accountName: 'b' });
    const a2 = makeAccount({ issuer: 'same', accountName: 'a' });
    expect(sortAccounts([gh, a1, aws, noIssuer, a2]).map((a) => a.issuer || a.accountName)).toEqual([
      'AWS Root',
      'bob@example.com',
      'GitHub',
      'same',
      'Same',
    ]);
  });

  it('does not mutate its input', () => {
    const input = [gh, aws];
    sortAccounts(input);
    expect(input).toEqual([gh, aws]);
  });
});

describe('countdownTone', () => {
  it.each([
    [30, 'normal'],
    [6, 'normal'],
    [5, 'warning'],
    [3, 'warning'],
    [2, 'critical'],
    [1, 'critical'],
  ] as const)('%i s → %s', (s, tone) => expect(countdownTone(s)).toBe(tone));
});

describe('totpPeriods', () => {
  it('lists distinct TOTP periods, ignoring HOTP', () => {
    expect(totpPeriods([gh, proton, aws, makeHotpAccount(3)])).toEqual([30, 60]);
  });

  it('normalizes as NFKD + diacritics stripped', () => {
    expect(normalizeForSearch('  Ångström ')).toBe('angstrom');
  });
});

describe('windowsEnteringWarning', () => {
  it('fires at 5 s and 4 s remaining with a stable per-window key', () => {
    // 30 s window [30 000, 60 000): 5 s left at t = 55 000.
    expect(windowsEnteringWarning([30], 54_999)).toEqual([]); // 5.001 s → ceil 6
    expect(windowsEnteringWarning([30], 55_000)).toEqual(['30:1']);
    expect(windowsEnteringWarning([30], 56_500)).toEqual(['30:1']);
    expect(windowsEnteringWarning([30], 57_000)).toEqual([]); // 3 s
  });

  it('reports each period independently', () => {
    // t = 115 s: 5 s left in both the 30 s and the 60 s window.
    expect(windowsEnteringWarning([30, 60], 115_000)).toEqual(['30:3', '60:1']);
    expect(windowsEnteringWarning([30, 60], 85_000)).toEqual(['30:2']);
  });
});
