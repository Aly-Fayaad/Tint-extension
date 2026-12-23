export type MutationBatchHandler = (targets: Set<Element>) => void;

/**
 * Watches DOM mutations (added nodes, class/style attribute changes) and batches
 * them onto the next animation frame / idle slice so dynamic SPAs never thrash.
 */
export class TintObserver {
  private observer: MutationObserver | null = null;
  private pending = new Set<Element>();
  private scheduled = false;
  private rafId: number | null = null;
  private idleId: number | null = null;
  private onBatch: MutationBatchHandler;
  private observedRoots = new WeakSet<Node>();

  constructor(onBatch: MutationBatchHandler) {
    this.onBatch = onBatch;
  }

  public observe(root: Node): void {
    if (this.observedRoots.has(root)) return;
    if (!this.observer) {
      this.observer = new MutationObserver((mutations) => this.handleMutations(mutations));
    }
    this.observedRoots.add(root);
    this.observer.observe(root, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['class', 'style'],
    });
  }

  public disconnect(): void {
    if (this.observer) {
      this.observer.disconnect();
      this.observer = null;
    }
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this.idleId !== null && typeof cancelIdleCallback === 'function') {
      cancelIdleCallback(this.idleId);
      this.idleId = null;
    }
    this.pending.clear();
    this.scheduled = false;
    this.observedRoots = new WeakSet<Node>();
  }

  private handleMutations(mutations: MutationRecord[]): void {
    for (let i = 0; i < mutations.length; i++) {
      const m = mutations[i];
      if (m.type === 'attributes') {
        const target = m.target;
        if (target instanceof Element) {
          if (this.isTintOwned(target)) continue;
          this.pending.add(target);
        }
      } else if (m.type === 'childList') {
        const added = m.addedNodes;
        for (let j = 0; j < added.length; j++) {
          const node = added[j];
          if (node instanceof Element) {
            if (this.isTintOwned(node)) continue;
            this.pending.add(node);
          }
        }
      }
    }

    if (this.pending.size > 0 && !this.scheduled) {
      this.scheduleFlush();
    }
  }

  private isTintOwned(el: Element): boolean {
    if (el.hasAttribute('data-tint-owned')) return true;
    const id = el.id;
    return id === 'tint-style' || id === 'tint-early';
  }

  private scheduleFlush(): void {
    this.scheduled = true;
    this.rafId = requestAnimationFrame(() => {
      this.rafId = null;
      const run = () => {
        this.idleId = null;
        this.scheduled = false;
        if (this.pending.size === 0) return;
        const batch = this.pending;
        this.pending = new Set<Element>();
        this.onBatch(batch);
      };
      if (typeof requestIdleCallback === 'function') {
        this.idleId = requestIdleCallback(run, { timeout: 60 });
      } else {
        run();
      }
    });
  }
}
