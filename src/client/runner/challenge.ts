import { escapeHtml } from "../shared/fallback-highlight.js";
import { activeExecutions, type RunnerEl } from "./config.js";
import { setRunButtonState } from "./editor-dom.js";
import {
	type RunResult,
	runCompiled,
	runJavaScript,
	runPython,
	stripTypeScript,
} from "./executors.js";

export function evaluateChallenge(
	runner: HTMLElement,
	actualOutput: string,
	logsEl: HTMLElement,
	statusEl: HTMLElement | null,
): void {
	if (runner.getAttribute("data-challenge") !== "true") return;

	const expected = (runner.getAttribute("data-expected") || "").trim();
	const matchType = runner.getAttribute("data-match") || "exact";
	const actual = actualOutput.trim();

	let passed = false;
	if (matchType === "regex") {
		try {
			passed = new RegExp(expected, "m").test(actual);
		} catch {
			passed = false;
		}
	} else if (matchType === "contains") {
		const targetLines = expected
			.split("\n")
			.map((l) => l.trim())
			.filter(Boolean);
		passed = targetLines.every((tl) => actual.includes(tl));
	} else {
		passed = actual === expected;
	}

	const challengeCard = document.createElement("div");
	if (passed) {
		challengeCard.className = "bk-challenge-card success";
		challengeCard.innerHTML = `
      <div class="bk-challenge-icon">🎉</div>
      <div class="bk-challenge-info">
        <div class="bk-challenge-title">Correct! Challenge Passed</div>
        <div class="bk-challenge-desc">Output matches expected criteria. Excellent work!</div>
      </div>
    `;
		if (statusEl) {
			statusEl.textContent = "Passed";
			statusEl.className = "bk-runner-status success";
		}
	} else {
		challengeCard.className = "bk-challenge-card error";
		challengeCard.innerHTML = `
      <div class="bk-challenge-header">
        <span class="bk-challenge-badge">Mismatch</span>
        <span>Output did not match expected goal</span>
      </div>
      <div class="bk-diff-grid">
        <div class="bk-diff-col">
          <span class="bk-diff-label">Expected:</span>
          <pre class="bk-diff-box">${escapeHtml(expected)}</pre>
        </div>
        <div class="bk-diff-col">
          <span class="bk-diff-label">Actual:</span>
          <pre class="bk-diff-box">${escapeHtml(actual || "(empty output)")}</pre>
        </div>
      </div>
    `;
		if (statusEl) {
			statusEl.textContent = "Mismatch";
			statusEl.className = "bk-runner-status error";
		}
	}

	logsEl.prepend(challengeCard);
}

