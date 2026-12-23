/** A priority queue of (item, cost) pairs that always hands back the cheapest one. */
export class MinHeap {
  private items = new Int32Array(1024);
  private costs = new Float64Array(1024);
  private count = 0;

  get size(): number {
    return this.count;
  }

  clear(): void {
    this.count = 0;
  }

  push(item: number, cost: number): void {
    if (this.count === this.items.length) {
      const items = new Int32Array(this.count * 2);
      const costs = new Float64Array(this.count * 2);
      items.set(this.items);
      costs.set(this.costs);
      this.items = items;
      this.costs = costs;
    }
    let i = this.count++;
    while (i > 0) {
      const up = (i - 1) >> 1;
      if (this.costs[up] <= cost) break;
      this.items[i] = this.items[up];
      this.costs[i] = this.costs[up];
      i = up;
    }
    this.items[i] = item;
    this.costs[i] = cost;
  }

  /** Cost of the cheapest item. Only valid when size > 0. */
  peekCost(): number {
    return this.costs[0];
  }

  /** Removes and returns the cheapest item. Only valid when size > 0. */
  pop(): number {
    const top = this.items[0];
    const item = this.items[--this.count];
    const cost = this.costs[this.count];
    let i = 0;
    for (;;) {
      let child = 2 * i + 1;
      if (child >= this.count) break;
      if (child + 1 < this.count && this.costs[child + 1] < this.costs[child]) child++;
      if (this.costs[child] >= cost) break;
      this.items[i] = this.items[child];
      this.costs[i] = this.costs[child];
      i = child;
    }
    this.items[i] = item;
    this.costs[i] = cost;
    return top;
  }
}
