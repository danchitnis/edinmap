// Small local queries in map metres. Include the swept rectangle in each
// bucket so a wall or path crossing a grid line remains searchable.
export class SpatialIndex<T> {
  private cells = new Map<number, T[]>();
  insert(x: number, z: number, u: number, v: number, padding: number, value: T) {
    for (
      let i = Math.floor((Math.min(x, u) - padding) / 25);
      i <= Math.floor((Math.max(x, u) + padding) / 25);
      i++
    )
      for (
        let j = Math.floor((Math.min(z, v) - padding) / 25);
        j <= Math.floor((Math.max(z, v) + padding) / 25);
        j++
      ) {
        const key = i * 65536 + j;
        let set = this.cells.get(key);
        if (!set) this.cells.set(key, (set = []));
        set.push(value);
      }
  }
  at(x: number, z: number) {
    return this.cells.get(Math.floor(x / 25) * 65536 + Math.floor(z / 25)) ?? [];
  }
}
