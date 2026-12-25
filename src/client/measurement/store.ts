export interface MeasurementInteractionRecord {
	id: string;
	label: string;
}

export interface MeasurementPointRecord {
	sampleId?: number;
	interaction?: MeasurementInteractionRecord;
	time: number;
	x: number;
	y: number;
	branchId?: string;
}

export interface SnapshotRecord {
	measurementHistory?: Record<string, MeasurementPointRecord[]>;
	id: string;
	simId?: string;
	time: number;
	timestamp: number;
	label: string;
	props: Record<string, unknown>;
	telemetry: Record<string, unknown>;
	state?: unknown;
	isExact: boolean;
	imageDataUrl?: string;
}

export interface SavedMoment {
	id: string;
	name: string;
	savedAt: number;
	snapshot: SnapshotRecord;
}

export interface SavedCollection {
	version: 1;
	moments: SavedMoment[];
	workspace?: SnapshotRecord;
}

export interface ExperimentStore {
	read(): Promise<SavedCollection>;
	write(value: SavedCollection): Promise<void>;
	update?(
		mutate: (current: SavedCollection) => SavedCollection,
	): Promise<SavedCollection>;
}

export type ExperimentStorageError =
	| "unavailable"
	| "invalid-data"
	| "write-failed";

type SafeParseResult<T> =
	| { success: true; data: T }
	| { success: false; error: Error };

function isPlainRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
	return typeof value === "number" && Number.isFinite(value);
}

function parseMeasurementInteraction(
	value: unknown,
): MeasurementInteractionRecord | null {
	if (!isPlainRecord(value)) return null;
	const { id, label } = value;
	if (typeof id !== "string" || id.length < 1 || id.length > 200) return null;
	if (typeof label !== "string" || label.length < 1 || label.length > 120)
		return null;
	return { id, label };
}

function parseMeasurementPoint(value: unknown): MeasurementPointRecord | null {
	if (!isPlainRecord(value)) return null;
	if (
		!isFiniteNumber(value.time) ||
		!isFiniteNumber(value.x) ||
		!isFiniteNumber(value.y)
	) {
		return null;
	}
	let sampleId: number | undefined;
	if (value.sampleId !== undefined) {
		if (
			typeof value.sampleId !== "number" ||
			!Number.isInteger(value.sampleId) ||
			value.sampleId < 0
		) {
			return null;
		}
		sampleId = value.sampleId;
	}
	let interaction: MeasurementInteractionRecord | undefined;
	if (value.interaction !== undefined) {
		const parsed = parseMeasurementInteraction(value.interaction);
		if (!parsed) return null;
		interaction = parsed;
	}
	let branchId: string | undefined;
	if (value.branchId !== undefined) {
		if (typeof value.branchId !== "string") return null;
		branchId = value.branchId;
	}
	return {
		...(sampleId !== undefined ? { sampleId } : {}),
		...(interaction !== undefined ? { interaction } : {}),
		time: value.time,
		x: value.x,
		y: value.y,
		...(branchId !== undefined ? { branchId } : {}),
	};
}

function parseSnapshot(value: unknown): SnapshotRecord | null {
	if (!isPlainRecord(value)) return null;
	if (
		typeof value.id !== "string" ||
		!isFiniteNumber(value.time) ||
		!isFiniteNumber(value.timestamp) ||
		typeof value.label !== "string" ||
		!isPlainRecord(value.props) ||
		!isPlainRecord(value.telemetry) ||
		typeof value.isExact !== "boolean"
	) {
		return null;
	}
	if (value.simId !== undefined && typeof value.simId !== "string") return null;
	if (
		value.imageDataUrl !== undefined &&
		typeof value.imageDataUrl !== "string"
	) {
		return null;
	}
	let measurementHistory: Record<string, MeasurementPointRecord[]> | undefined;
	if (value.measurementHistory !== undefined) {
		if (!isPlainRecord(value.measurementHistory)) return null;
		measurementHistory = {};
		for (const [key, list] of Object.entries(value.measurementHistory)) {
			if (!Array.isArray(list)) return null;
			const points: MeasurementPointRecord[] = [];
			for (const entry of list) {
				const parsedPoint = parseMeasurementPoint(entry);
				if (!parsedPoint) return null;
				points.push(parsedPoint);
			}
			measurementHistory[key] = points;
		}
	}
	return {
		...(measurementHistory !== undefined ? { measurementHistory } : {}),
		id: value.id,
		...(value.simId !== undefined ? { simId: value.simId } : {}),
		time: value.time,
		timestamp: value.timestamp,
		label: value.label,
		props: value.props,
		telemetry: value.telemetry,
		...(value.state !== undefined ? { state: value.state } : {}),
		isExact: value.isExact,
		...(value.imageDataUrl !== undefined
			? { imageDataUrl: value.imageDataUrl }
			: {}),
	};
}

function parseSavedCollection(value: unknown): SavedCollection | null {
	if (
		!isPlainRecord(value) ||
		value.version !== 1 ||
		!Array.isArray(value.moments)
	) {
		return null;
	}
	const moments: SavedMoment[] = [];
	for (const item of value.moments) {
		if (!isPlainRecord(item)) return null;
		if (
			typeof item.id !== "string" ||
			typeof item.name !== "string" ||
			typeof item.savedAt !== "number"
		) {
			return null;
		}
		const snapshot = parseSnapshot(item.snapshot);
		if (!snapshot) return null;
		moments.push({
			id: item.id,
			name: item.name,
			savedAt: item.savedAt,
			snapshot,
		});
	}
	let workspace: SnapshotRecord | undefined;
	if (value.workspace !== undefined) {
		const parsedWorkspace = parseSnapshot(value.workspace);
		if (!parsedWorkspace) return null;
		workspace = parsedWorkspace;
	}
	return {
		version: 1,
		moments,
		...(workspace !== undefined ? { workspace } : {}),
	};
}

