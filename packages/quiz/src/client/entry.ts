import { setupExtension } from "mr-md/kit/client";
import { bkWireQuizzes } from "./quiz.js";

setupExtension("@mr-md/quiz", {
	boot: () => bkWireQuizzes(),
	lifecycle: {},
});
