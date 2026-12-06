import { bkWireWorkspace } from "./workspace.js";

export {
	BK_PHONE_MEDIA_QUERY,
	BK_TOUCH_MEDIA_QUERY,
	bkIsPhone,
	bkIsTouch,
	bkSyncDeviceAttributes,
	bkWatchDevice,
} from "./device.js";
export {
	bkInitCodeCopy,
	bkInitCodeVariants,
	bkWireCodeCopy,
	bkWireCodeVariants,
} from "./ui/code-blocks.js";
export {
	bkWireLastLessonTracking,
	bkWireScrollProgress,
	bkWireScrollSpy,
} from "./ui/reading.js";
export {
	bkWireSidebarToggle,
	type PhoneDrawerPanel,
} from "./ui/sidebar.js";

export function bkWireMaximizeControls(): void {
	bkWireWorkspace();
}
