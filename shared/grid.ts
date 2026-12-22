export type Grid = { west: number; north: number; span: number; cols: number; rows: number };

export function cityGrid(grid: Grid) {
  const { west, north, span, cols, rows } = grid;
  if (
    ![cols, rows, span].every((n) => Number.isSafeInteger(n) && n > 0) ||
    ![west, north].every(Number.isFinite)
  )
    throw Error('Invalid city grid');
  const count = rows * cols;
  function tileAt(x: number, z: number) {
    const col = Math.floor((x - west) / span),
      row = Math.floor((z - north) / span);
    return col >= 0 && row >= 0 && col < cols && row < rows ? row * cols + col : -1;
  }
  function origin(id: number) {
    return { x: west + (id % cols) * span, z: north + Math.floor(id / cols) * span };
  }
  return { ...grid, count, tileAt, origin };
}
