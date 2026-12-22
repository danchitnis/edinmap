import { cityGrid } from '../../shared/grid.ts';

export const city = {
  id: 'edinburgh',
  description:
    'Explore Greater Edinburgh in 3D with Scottish Government Phase 5 LiDAR. Measure ground slopes from Edinburgh Airport to Dalkeith.',
  photoCredit:
    'Edinburgh Map  ·  © OpenStreetMap contributors  ·  Scottish Govt LiDAR  ·  EU Copernicus Land  ·  City of Edinburgh Council / OS',
  waterPatches: [
    [25000, 5000, 0, -5000, 1, 1],
    [4800, 1400, -10100, -8200, 480, 140],
    [20200, 1400, 2400, -8200, 1, 1],
  ],
  get top(): number {
    return this.grid.north - this.northExtension;
  },
  get south(): number {
    return this.grid.north + this.grid.rows * this.grid.span;
  },
  get east(): number {
    return this.grid.west + this.grid.cols * this.grid.span;
  },
  name: 'Edinburgh',
  crs: 'EPSG:27700',
  centre: [322500, 672500],
  grid: cityGrid({ west: -12500, north: -7500, span: 625, cols: 40, rows: 24 }),
  northExtension: 1400,
  webPath: '/city/v1/',
  streetGroup: 4,
  landmarks: 20,
  supplementNames: ['water', 'tracks', 'dean', 'castle', 'spans'],
} as const;
export const streetGroupCount = city.grid.count / city.streetGroup ** 2;
export function streetGroup(id: number) {
  const { cols } = city.grid,
    n = city.streetGroup;
  return Math.floor(id / (n * cols)) * (cols / n) + Math.floor((id % cols) / n);
}
