import type { ClientExtensionLifecycle, MrmdClientSdk } from "../kit/types.js";
import { bkIsPhone, bkWatchDevice } from "./device.js";
import {
	markClientRuntimeReady,
	mountClientExtensions,
	registerClientExtension,
	registerClientIsland,
	wireExtensionBar,
} from "./extensions.js";
import {
	bkInitInteractiveFrames,
	bkWireInteractiveFrames,
} from "./interactive.js";
import { reloadLessonDocument } from "./lesson-document.js";
import { lessonHistory } from "./lesson-history.js";
import { bkInitMedia, bkWireMedia } from "./media.js";
import { bkApplyPageSettings } from "./presentation.js";
import { bkInitRouter, navigateTo } from "./router.js";
import { createMrmdClientSdk, type InternalHistoryApi } from "./sdk.js";
import type { MrMdWindow } from "./shared/contracts.js";
import { bkBroadcastTheme, bkWireThemeControls } from "./theme.js";
import {
	bkInitCodeCopy,
	bkInitCodeVariants,
	bkWireCodeCopy,
	bkWireCodeVariants,
	bkWireLastLessonTracking,
	bkWireScrollProgress,
	bkWireScrollSpy,
	bkWireSidebarToggle,
} from "./ui.js";

function wireOnce(): void {
	const win = window as MrMdWindow;
	if (win.__bk_wired_once) return;
	win.__bk_wired_once = true;

	bkInitRouter();
	bkWireMedia();
	bkWireSidebarToggle();
	bkWireThemeControls();
	bkWireInteractiveFrames();
	bkWireCodeCopy();
	bkWireCodeVariants();
	wireExtensionBar();

	const onDeviceChange = () => {
		if (
			document.querySelector('meta[name="bk-phone-app"]') &&
			bkIsPhone() !== document.documentElement.hasAttribute("data-phone-app")
		) {
			location.reload();
			return;
		}
		bkInitInteractiveFrames();
		window.dispatchEvent(
			new CustomEvent("bk-device-change", {
				detail: { isPhone: bkIsPhone() },
			}),
		);
	};
	bkWatchDevice(onDeviceChange);
}

function initOnPageLoad(): void {
	bkApplyPageSettings();
	bkInitMedia();
	bkInitCodeCopy();
	bkInitCodeVariants();
	bkInitInteractiveFrames();
	bkWireScrollSpy();
	bkWireScrollProgress();
	bkWireLastLessonTracking();
	bkBroadcastTheme();
	mountClientExtensions();
}

const historyApi: InternalHistoryApi = (() => {
	const h = lessonHistory();
	return {
		openTransient: (view) => h.openTransient(view),
		dismissTransient: (kind) => h.dismissTransient(kind),
		forgetTransient: (kind) => h.forgetTransient(kind),
	};
})();

type RuntimeMrMarkdown = MrmdClientSdk & {
	__registerIsland: typeof registerClientIsland;
	/** Internal transient-history bridge kept at runtime for first-party overlays. */
	history: InternalHistoryApi;
};

const sdk = createMrmdClientSdk({
	historyApi,
	navigate: navigateTo,
});

(window as Window & { MrMarkdown?: RuntimeMrMarkdown }).MrMarkdown =
	Object.assign(sdk, {
		__registerIsland: registerClientIsland,
		history: historyApi,
	});

// Replay any extensions or standalone islands registered before window.MrMarkdown initialized.
const winPending = window as Window & {
	__mrmdPendingExtensions?: Array<{
		name: string;
		lifecycle: ClientExtensionLifecycle;
	}>;
	__mrmdPendingIslands?: Array<{
		ext: string;
		island: string;
		mod: unknown;
	}>;
	__mrmdPendingSetups?: Array<() => void>;
};

if (Array.isArray(winPending.__mrmdPendingExtensions)) {
	for (const item of winPending.__mrmdPendingExtensions) {
		registerClientExtension(item.name, item.lifecycle);
	}
	winPending.__mrmdPendingExtensions.length = 0;
}

if (Array.isArray(winPending.__mrmdPendingIslands)) {
	for (const item of winPending.__mrmdPendingIslands) {
		registerClientIsland(item.ext, item.island, item.mod);
	}
	winPending.__mrmdPendingIslands.length = 0;
}

window.addEventListener("bk-dev-reload", (event) => {
	const request = (
		event as CustomEvent<{
			document: Document;
			complete: (result: Promise<boolean>) => void;
		}>
	).detail;
	if (
		!(request?.document instanceof Document) ||
		typeof request.complete !== "function"
	) {
		return;
	}
	request.complete(reloadLessonDocument(request.document));
});

function bootClientRuntime(): void {
	wireOnce();
	markClientRuntimeReady();
	initOnPageLoad();
	if (Array.isArray(winPending.__mrmdPendingSetups)) {
		const pending = winPending.__mrmdPendingSetups.splice(0);
		for (const runSetup of pending) {
			runSetup();
		}
	}
}

if (document.readyState === "loading") {
	document.addEventListener("DOMContentLoaded", bootClientRuntime, {
		once: true,
	});
} else {
	bootClientRuntime();
}

window.addEventListener("bk-page-loaded", () => {
	initOnPageLoad();
});
