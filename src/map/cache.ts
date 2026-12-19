// Entries are ordered by use. The working set (visible patches plus parents) is pinned.
export class PageCache<T extends { dispose(): void }> {
  private readonly items = new Map<string, T>();
  readonly limit: number;
  constructor(limit: number) {
    this.limit = limit;
  }
  has(id: string) {
    return this.items.has(id);
  }
  get(id: string) {
    const item = this.items.get(id);
    if (item) {
      this.items.delete(id);
      this.items.set(id, item);
    }
    return item;
  }
  set(id: string, item: T) {
    this.items.get(id)?.dispose();
    this.items.set(id, item);
  }
  trim(pinned: Set<string>) {
    for (const [id, item] of this.items) {
      if (this.items.size <= this.limit) break;
      if (pinned.has(id)) continue;
      item.dispose();
      this.items.delete(id);
    }
  }
}
