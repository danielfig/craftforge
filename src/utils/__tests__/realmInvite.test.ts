import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { validateRealmName, validateRealmPassword } from '../../store/itemStore';
import {
  buildGmailComposeUrl,
  buildInviteEmailContent,
  buildJoinUrl,
  buildMailtoUrl,
  clearInviteFromUrl,
  decodeInvitePayload,
  encodeInvitePayload,
  generateRandomRealmName,
  generateRandomRealmPassword,
  getAppBaseUrl,
  parseInviteFromLocation,
} from '../realmInvite';

describe('realmInvite', () => {
  const originalUrl = window.location.href;

  beforeEach(() => {
    window.history.replaceState(null, '', '/craftforge/');
    vi.restoreAllMocks();
  });

  afterEach(() => {
    window.history.replaceState(null, '', originalUrl);
    vi.restoreAllMocks();
  });

  describe('random generators', () => {
    it('generates valid realm names and passwords', () => {
      for (let i = 0; i < 20; i++) {
        const name = generateRandomRealmName();
        expect(validateRealmName(name).valid).toBe(true);
        expect(name).toMatch(/^[A-Z]+-[A-Z]+\d{2}$/);

        const password = generateRandomRealmPassword();
        expect(validateRealmPassword(password).valid).toBe(true);
        expect(password).toMatch(/^[a-z]+\d{3}$/);
      }
    });
  });

  describe('encodeInvitePayload & decodeInvitePayload', () => {
    it('round-trips payload with and without inviterName, normalizing and handling UTF-8', () => {
      const encoded = encodeInvitePayload({
        realmName: '  dragon-keep  ',
        realmCode: '  creeper42  ',
        inviterName: '  Sir Élodie — A Very Long Name Beyond Limit  ',
      });

      // URL-safe base64 without +, /, or =
      expect(encoded).toMatch(/^[A-Za-z0-9_-]+$/);

      const decoded = decodeInvitePayload(encoded);
      expect(decoded).toEqual({
        realmName: 'DRAGON-KEEP',
        realmCode: 'creeper42',
        inviterName: 'Sir Élodie — A Very Long',
      });

      const noInviter = decodeInvitePayload(
        encodeInvitePayload({ realmName: 'forge99', realmCode: 'abcd', inviterName: '   ' })
      );
      expect(noInviter).toEqual({
        realmName: 'FORGE99',
        realmCode: 'abcd',
        inviterName: undefined,
      });
    });

    it('returns null for empty, invalid base64, invalid JSON, or incomplete payloads', () => {
      expect(decodeInvitePayload('')).toBeNull();
      expect(decodeInvitePayload('   ')).toBeNull();
      expect(decodeInvitePayload('!!!not-base64!!!')).toBeNull();

      // Valid base64url of non-JSON
      expect(decodeInvitePayload(btoa('not json').replace(/=+$/, ''))).toBeNull();
      // Missing c
      expect(decodeInvitePayload(btoa(JSON.stringify({ n: 'REALM' })).replace(/=+$/, ''))).toBeNull();
      // Missing n
      expect(decodeInvitePayload(btoa(JSON.stringify({ c: 'code' })).replace(/=+$/, ''))).toBeNull();
      // Blank values
      expect(
        decodeInvitePayload(btoa(JSON.stringify({ n: '  ', c: 'code' })).replace(/=+$/, ''))
      ).toBeNull();
      expect(
        decodeInvitePayload(btoa(JSON.stringify({ n: 'REALM', c: '   ' })).replace(/=+$/, ''))
      ).toBeNull();
    });
  });

  describe('URL building, parsing, and clearing', () => {
    it('builds clean join URLs stripping existing query/hash from baseUrl', () => {
      const url = buildJoinUrl(
        { realmName: 'emerald-peak', realmCode: 'torch123', inviterName: 'Dad' },
        'https://example.com/craftforge/?foo=bar#old'
      );
      expect(url.startsWith('https://example.com/craftforge/#join=')).toBe(true);

      const hashPart = url.slice(url.indexOf('#'));
      const parsed = parseInviteFromLocation({
        hash: hashPart,
        search: '',
      } as Location);
      expect(parsed).toEqual({
        realmName: 'EMERALD-PEAK',
        realmCode: 'torch123',
        inviterName: 'Dad',
      });
    });

    it('uses window location for getAppBaseUrl and default buildJoinUrl', () => {
      const base = getAppBaseUrl();
      expect(base).toBe(`${window.location.origin}/craftforge/`);

      const joinUrl = buildJoinUrl({ realmName: 'KEEP1', realmCode: 'anvil999' });
      expect(joinUrl.startsWith(`${window.location.origin}/craftforge/#join=`)).toBe(true);
    });

    it('parses invites from hash (#join), query (?join), and explicit query params (?realmName/&realmCode, ?realm/&code)', () => {
      const token = encodeInvitePayload({
        realmName: 'FROST-TOWER',
        realmCode: 'beacon101',
        inviterName: 'Kiddo',
      });

      // Hash with extra params and URI encoding
      expect(
        parseInviteFromLocation({
          hash: `#tab=1&join=${encodeURIComponent(token)}&x=2`,
          search: '',
        } as Location)
      ).toEqual({
        realmName: 'FROST-TOWER',
        realmCode: 'beacon101',
        inviterName: 'Kiddo',
      });

      // Query ?join=
      expect(
        parseInviteFromLocation({
          hash: '',
          search: `?join=${encodeURIComponent(token)}`,
        } as Location)
      ).toEqual({
        realmName: 'FROST-TOWER',
        realmCode: 'beacon101',
        inviterName: 'Kiddo',
      });

      // Explicit ?realmName=...&realmCode=...&from=...
      expect(
        parseInviteFromLocation({
          hash: '',
          search: '?realmName=my-world&realmCode=redstone7&from=Alex',
        } as Location)
      ).toEqual({
        realmName: 'MY-WORLD',
        realmCode: 'redstone7',
        inviterName: 'Alex',
      });

      // Short aliases ?realm=...&code=...
      expect(
        parseInviteFromLocation({
          hash: '',
          search: '?realm=lava_vault&code=nether55',
        } as Location)
      ).toEqual({
        realmName: 'LAVA_VAULT',
        realmCode: 'nether55',
        inviterName: undefined,
      });

      // Falls through malformed #join= to valid query params
      expect(
        parseInviteFromLocation({
          hash: '#join=corrupt!!!',
          search: '?realm=fallback&code=pickaxe12',
        } as Location)
      ).toEqual({
        realmName: 'FALLBACK',
        realmCode: 'pickaxe12',
        inviterName: undefined,
      });

      // Missing code or empty -> null
      expect(parseInviteFromLocation({ hash: '', search: '?realm=ONLYNAME' } as Location)).toBeNull();
      expect(parseInviteFromLocation({ hash: '', search: '' } as Location)).toBeNull();
    });

    it('reads window.location by default and clears invite hash/query via replaceState', () => {
      const token = encodeInvitePayload({ realmName: 'SUNKEEP', realmCode: 'gold777' });
      window.history.replaceState(null, '', `/craftforge/?foo=1#join=${token}`);

      expect(parseInviteFromLocation()).toEqual({
        realmName: 'SUNKEEP',
        realmCode: 'gold777',
        inviterName: undefined,
      });

      clearInviteFromUrl();
      expect(window.location.hash).toBe('');
      expect(window.location.search).toBe('');
      expect(window.location.pathname).toBe('/craftforge/');
    });
  });

  describe('invite email & compose URL helpers', () => {
    it('builds invite email content with optional personal note and default inviter fallback', () => {
      const withNote = buildInviteEmailContent({
        realmName: 'dragon-keep',
        realmCode: '  creeper42  ',
        inviterName: 'Dad',
        personalNote: 'Come craft diamond swords!',
        joinUrl: 'https://example.com/#join=abc',
        appUrl: 'https://example.com/',
      });

      expect(withNote.subject).toBe('Join my CraftForge Realm: DRAGON-KEEP!');
      expect(withNote.body).toContain('Dad invited you');
      expect(withNote.body).toContain('"Come craft diamond swords!"');
      expect(withNote.body).toContain('https://example.com/#join=abc');
      expect(withNote.body).toContain('2. Realm Name: DRAGON-KEEP');
      expect(withNote.body).toContain('3. Realm Code: creeper42');

      const withoutNote = buildInviteEmailContent({
        realmName: 'DRAGON-KEEP',
        realmCode: 'creeper42',
        joinUrl: 'https://example.com/#join=abc',
      });
      expect(withoutNote.body).toContain('A friend invited you');
      expect(withoutNote.body).not.toContain('""');
    });

    it('builds properly encoded mailto and Gmail compose URLs', () => {
      const mailto = buildMailtoUrl(
        ' alice@example.com , , bob@example.com ',
        'Join CraftForge!',
        'Line 1\nLine 2'
      );
      expect(mailto).toBe(
        'mailto:alice%40example.com,bob%40example.com?subject=Join%20CraftForge!&body=Line%201%0ALine%202'
      );

      const gmailWithTo = buildGmailComposeUrl('alice@example.com', 'Hello', 'Body text');
      const parsedWithTo = new URL(gmailWithTo);
      expect(parsedWithTo.origin + parsedWithTo.pathname).toBe('https://mail.google.com/mail/');
      expect(parsedWithTo.searchParams.get('view')).toBe('cm');
      expect(parsedWithTo.searchParams.get('fs')).toBe('1');
      expect(parsedWithTo.searchParams.get('to')).toBe('alice@example.com');
      expect(parsedWithTo.searchParams.get('su')).toBe('Hello');
      expect(parsedWithTo.searchParams.get('body')).toBe('Body text');

      const gmailNoTo = buildGmailComposeUrl('   ', 'Hello', 'Body');
      const parsedNoTo = new URL(gmailNoTo);
      expect(parsedNoTo.searchParams.has('to')).toBe(false);
    });
  });
});
