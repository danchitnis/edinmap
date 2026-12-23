// Only build tools need to associate building models with photographic evidence.
import { terraceStudy } from './newtown.ts';
import studies from './studies.json' with { type: 'json' };

export const royalSites = new Map(studies.filter((s) => !('fixture' in s)).map((s) => [s.id, s]));
for (const [part, id] of terraceStudy) {
  const row = royalSites.get(id);
  if (!row) throw Error('Missing Charlotte Square study');
  royalSites.set(part, row);
}
