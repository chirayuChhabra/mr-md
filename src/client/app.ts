import { bkIsPhone, bkWatchDevice } from "./device.js";
import {
	mountClientExtensions,
	registerClientExtension,
	setExtensionActivityActive,
	unmountClientExtensions,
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
import { bkInitRouter } from "./router.js";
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

const historyApi = lessonHistory();
window.MrMarkdown = {
	registerExtension: registerClientExtension,
	mountExtensions: mountClientExtensions,
	unmountExtensions: unmountClientExtensions,
	setActivityActive: setExtensionActivityActive,
	history: {
		openTransient: (view) => historyApi.openTransient(view),
		dismissTransient: (kind) => historyApi.dismissTransient(kind),
		forgetTransient: (kind) => historyApi.forgetTransient(kind),
	},
};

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

document.addEventListener("DOMContentLoaded", () => {
	bkApplyPageSettings();
	wireOnce();
	initOnPageLoad();
});

window.addEventListener("bk-page-loaded", () => {
	initOnPageLoad();
});
