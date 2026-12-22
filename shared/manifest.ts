export type Manifest = Record<string, string>;
export function validateAssets(
  raw: unknown,
  count: number,
  landmarks: number,
  supplements: string[],
): Manifest {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw Error('Invalid city manifest');
  const files = raw as Manifest,
    names = Object.keys(files);
  const expected = new Set([
    ...Array.from({ length: count }, (_, i) => i + '.bin'),
    ...supplements,
  ]);
  if (
    names.length !== expected.size + landmarks ||
    names.filter((n) => /^[a-z]+\.mesh$/.test(n)).length !== landmarks ||
    !names.every(
      (n) =>
        (expected.has(n) || /^[a-z]+\.mesh$/.test(n)) &&
        typeof files[n] === 'string' &&
        /^[0-9a-f]{64}$/.test(files[n]!),
    )
  )
    throw Error('Missing or invalid city asset checksum');
  return files;
}
