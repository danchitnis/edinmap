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

// Both sides of each entrance. Mount Grange's building is in the next
// cell even though the entire drive stays north of the cell boundary.
export const courtyardRoutes = [
  { label: 'Raeburn Mews', start: [1808.2, -2194.8], end: [1810.94, -2211.4] },
  { label: 'Stockbridge footway', start: [1835.51, -2061], end: [1834.46, -2074] },
  { label: 'Mount Grange', start: [2907.78, 616.8], end: [2903.9, 599] },
] as const;

// Walk the full line and reverse it. Keep the lower Chambers turn on
// its source way, including the switchback under the building.
// Mapped road centre lines used by the native round trips and the
// browser collision tests at both sides of a vehicle.
export const airportApproaches = {
  airportJubilee: [
    [-7629.14, -1096.56],
    [-7559.8, -1136.64],
    [-7550.88, -1142.03],
    [-7544.11, -1145.73],
    [-7538.66, -1147.85],
    [-7532.93, -1149.36],
    [-7527.06, -1149.83],
    [-7521.58, -1149.13],
    [-7516.9, -1147.86],
    [-7508.45, -1143.9],
    [-7500.64, -1139.68],
    [-7478.49, -1128.4],
    [-7465.26, -1120.65],
    [-7457.11, -1114.94],
    [-7451.39, -1110.05],
    [-7444.58, -1105.92],
    [-7441.13, -1104.03],
    [-7401.44, -1082.36],
    [-7383.59, -1070.06],
    [-7375.12, -1060.03],
    [-7375.25, -1056.69],
    [-7365.36, -1035.05],
    [-7348.39, -993.74],
    [-7345.09, -983.59],
    [-7344.53, -978.71],
  ],
  airportTaxi: [
    [-7325.55, -1089.06],
    [-7313.25, -1052.36],
    [-7307.44, -1036.15],
    [-7302.47, -1022.8],
    [-7296.19, -1008.16],
    [-7289.91, -994.3],
    [-7268.92, -960.74],
  ],
  airportAisle: [
    [-7485, -907],
    [-7485, -990],
  ],
} as const;

export const quarterWalks = {
  galleria: [
    [3284, -1725],
    [3293, -1727],
    [3315, -1731],
    [3331, -1731],
    [3345, -1728],
    [3360, -1722],
    [3382, -1705],
    [3398, -1681],
    [3406, -1651],
    [3403, -1626],
    [3397, -1607],
    [3393, -1589],
  ],
  cathedralLane: [
    [3382, -1705],
    [3394, -1711],
    [3418, -1738],
    [3426, -1746],
  ],
  stJamesSquare: [
    [3309, -1666],
    [3329, -1651],
    [3342, -1641],
  ],
} as const;

export const accessWalks = {
  ...quarterWalks,
  ...airportApproaches,
  caltonCourtyard: [
    [3472.7, -1479.8],
    [3478.5, -1472.7],
    [3461.1, -1459.9],
    [3461.7, -1448.1],
  ],
  westApproachFootbridge: [
    [1233.1, 16.5],
    [1230.1, 14.1],
    [1223.3, 8.6],
    [1219.1, 5.1],
    [1215.5, 9.3],
  ],
  cameronWest: [
    [4967.83, 1233.41],
    [4971.52, 1228.62],
    [4977.41, 1222.1],
    [4991.44, 1210.05],
    [4998, 1206],
  ],
  cameronEast: [
    [5054, 1230.7],
    [5075.24, 1260.97],
    [5076.99, 1264.69],
    [5077.31, 1269.31],
  ],
  marketStreet: [
    [3381, -1279.9],
    [3404.67, -1286.02],
    [3426, -1289.8],
  ],
  northRamp: [
    [3184, -1352],
    [3186.7, -1352.73],
    [3272.99, -1375.92],
  ],
  southRamp: [
    [3192, -1307.4],
    [3197.64, -1308.69],
    [3284, -1329.96],
  ],

  arcade: [
    [3266.8, -1118],
    [3263.5, -1134],
  ],
  chambers: [
    [3245, -1194],
    [3246.1, -1188.2],
    [3254.9, -1136.6],
    [3250.8, -1136],
    [3251.6, -1130.7],
    [3258.2, -1131.8],
    [3261, -1132.2],
  ],
  terminal: [
    [-7391, -1301.8],
    [-7380, -1307.6],
  ],
  parking: [
    [-7439.9, -1005.3],
    [-7431.9, -1019.3],
  ],
  gate: [
    [3393.218, -763.014],
    [3396.407, -763.279],
  ],
  garden: [
    [2789.912, 491.33],
    [2789.988, 494.529],
  ],
} as const;
