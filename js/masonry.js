// Pinterest-style masonry: fixed columns, each new card goes into the shortest column.
// Unlike CSS columns, appending more results never reshuffles cards already on screen.
export class Masonry {
  constructor(root) {
    this.root = root;
    this.items = []; // { node, h }
    this.cols = [];
    this.heights = [];
    this.n = 0;
    new ResizeObserver(() => { if (this.count() !== this.n) this.relayout(); }).observe(root);
  }
  count() {
    const w = this.root.clientWidth || innerWidth;
    const min = w < 700 ? 160 : 250;
    const gap = w < 700 ? 10 : 14;
    return Math.max(1, Math.floor((w + gap) / (min + gap)));
  }
  build() {
    this.n = this.count();
    this.cols = Array.from({ length: this.n }, () => Object.assign(document.createElement('div'), { className: 'masonry__col' }));
    this.heights = new Array(this.n).fill(0);
    this.root.replaceChildren(...this.cols);
  }
  clear() { this.items = []; this.build(); }
  append(entries) {
    // entries: [{ node, ratio }] where ratio = height / width
    if (!this.cols.length) this.build();
    for (const e of entries) {
      const item = { node: e.node, h: e.ratio + 0.12 };
      this.items.push(item);
      this.place(item);
    }
  }
  place(item) {
    let i = 0;
    for (let c = 1; c < this.n; c++) if (this.heights[c] < this.heights[i] - 0.01) i = c;
    this.cols[i].append(item.node);
    this.heights[i] += item.h;
  }
  remove(node) {
    this.items = this.items.filter((x) => x.node !== node);
    node.remove();
  }
  relayout() {
    const items = (this.items = this.items.filter((x) => x.node.isConnected));
    this.build();
    items.forEach((x) => this.place(x));
  }
}
