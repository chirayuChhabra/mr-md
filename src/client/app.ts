import { bkIsPhone, bkWatchDevice } from "./device.js";
import {
	mountClientExtensions,
	registerClientExtension,
	setExtensionActivityActive,
	unmountClientExtensions,
	wireExtensionBar,
} from "./extensions.js";
import { bkInitInspectors } from "./inspector.js";
import {
	bkInitInteractiveFrames,
	bkWireInteractiveFrames,
} from "./interactive.js";
import { reloadLessonDocument } from "./lesson-document.js";
import { bkInitMedia, bkWireMedia } from "./media.js";
import { bkApplyPageSettings } from "./presentation.js";
import { bkWireQuizzes } from "./quiz.js";
import { bkInitRouter } from "./router.js";
import { bkInitCodeRunners, bkWireCodeRunners } from "./runner.js";
import type { MrMdWindow } from "./shared/contracts.js";
import { bkInitSimControls, bkWireSimControls } from "./simulation.js";
import { bkInitSteps, bkWireSteps } from "./steps.js";
import { bkInitTelemetry, bkWireTelemetry } from "./telemetry.js";
import { bkBroadcastTheme, bkWireThemeControls } from "./theme.js";
import {
	bkInitCodeCopy,
	bkInitCodeVariants,
	bkWireCodeCopy,
	bkWireCodeVariants,
	bkWireLastLessonTracking,
	bkWireMaximizeControls,
	bkWireScrollProgress,
	bkWireScrollSpy,
	bkWireSidebarToggle,
} from "./ui.js";
import { bkCollapseLab } from "./workspace.js";
import {
	bkExitWorld,
	bkInitWorldPortals,
	bkWireWorldPortals,
} from "./world.js";

function wireOnce(): void {
	const win = window as MrMdWindow;
	if (win.__bk_wired_once) return;
	win.__bk_wired_once = true;

	bkInitRouter();
	bkWireMedia();
	bkWireMaximizeControls();
	bkWireSidebarToggle();
	bkWireThemeControls();
	bkWireSimControls();
	bkWireTelemetry();
	bkWireInteractiveFrames();
	bkWireCodeCopy();
	bkWireCodeVariants();
	bkWireCodeRunners();
	bkWireQuizzes();
	bkWireWorldPortals();
	bkWireSteps();
	wireExtensionBar();

	const onDeviceChange = () => {
		if (
			document.querySelector('meta[name="bk-phone-app"]') &&
			bkIsPhone() !== document.documentElement.hasAttribute("data-phone-app")
		) {
			location.reload();
			return;
		}
		if (bkIsPhone()) {
			bkCollapseLab();
			bkExitWorld();
		}
		bkInitSimControls();
		bkInitSteps();
		bkInitWorldPortals();
		bkInitInteractiveFrames();
	};
	bkWatchDevice(onDeviceChange);
}

function initOnPageLoad(): void {
	bkApplyPageSettings();
	bkInitMedia();
	bkInitCodeCopy();
	bkInitCodeVariants();
	bkInitCodeRunners();
	bkInitSimControls();
	bkInitTelemetry();
	bkInitInspectors();
	bkInitInteractiveFrames();
	bkInitWorldPortals();
	bkInitSteps();
	bkWireScrollSpy();
	bkWireScrollProgress();
	bkWireLastLessonTracking();
	bkBroadcastTheme();
	mountClientExtensions();
}

window.MrMarkdown = {
	registerExtension: registerClientExtension,
	mountExtensions: mountClientExtensions,
	unmountExtensions: unmountClientExtensions,
	setActivityActive: setExtensionActivityActive,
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
