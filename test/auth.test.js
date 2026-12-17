import test from 'node:test';
import assert from 'node:assert/strict';
import { hasSessionCookie, youtubeCookieHeader } from '../lib/auth.js';

test('visitor cookies do not imply a signed-in session', () => {
  assert.equal(hasSessionCookie(''), false);
  assert.equal(hasSessionCookie('PREF=abc; YSC=visitor; VISITOR_INFO1_LIVE=xyz'), false);
  assert.equal(hasSessionCookie('SAPISID='), false);
  assert.equal(hasSessionCookie('NOT_SAPISID=value'), false);
});
test('recognizes session cookies by exact name', () => {
  for (const name of ['SAPISID', '__Secure-1PAPISID', '__Secure-3PAPISID']) {
    assert.equal(hasSessionCookie(`PREF=abc; ${name}=session`), true);
  }
});

test('cookie import excludes expired sessions and unrelated domains', () => {
  const text = [
    '# Netscape HTTP Cookie File',
    '#HttpOnly_.youtube.com\tTRUE\t/\tTRUE\t0\tSAPISID\tvalid',
    '.youtube.com\tTRUE\t/\tTRUE\t1\tSAPISID\texpired',
    '.notyoutube.com\tTRUE\t/\tTRUE\t0\tSID\tunrelated',
    '.google.com\tTRUE\t/\tTRUE\t0\tSID\tgoogle',
  ].join('\n');
  assert.equal(youtubeCookieHeader(text), 'SAPISID=valid');
});
