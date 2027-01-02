import { quarterBuilding } from './survey/quarter.ts';
import { fuelScene, fuelRoof } from './survey/fuel.ts';
import { airportScene } from './survey/airside.ts';
import { streetMesh } from './streetModel.ts';
import { castleCell, prepareCastle, type Castle } from './castle.ts';
import { deanCell, prepareDecks, localDecks, type DeanData } from './dean.ts';
import { tileAt, type Tile, type Building } from './data.ts';
import { matchesRoyalBuilding, royalBuilding } from './survey/royal.ts';
import { campusSites, campusBuilding } from './survey/campus.ts';
import { landmark } from './survey/landmarks.ts';
import { squareGardens } from './survey/square.ts';
import { basin, rossFountain } from './survey/gardens.ts';
import { openModels, geometry, type BuildingOverride } from './mesh.ts';
import { Batch } from '../../shared/geometry.ts';
import { surface, type Frontages } from './frontages.ts';
export async function prepareLocal(
  id: number,
  data: Tile,
  signal: AbortSignal,
  missing: string[],
  compressed: <T>(file: string, signal?: AbortSignal) => Promise<T>,
) {
  if (localDecks.has(id)) {
    try {
      prepareDecks(
        data,
        id,
        id === deanCell ? await compressed<DeanData>('dean.dat', signal) : undefined,
      );
    } catch {
      if (signal.aborted) return;
      missing.push('dean.dat');
    }
  }
  if (id === castleCell) {
    try {
      prepareCastle(data, await compressed<Castle>('castle.dat', signal));
    } catch {
      if (signal.aborted) return;
      missing.push('castle.dat');
    }
  }
  if (data.streetModel && data.s) data.streetModel.streetPaint = data.s;
}
// Match both the source footprint and its tile slot before replacing a model.
// The skyline and the two near levels share the same silhouette.
export function webBuilding(id: number, detail = true): BuildingOverride {
  return (m, b, info, part, openings) => {
    if (quarterBuilding(m, b, id, part, detail)) return true;
    if (fuelRoof(b[0])) return true;
    if (matchesRoyalBuilding(b, id, part)) return royalBuilding(m, b, id, part, openings);
    const site = campusSites.get(b[0]);
    if (site && site.cell === id && site.part === part && !b[5]) {
      campusBuilding(m, b, info, site, detail);
      return true;
    }
    return landmark(m, b, info, detail);
  };
}
export function landmarkNeeded(id: number, data: Tile, b: Building, part: number) {
  return (
    !!b[5] &&
    !(data.castle && (b[5] === 'castle' || b[5] === 'gate')) &&
    !matchesRoyalBuilding(b, id, part)
  );
}
const fountainCell = tileAt(basin[0] / 10, basin[1] / 10);
export function webGeometry(id: number, data: Tile, detail: boolean, plans?: Frontages) {
  // Keep the original wall segments for walking collisions.
  const gardens = squareGardens(data, id);
  const buffers = [
    geometry(
      gardens?.tile ?? data,
      detail,
      undefined,
      (_, part) => surface(plans?.[part]),
      webBuilding(id, detail),
    ),
  ];
  if (data.streetModel) buffers.push(streetMesh(data.streetModel));
  const station = fuelScene(id, detail);
  if (station) buffers.push(station);
  const airport = airportScene(id, detail);
  if (airport) buffers.push(airport);
  if (gardens) buffers.push(gardens.mesh);
  if (id === fountainCell) buffers.push(rossFountain());
  return buffers;
}
export function landmarkFallback(b: Building) {
  const name = b[5];
  const m = new Batch();
  if (openModels.includes(name)) {
    const ring = b[6][0]!;
    m.anchor = b[1] / 10;
    const xs = ring.filter((_, i) => i % 2 === 0),
      zs = ring.filter((_, i) => i % 2);
    m.tower(
      (Math.max(...xs) + Math.min(...xs)) / 20,
      m.anchor,
      (Math.max(...zs) + Math.min(...zs)) / 20,
      3,
      0.5,
      name === 'scott' ? 61 : b[2] / 10,
      0x968876,
    );
  }
  return m.finish();
}