function makeSchema<T>(
	label: string,
	parser: (value: unknown) => T | null,
): {
	safeParse(value: unknown): SafeParseResult<T>;
	parse(value: unknown): T;
} {
	return {
		safeParse(value: unknown): SafeParseResult<T> {
			const data = parser(value);
			return data
				? { success: true, data }
				: { success: false, error: new Error(`Invalid ${label}`) };
		},
		parse(value: unknown): T {
			const data = parser(value);
			if (!data) throw new Error(`Invalid ${label}`);
			return data;
		},
	};
}

export const measurementInteractionSchema = makeSchema(
	"measurement interaction",
	parseMeasurementInteraction,
);

export const savedCollectionSchema = makeSchema(
	"saved collection",
	parseSavedCollection,
);

export function experimentStore(
	factory: IDBFactory | undefined,
	scope: string,
): ExperimentStore {
	const database = () =>
		new Promise<IDBDatabase>((resolve, reject) => {
			if (!factory)
				return reject(
					new Error("unavailable" satisfies ExperimentStorageError),
				);
			const request = factory.open("mr-md-saved-experiments", 1);
			request.onupgradeneeded = () => {
				if (!request.result.objectStoreNames.contains("experiments")) {
					request.result.createObjectStore("experiments");
				}
			};
			request.onsuccess = () => {
				const db = request.result;
				db.onversionchange = () => db.close();
				resolve(db);
			};
			request.onerror = () =>
				reject(new Error("unavailable" satisfies ExperimentStorageError));
			request.onblocked = () =>
				reject(new Error("unavailable" satisfies ExperimentStorageError));
		});
	return {
		async read() {
			const db = await database();
			try {
				const value = await new Promise<unknown>((resolve, reject) => {
					const request = db
						.transaction("experiments")
						.objectStore("experiments")
						.get(scope);
					request.onsuccess = () => resolve(request.result);
					request.onerror = () => reject(new Error("unavailable"));
				});
				if (value === undefined) {
					const moments = new Map<string, SavedMoment>();
					// Older builds scoped records to the generated iframe, so runtime edits
					// stranded them under a different hash. Keep those records intact.
					if (scope.endsWith(":saved")) {
						await new Promise<void>((resolve, reject) => {
							const request = db
								.transaction("experiments")
								.objectStore("experiments")
								.openCursor();
							request.onerror = () => reject(new Error("unavailable"));
							request.onsuccess = () => {
								const cursor = request.result;
								if (!cursor) return resolve();
								const key = String(cursor.key);
								if (
									key.startsWith(`${scope}:`) &&
									/^\d+$/.test(key.slice(scope.length + 1))
								) {
									const parsed = savedCollectionSchema.safeParse(cursor.value);
									if (!parsed.success) return reject(new Error("invalid-data"));
									for (const moment of parsed.data.moments) {
										if (!moments.has(moment.id)) moments.set(moment.id, moment);
									}
								}
								cursor.continue();
							};
						});
					}
					const recovered: SavedCollection = {
						version: 1,
						moments: [...moments.values()].sort(
							(a, b) => b.savedAt - a.savedAt,
						),
					};
					// Write even an empty collection once, so deleted states cannot return
					// from legacy records on the next load.
					await new Promise<void>((resolve, reject) => {
						const tx = db.transaction("experiments", "readwrite");
						tx.oncomplete = () => resolve();
						tx.onerror = tx.onabort = () => reject(new Error("write-failed"));
						tx.objectStore("experiments").put(recovered, scope);
					});
					return recovered;
				}
				const parsed = savedCollectionSchema.safeParse(value);
				if (!parsed.success)
					throw new Error("invalid-data" satisfies ExperimentStorageError);
				return parsed.data;
			} finally {
				db.close();
			}
		},
		async update(mutate) {
			const db = await database();
			try {
				return await new Promise<SavedCollection>((resolve, reject) => {
					const tx = db.transaction("experiments", "readwrite");
					const objects = tx.objectStore("experiments");
					let next: SavedCollection;
					let failure: unknown;
					tx.oncomplete = () => resolve(next);
					tx.onerror = tx.onabort = () =>
						reject(failure || new Error("write-failed"));
					const request = objects.get(scope);
					request.onerror = () => {
						failure = new Error("unavailable" satisfies ExperimentStorageError);
						try {
							tx.abort();
						} catch {}
					};
					request.onsuccess = () => {
						try {
							const current =
								request.result === undefined
									? { version: 1 as const, moments: [] }
									: savedCollectionSchema.parse(request.result);
							next = savedCollectionSchema.parse(mutate(current));
							objects.put(next, scope);
						} catch (error) {
							failure = error;
							try {
								tx.abort();
							} catch {}
						}
					};
				});
			} finally {
				db.close();
			}
		},
		async write(value) {
			const validated = savedCollectionSchema.parse(value);
			const db = await database();
			try {
				await new Promise<void>((resolve, reject) => {
					const tx = db.transaction("experiments", "readwrite");
					tx.oncomplete = () => resolve();
					tx.onerror = tx.onabort = () =>
						reject(new Error("write-failed" satisfies ExperimentStorageError));
					tx.objectStore("experiments").put(validated, scope);
				});
			} finally {
				db.close();
			}
		},
	};
}
