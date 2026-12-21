import type { Llama } from "node-llama-cpp";

type Owner = { releaseContext(): Promise<void> };

/** Only unpinned contexts are eligible. Map insertion order is last-use order. */
export class ContextPool {
  private readonly idle = new Map<Owner, NodeJS.Timeout>();
  private allocating = Promise.resolve();

  constructor(private readonly idleMs = 5 * 60_000) {}

  remove(owner: Owner): void {
    clearTimeout(this.idle.get(owner));
    this.idle.delete(owner);
  }

  park(owner: Owner): void {
    this.remove(owner);
    const timer = setTimeout(() => {
      this.remove(owner);
      void owner.releaseContext();
    }, this.idleMs);
    this.idle.set(owner, timer.unref());
  }

  /** Serialize memory checks and allocation, never inference. */
  async allocate<T>(llama: Llama, create: () => Promise<T>): Promise<T> {
    const previous = this.allocating;
    let unlock!: () => void;
    this.allocating = new Promise<void>((resolve) => {
      unlock = resolve;
    });
    await previous;
    try {
      // Keep warm sessions while there is headroom for another context.
      // Re-check after every release, since a previous owner may be active again.
      while (this.idle.size && llama.gpu) {
        const state = await llama.getVramState().catch(() => undefined);
        if (
          !state ||
          state.total === 0 ||
          state.free >= llama.vramPaddingSize + state.total * 0.1
        )
          break;
        const oldest = this.idle.keys().next().value;
        if (!oldest) break;
        this.remove(oldest);
        await oldest.releaseContext();
      }
      return await create();
    } finally {
      unlock();
    }
  }
}

const pools = new WeakMap<Llama, ContextPool>();

export function contextPool(llama: Llama): ContextPool {
  let pool = pools.get(llama);
  if (!pool) {
    pool = new ContextPool();
    pools.set(llama, pool);
  }
  return pool;
}
