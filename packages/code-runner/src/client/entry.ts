import { setupExtension } from "mr-md/kit/client";
import { bkInitCodeRunners, bkWireCodeRunners } from "./runner.js";

setupExtension("@mr-md/code-runner", {
	boot: () => bkWireCodeRunners(),
	init: () => bkInitCodeRunners(),
});
