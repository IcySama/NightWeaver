/**
 * RisuRealm (realm.risuai.net) is a card hub whose terms allow use through its documented API.
 * Its docs recommend calling that API from the browser ("client-side with cors option"), so
 * cards are downloaded here, by the user's own browser, and then imported like any file.
 * Only the documented download endpoint is used: GET /api/v1/download/:format/:id.
 */
export const REALM_ORIGIN = 'https://realm.risuai.net';

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

/** Accepts a character page link (or a bare id) and returns the card id. */
export function parseRealmLink(input: string): string | null {
  const s = input.trim();
  if (!s) return null;
  if (/^https?:\/\//i.test(s)) {
    let url: URL;
    try {
      url = new URL(s);
    } catch {
      return null;
    }
    if (url.hostname !== 'realm.risuai.net') return null;
    const m = url.pathname.match(new RegExp(`^/character/(${UUID.source})`, 'i'));
    return m?.[1]?.toLowerCase() ?? null;
  }
  return new RegExp(`^${UUID.source}$`, 'i').test(s) ? s.toLowerCase() : null;
}

export const realmPageUrl = (id: string) => `${REALM_ORIGIN}/character/${id}`;

/** Creators choose which formats can be downloaded; try them from most to least complete. */
const FORMATS = [
  { format: 'png-v3', ext: 'png' },
  { format: 'charx-v3', ext: 'charx' },
  { format: 'png-v2', ext: 'png' },
  { format: 'json-v3', ext: 'json' },
] as const;

export class RealmError extends Error {}

export async function downloadRealmCard(id: string): Promise<File> {
  let lastMessage = 'This card cannot be downloaded.';
  for (const { format, ext } of FORMATS) {
    let res: Response;
    try {
      // non_commercial: NightWeaver is personal, non-commercial use, which such cards allow.
      res = await fetch(`${REALM_ORIGIN}/api/v1/download/${format}/${id}?cors=true&non_commercial=true`, { credentials: 'omit' });
    } catch {
      throw new RealmError('Cannot reach RisuRealm. Check your internet connection.');
    }
    if (res.ok) return new File([await res.blob()], `${id}.${ext}`);
    if (res.status === 404) throw new RealmError('RisuRealm has no card with this link.');
    if (res.status === 429) throw new RealmError('RisuRealm is rate limiting downloads. Wait a moment and try again.');
    const body = (await res.json().catch(() => null)) as { message?: string } | null;
    if (body?.message) lastMessage = body.message;
    // 400/403: this format is not offered for this card; try the next one.
  }
  throw new RealmError(/blocked/i.test(lastMessage) ? 'The creator does not allow downloading this card.' : 'RisuRealm does not offer this card in a format NightWeaver can import.');
}
