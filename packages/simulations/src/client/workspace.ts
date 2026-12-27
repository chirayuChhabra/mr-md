export {
	bkCollapseLab,
	bkExpandLab,
	bkToggleExpandLab,
	type LabExpansionOptions,
} from "./workspace/expand.js";
export {
	bkResetLab,
	bkResumeSimulationIfPaused,
	bkSetLabPlayback,
	bkSyncLabPauseOverlay,
	syncSnapshotViewingState,
} from "./workspace/playback.js";
export {
	bkSelectInspectorTab,
	bkSelectMeasurementView,
} from "./workspace/tabs.js";
export { bkWireWorkspace, isTextEditable } from "./workspace/wiring.js";
