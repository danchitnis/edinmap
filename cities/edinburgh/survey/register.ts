// Build-time register. Only the camera and credit fields below cross into the apps.
import { openingSurvey } from './joinery.ts';
import { city } from '../index.ts';
import buildings from './observations.json' with { type: 'json' };
import streets from './streets.json' with { type: 'json' };
import studies from './studies.json' with { type: 'json' };
import mile from '../mile/survey.json' with { type: 'json' };
import castleViews from './castle.json' with { type: 'json' };
import castle from '../castle-photo.json' with { type: 'json' };

export type Photo = {
  id: number;
  title: string;
  author: string;
  page: string;
  license: string;
  camera?: number[];
  tags: string[];
  detail: string;
  site?: number;
};
export function surveyPhotos(includeCastle = true): Photo[] {
  const photos: Photo[] = [];
  const notes = new Map(streets.notes.map((n) => [n.id, n]));
  const views = new Map(studies.flatMap((s) => s.photos.map((i) => [i, s] as const)));
  const facades = new Map(buildings.map((b) => [b.id, b]));
  for (const photo of [...buildings, ...streets.sources]) {
    const { id, title, author, page, license, camera } = photo;
    const n = notes.get(id),
      study = views.get(id);
    const site = study?.id ?? n?.campus ?? facades.get(id)?.landmark;
    const tags: string[] = [],
      detail: string[] = [];
    if (site) {
      tags.push('Landmarks');
      detail.push(study?.name ?? 'Individual building study');
    }
    const facade = facades.get(id);
    if (facade && !site) {
      tags.push('Buildings');
      detail.push(
        facade.wall ? 'Matched frontage' : facade.housing ? 'Housing reference' : 'Local reference',
        facade.family,
        facade.feature,
      );
    }
    const opening = openingSurvey.get(id);
    if (opening) {
      const [window, door] = opening;
      detail.push(
        window === 'unclear'
          ? 'Window unclear'
          : (window === 'darkFrame' ? 'dark frame' : window) + ' windows',
      );
      if (door)
        detail.push(door === 'lightSlits' ? 'light door with narrow glazing' : door + ' door');
    }
    if (n?.surface) {
      tags.push('Roads');
      detail.push(n.surface + ' surface');
    }
    if (n?.trees) {
      tags.push('Trees');
      detail.push(n.trees + ' canopy');
    }
    if (n?.lamp) {
      tags.push('Lamps');
      detail.push(n.lamp === 'parkLamp' ? 'park lamp' : n.lamp + ' lamp');
    }
    // The paired kiosk and postbox view informs the small St Andrew Square
    // models. It is a fixture reference and has no building assignment.
    if (id === 134383062) {
      tags.push('Furniture');
      detail.push('Telephone kiosk and postbox');
    }
    if (n?.bench || n?.bin) {
      tags.push('Furniture');
      if (n.bench) detail.push(n.bench === 'ironSeat' ? 'iron bench' : 'bench');
      if (n.bin) detail.push(n.bin === 'squareBin' ? 'square bin' : 'bin');
    }
    photos.push({
      id,
      title,
      author,
      page,
      license,
      ...(camera.length === 2 && city.grid.tileAt(camera[0]!, camera[1]!) >= 0 ? { camera } : {}),
      tags,
      detail: detail.join(' · '),
      ...(site ? { site } : {}),
    });
  }
  for (const { id, reference: r, name } of mile) {
    const prior = photos.find((s) => s.page === r.page);
    if (prior) {
      prior.title += ' / ' + name;
      continue;
    }
    photos.push({
      id: -id,
      title: name,
      author: r.author,
      license: r.license,
      page: r.page,
      tags: ['Buildings'],
      detail: 'Royal Mile · matched frontage',
      site: id,
    });
  }
  // The shared study is independent of the optional north wall relief.
  photos.push(...castleViews);
  if (includeCastle)
    photos.push({
      id: -castle.id,
      title: castle.title,
      author: castle.author,
      page: castle.page,
      license: castle.license,
      tags: ['Landmarks'],
      detail: 'Castle · north wall',
      site: castle.id,
    });
  return photos;
}

// Deliberately omit every subject, building identifier and source-to-wall match.
// A missing camera stays unpinned, even when we know the subject's position.
export function cameraSurvey(includeCastle = true) {
  return surveyPhotos(includeCastle).map(
    ({ title, author, license, page, camera, tags, detail }) => ({
      title,
      author,
      license,
      page,
      ...(camera ? { camera } : {}),
      tags,
      detail,
    }),
  );
}
export type CameraPhoto = ReturnType<typeof cameraSurvey>[number];
