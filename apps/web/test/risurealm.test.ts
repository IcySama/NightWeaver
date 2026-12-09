import { describe, expect, it } from 'vitest';
import { parseRealmLink } from '../src/lib/risurealm.ts';

const id = '0f3752ee-73e2-47f2-a8df-0566536ec7d6';

describe('parseRealmLink', () => {
  it('accepts character page links and bare ids', () => {
    expect(parseRealmLink(`https://realm.risuai.net/character/${id}`)).toBe(id);
    expect(parseRealmLink(`  https://realm.risuai.net/character/${id.toUpperCase()}?tab=info `)).toBe(id);
    expect(parseRealmLink(id)).toBe(id);
  });
  it('rejects other sites and non-character pages', () => {
    expect(parseRealmLink(`https://evil.example/character/${id}`)).toBeNull();
    expect(parseRealmLink(`https://realm.risuai.net.evil.example/character/${id}`)).toBeNull();
    expect(parseRealmLink('https://realm.risuai.net/help/api')).toBeNull();
    expect(parseRealmLink('not a link')).toBeNull();
    expect(parseRealmLink('')).toBeNull();
  });
});
