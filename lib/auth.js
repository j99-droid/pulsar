// A cookie jar may contain only visitor/preferences cookies.
export function hasSessionCookie(header) {
  return header.split(/;\s*/).some(pair => /^(SAPISID|__Secure-[13]PAPISID)=.+/.test(pair));
}

export function youtubeCookieHeader(text) {
  const pairs = new Map();
  for (let line of text.split(/\r?\n/)) {
    if (line.startsWith('#HttpOnly_')) line = line.slice(10);
    else if (line.startsWith('#')) continue;
    const f = line.split('\t');
    if (f.length < 7 || !/(^|\.)youtube\.com$/.test(f[0])) continue;
    if (Number(f[4]) > 0 && Number(f[4]) * 1000 <= Date.now()) continue;
    pairs.set(f[5], f[6]);
  }
  return [...pairs].map(([k, v]) => `${k}=${v}`).join('; ');
}