export async function executeRunnerBlock(runner: RunnerEl): Promise<void> {
	const mode = runner.getAttribute("data-mode") || "run";
	const isTwoStep = mode === "two-step";
	const runBtn = runner.querySelector<HTMLButtonElement>(".bk-run-btn");

	if (activeExecutions.has(runner)) {
		if (isTwoStep && !runner.__bk_binary_ready) return;
		if (Date.now() - (runner.__bk_exec_start || 0) < 1000) return;

		const exec = activeExecutions.get(runner);
		if (exec) {
			exec.abort();
			activeExecutions.delete(runner);
		}
		if (runBtn) setRunButtonState(runBtn, false, runner);
		return;
	}

	runner.__bk_exec_start = Date.now();

	const lang = (runner.getAttribute("data-lang") || "javascript").toLowerCase();
	const textarea =
		runner.querySelector<HTMLTextAreaElement>(".bk-runner-editor");
	const outputEl = runner.querySelector<HTMLElement>(".bk-runner-output");
	const logsEl = runner.querySelector<HTMLElement>(".bk-runner-logs");
	const statusEl = runner.querySelector<HTMLElement>(".bk-runner-status");
	const durationEl = runner.querySelector<HTMLElement>(".bk-runner-duration");

	if (!textarea || !runBtn || !outputEl || !logsEl) return;

	if (isTwoStep && runner.__bk_binary_ready && runner.__bk_compiled_cache) {
		const cached = runner.__bk_compiled_cache;
		outputEl.style.display = "block";
		logsEl.innerHTML = "";

		const shellDiv = document.createElement("div");
		shellDiv.className = "bk-log-entry bk-log-cmd";
		shellDiv.textContent = "$ ./a.out";
		logsEl.appendChild(shellDiv);

		let actualOutput = "";
		for (const entry of cached.entries) {
			const div = document.createElement("div");
			div.className = `bk-log-entry bk-log-${entry.level}`;
			div.textContent = entry.text;
			logsEl.appendChild(div);
			if (entry.level === "info" || entry.level === "return") {
				actualOutput += (actualOutput ? "\n" : "") + entry.text;
			}
		}

		if (statusEl) {
			statusEl.textContent = "Done";
			statusEl.className = "bk-runner-status success";
		}
		if (durationEl) durationEl.textContent = "(0.4ms) ⚡ Binary Executed";

		evaluateChallenge(runner, actualOutput, logsEl, statusEl);
		return;
	}

	const code = runner.__bk_cm_view
		? runner.__bk_cm_view.state.doc.toString()
		: textarea.value;
	const parsedTimeout = Number.parseInt(
		runner.getAttribute("data-timeout") || "3000",
		10,
	);
	const timeout =
		Number.isFinite(parsedTimeout) && parsedTimeout > 0 ? parsedTimeout : 3000;
	const stdin = runner.getAttribute("data-stdin") || "";

	setRunButtonState(runBtn, true, runner);
	outputEl.style.display = "block";
	logsEl.innerHTML = "";
	if (statusEl) {
		statusEl.textContent = isTwoStep ? "Compiling..." : "Running...";
		statusEl.className = "bk-runner-status";
	}
	if (durationEl) durationEl.textContent = "";

	let entryCount = 0;
	const capturedEntries: Array<{ level: string; text: string }> = [];
	let capturedOutput = "";

	const appendLog = (entry: { level: string; text: string }) => {
		entryCount++;
		capturedEntries.push(entry);
		const div = document.createElement("div");
		div.className = `bk-log-entry bk-log-${entry.level}`;
		div.textContent = entry.text;
		logsEl.appendChild(div);
		logsEl.scrollTop = logsEl.scrollHeight;

		if (entry.level === "info" || entry.level === "return") {
			capturedOutput += (capturedOutput ? "\n" : "") + entry.text;
		}
	};

	let abortCallback: (() => void) | null = null;
	const execToken = {
		abort: () => {
			if (abortCallback) abortCallback();
		},
	};
	activeExecutions.set(runner, execToken);

	const registerAbort = (fn: () => void) => {
		abortCallback = fn;
	};

	let result: RunResult;
	try {
		if (
			lang === "javascript" ||
			lang === "js" ||
			lang === "node" ||
			lang === "mjs"
		) {
			result = await runJavaScript(code, timeout, appendLog, registerAbort);
		} else if (lang === "typescript" || lang === "ts") {
			result = await runJavaScript(
				stripTypeScript(code),
				timeout,
				appendLog,
				registerAbort,
			);
		} else if (
			lang === "python" ||
			lang === "py" ||
			lang === "py3" ||
			lang === "python3"
		) {
			result = await runPython(code, timeout, appendLog, registerAbort);
		} else {
			result = await runCompiled(
				lang,
				code,
				stdin,
				timeout,
				appendLog,
				registerAbort,
			);
		}
	} catch (fatalErr: unknown) {
		const errObj = fatalErr as { message?: string };
		const msg = errObj?.message || String(fatalErr);
		result = { success: false, duration: 0, error: msg };
		appendLog({ level: "error", text: msg });
	} finally {
		if (activeExecutions.get(runner) === execToken) {
			activeExecutions.delete(runner);
		}
	}

	// Ignore stale settlement if user stopped & restarted another run on this runner.
	if (activeExecutions.has(runner)) return;

	if (isTwoStep) {
		if (result.success) {
			runner.__bk_binary_ready = true;
			runner.__bk_compiled_cache = {
				success: true,
				duration: result.duration,
				entries: capturedEntries.filter((e) => !e.text.startsWith("Compiling")),
			};

			logsEl.innerHTML = "";
			const okDiv = document.createElement("div");
			okDiv.className = "bk-log-entry bk-log-build-ok";
			okDiv.textContent = `✔ Compilation successful (${result.duration}ms). Machine binary is ready to run!`;
			logsEl.appendChild(okDiv);

			if (statusEl) {
				statusEl.textContent = "Binary Ready";
				statusEl.className = "bk-runner-status success";
			}
			if (durationEl) durationEl.textContent = `(Build: ${result.duration}ms)`;
		} else if (statusEl) {
			statusEl.textContent = "Build Failed";
			statusEl.className = "bk-runner-status error";
		}
		setRunButtonState(runBtn, false, runner);
		return;
	}

	setRunButtonState(runBtn, false, runner);

	if (entryCount === 0) {
		const emptyDiv = document.createElement("div");
		emptyDiv.className = "bk-log-entry bk-log-empty";
		emptyDiv.textContent = "(Program exited with no output)";
		logsEl.appendChild(emptyDiv);
	}

	if (statusEl) {
		statusEl.textContent = result.success ? "Done" : "Error";
		statusEl.className = `bk-runner-status ${result.success ? "success" : "error"}`;
	}
	if (durationEl) durationEl.textContent = `(${result.duration}ms)`;

	if (result.success) {
		evaluateChallenge(runner, capturedOutput, logsEl, statusEl);
	}
}
