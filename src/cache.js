// Small TTL cache. Timestamps are epoch milliseconds from the injected clock
// so tests can move time without waiting.
export class TtlCache {
  constructor(now = () => Date.now()) {
    this.now = now;
    this.store = new Map();
  }

  get(key) {
    const hit = this.store.get(key);
    if (!hit) return null;
    if (this.now() >= hit.expiresAt) {
      this.store.delete(key);
      return null;
    }
    return hit.value;
  }

  set(key, value, ttlMs) {
    this.store.set(key, { value, expiresAt: this.now() + ttlMs });
  }

  get size() {
    return this.store.size;
  }
}
