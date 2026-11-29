type TransientKind = "lab" | "world";
type CloseReason = "back" | "navigation";

interface TransientView {
	kind: TransientKind;
	close: (reason: CloseReason) => void;
}

interface ActiveView extends TransientView {
	source: string;
	hasEntry: boolean;
}

const entryKeys = { lab: "bkLab", world: "bkWorld" } as const;
const histories = new WeakMap<Window, ReturnType<typeof createLessonHistory>>();

export function lessonHistory(win: Window = window) {
	let history = histories.get(win);
	if (!history) {
		history = createLessonHistory(win);
		histories.set(win, history);
	}
	return history;
}

function createLessonHistory(win: Window) {
	let active: ActiveView | undefined;
	let onRoutePop: (() => void) | undefined;
	let pending: { promise: Promise<void>; finish: () => void } | undefined;

	function clearEntry() {
		const state = win.history.state;
		if (!state?.bkLab && !state?.bkWorld) return;
		const { bkLab: _lab, bkWorld: _world, ...route } = state;
		win.history.replaceState(route, "");
	}

	function dismissTransient(kind: TransientKind) {
		if (active?.kind !== kind) return;
		const { hasEntry } = active;
		active = undefined;
		if (!hasEntry) return;

		let resolve: () => void;
		const promise = new Promise<void>((done) => {
			resolve = done;
		});
		const finish = () => {
			clearTimeout(timeout);
			pending = undefined;
			resolve();
		};
		const timeout = setTimeout(() => {
			clearEntry();
			finish();
		}, 350);
		pending = { promise, finish };
		try {
			win.history.back();
		} catch {
			clearEntry();
			finish();
		}
	}

	win.addEventListener("popstate", () => {
		if (pending) {
			pending.finish();
			return;
		}
		if (active) {
			const view = active;
			active = undefined;
			view.close("back");
			if (win.location.href === view.source) return;
		}
		clearEntry();
		onRoutePop?.();
	});

	return {
		openTransient(view: TransientView) {
			if (!win.history?.pushState || active?.kind === view.kind) return;
			const leaving = active;
			const opening: ActiveView = {
				...view,
				source: win.location.href,
				hasEntry: false,
			};
			active = opening;
			leaving?.close("navigation");

			const writeEntry = () => {
				if (active !== opening) return;
				const { bkLab, bkWorld, ...route } = win.history.state ?? {};
				const state = { ...route, [entryKeys[view.kind]]: true };
				if (bkLab || bkWorld) win.history.replaceState(state, "");
				else win.history.pushState(state, "");
				opening.hasEntry = true;
			};
			if (pending) void pending.promise.then(writeEntry);
			else writeEntry();
		},
		dismissTransient,
		async closeForReload() {
			if (active) {
				const view = active;
				dismissTransient(view.kind);
				view.close("navigation");
			}
			await pending?.promise;
		},
		closeForNavigation(): boolean {
			if (!active) return false;
			const view = active;
			active = undefined;
			view.close("navigation");
			return view.hasEntry;
		},
		forgetTransient(kind: TransientKind) {
			if (active?.kind !== kind) return;
			active = undefined;
			clearEntry();
		},
		waitForTraversal() {
			return pending?.promise;
		},
		onRoutePop(callback: () => void) {
			onRoutePop = callback;
		},
	};
}
