import type { MrmdExtension } from "./types.js";

export interface OrderableExtension {
	extension: MrmdExtension;
	builtin?: boolean;
}

function enforceBucket(enforce?: "pre" | "post"): number {
	if (enforce === "pre") return 0;
	if (enforce === "post") return 2;
	return 1;
}

/**
 * Order extensions so builtins come first, then non-builtins sorted by
 * `dependsOn` constraints with `enforce` (`"pre"` < normal < `"post"`)
 * and original registration order as deterministic tie-breakers.
 */
export function orderExtensions<T extends OrderableExtension>(items: T[]): T[] {
	const builtins: T[] = [];
	const userItems: T[] = [];
	for (const item of items) {
		if (item.builtin) builtins.push(item);
		else userItems.push(item);
	}
	if (userItems.length <= 1) {
		// Still validate dependsOn against loaded names even for a single extension.
		const loadedNames = new Set(
			items.map((item) => item.extension.name.trim()),
		);
		for (const item of userItems) {
			const name = item.extension.name.trim();
			for (const dep of item.extension.dependsOn ?? []) {
				const depName = dep.trim();
				if (depName === name) {
					throw new Error(
						`Circular extension dependency detected: ${name} -> ${name}`,
					);
				}
				if (!loadedNames.has(depName)) {
					throw new Error(
						`Extension "${name}" depends on "${depName}", which is not loaded.`,
					);
				}
			}
		}
		return [...builtins, ...userItems];
	}

	const builtinNames = new Set(
		builtins.map((item) => item.extension.name.trim()),
	);
	const userByName = new Map<string, number>();
	for (let i = 0; i < userItems.length; i++) {
		userByName.set(userItems[i].extension.name.trim(), i);
	}

	const depsOf: number[][] = userItems.map(() => []);
	const dependentsOf: number[][] = userItems.map(() => []);
	const indegree = new Array<number>(userItems.length).fill(0);

	for (let i = 0; i < userItems.length; i++) {
		const ext = userItems[i].extension;
		const name = ext.name.trim();
		const seenDeps = new Set<string>();
		for (const rawDep of ext.dependsOn ?? []) {
			const depName = rawDep.trim();
			if (!depName || seenDeps.has(depName)) continue;
			seenDeps.add(depName);
			if (depName === name) {
				throw new Error(
					`Circular extension dependency detected: ${name} -> ${name}`,
				);
			}
			if (builtinNames.has(depName)) continue;
			const depIdx = userByName.get(depName);
			if (depIdx === undefined) {
				throw new Error(
					`Extension "${name}" depends on "${depName}", which is not loaded.`,
				);
			}
			depsOf[i].push(depIdx);
			dependentsOf[depIdx].push(i);
			indegree[i]++;
		}
	}

	// Deterministic priority Kahn sort: lowest (enforceBucket, originalIndex) first.
	const ready: number[] = [];
	for (let i = 0; i < userItems.length; i++) {
		if (indegree[i] === 0) ready.push(i);
	}

	const compareIndices = (a: number, b: number): number => {
		const ba = enforceBucket(userItems[a].extension.enforce);
		const bb = enforceBucket(userItems[b].extension.enforce);
		return ba - bb || a - b;
	};

	const orderedUser: T[] = [];
	while (ready.length > 0) {
		ready.sort(compareIndices);
		const next = ready.shift();
		if (next === undefined) break;
		orderedUser.push(userItems[next]);
		for (const dependent of dependentsOf[next]) {
			indegree[dependent]--;
			if (indegree[dependent] === 0) {
				ready.push(dependent);
			}
		}
	}

	if (orderedUser.length !== userItems.length) {
		// Find an exact cycle path for a clear diagnostic message.
		const state = new Array<0 | 1 | 2>(userItems.length).fill(0);
		const stack: number[] = [];
		const findCycle = (idx: number): string[] | null => {
			state[idx] = 1;
			stack.push(idx);
			for (const dep of depsOf[idx]) {
				if (state[dep] === 1) {
					const start = stack.indexOf(dep);
					const cycle = [...stack.slice(start), dep].map((i) =>
						userItems[i].extension.name.trim(),
					);
					return cycle;
				}
				if (state[dep] === 0) {
					const hit = findCycle(dep);
					if (hit) return hit;
				}
			}
			stack.pop();
			state[idx] = 2;
			return null;
		};
		for (let i = 0; i < userItems.length; i++) {
			if (indegree[i] > 0 && state[i] === 0) {
				const cycle = findCycle(i);
				if (cycle) {
					throw new Error(
						`Circular extension dependency detected: ${cycle.join(" -> ")}`,
					);
				}
			}
		}
		throw new Error("Circular extension dependency detected");
	}

	return [...builtins, ...orderedUser];
}
