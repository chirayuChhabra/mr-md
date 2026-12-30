import { createHash } from "node:crypto";

const DEFAULT_MAX_CACHE_ENTRIES = 500;

/**
 * Content-hashed build cache shared across incremental builds for an extension.
 * Bounded with FIFO eviction to avoid unbounded memory growth in long dev sessions.
 */
export class ExtensionBuildCache {
	private readonly store = new Map<string, unknown>();
	private readonly maxEntries: number;

	constructor(maxEntries = DEFAULT_MAX_CACHE_ENTRIES) {
		this.maxEntries = maxEntries;
	}

	private hashKey(scope: string, key: string): string {
		return createHash("sha256").update(`${scope}\0${key}`).digest("hex");
	}

	async getOrCompute<T>(
		scope: string,
		key: string,
		compute: () => T | Promise<T>,
	): Promise<T> {
		const hashed = this.hashKey(scope, key);
		if (this.store.has(hashed)) {
			return this.store.get(hashed) as T;
		}
		const value = await compute();
		if (this.store.size >= this.maxEntries) {
			const oldest = this.store.keys().next().value;
			if (oldest !== undefined) this.store.delete(oldest);
		}
		this.store.set(hashed, value);
		return value;
	}

	clear(): void {
		this.store.clear();
	}

	get size(): number {
		return this.store.size;
	}
}

export const sharedExtensionBuildCache = new ExtensionBuildCache();
