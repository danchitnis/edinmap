// Points on the source ways in local metres. Use tread centres to avoid
// the ambiguous side of a vertical edge at the submillimetre boundary.
export const streetRoutes = [
  {
    label: 'Princes Street flush crossing',
    start: [3064.12, -1433.52],
    end: [3090.03, -1441.18],
    count: 108,
  },
  { label: 'Leith Walk crossing', start: [3886, -2389], end: [3893.92, -2379.78], count: 48 },
  {
    label: 'Fleshmarket Close north',
    start: [3355.389, -1264.033],
    end: [3359.872, -1247.213],
    count: 34,
  },
  {
    label: 'Fleshmarket Close middle',
    start: [3359.872, -1247.213],
    end: [3360.492, -1245.132],
    count: 5,
  },
  {
    label: 'Fleshmarket Close south',
    start: [3363.806, -1230.781],
    end: [3369.472, -1203.253],
    count: 38,
  },
] as const;
export function streetSamples({ start, end, count }: (typeof streetRoutes)[number]) {
  return Array.from({ length: count }, (_, i) => {
    const t = (i + 0.5) / count;
    return [start[0] + t * (end[0] - start[0]), start[1] + t * (end[1] - start[1])] as const;
  });
}

// Same starting point and bearing as the Old Town browser walk. Extend
// beyond both ends of the arch to include the joins with the open street.
export function merchantStreet(distance: number) {
  return [3155 + distance * Math.sin(1.21), -871 - distance * Math.cos(1.21)] as const;
}
