import { isSafeDependencyUrl } from "../shared/config.js";
import { escAttr } from "../shared/html.js";
import { canvasFramingRuntime } from "./canvas-framing.js";
import { minifyInlineJs, sharedIframePreamble } from "./iframe-shared.js";
import { canvasPlaybackRuntime } from "./simulation-runtime.js";

export function stepsIframeDoc(
	js: string,
	props: string,
	dependencies?: string[],
): string {
	const scriptTags = (dependencies ?? [])
		.filter((url) => isSafeDependencyUrl(url))
		.map((url) => `<script src="${escAttr(url)}"></script>`)
		.join("\n");
	const simJsBase64 = Buffer.from(js).toString("base64");
	const doc = `<!DOCTYPE html><html><head>
${scriptTags}
<style>
  html, body {
    height: 100%;
    width: 100%;
    margin: 0;
    padding: 0;
    overflow: hidden;
    background: transparent;
    display: flex;
    align-items: center;
    justify-content: center;
  }
  canvas {
    display: block;
    touch-action: none;
    transform-origin: center center;
    flex-shrink: 0;
  }
  body {
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  }
</style>
</head><body>
<canvas id="c" width="800" height="450"></canvas>
<script id="bk-sim-props" type="application/json">${props}</script>
<script>
window.__simProps = JSON.parse(document.getElementById("bk-sim-props").textContent || "{}");
window.__loop = false;
window.bkSetupCalled = false;
${sharedIframePreamble(true)}
${minifyInlineJs(`
window.__bkStepCallbacks = [];
window.__bkResetCallbacks = [];
window.__currentStepIndex = typeof window.__simProps.step === "number" ? window.__simProps.step : 0;
window.__currentStepData = null;
window.__renderFrame = function() {};
window.__startLoop = function() { window.__loop = true; };
window.__stopLoop = function() { window.__loop = false; };

window.addEventListener("error", function(e) {
  console.error("Simulation Error:", e.error || e.message);
  const errDiv = document.createElement("div");
  errDiv.style.cssText = "position:absolute;inset:0;padding:20px;color:#ef4444;background:rgba(15,23,42,0.96);font-family:monospace;font-size:13px;z-index:9999;overflow:auto;";
  const title = document.createElement("h4");
  title.textContent = "Simulation Error";
  const detail = document.createElement("pre");
  detail.style.cssText = "white-space:pre-wrap;margin:0;";
  detail.textContent = String((e.error ? (e.error.stack || e.error.message) : e.message));
  errDiv.replaceChildren(title, detail);
  document.body.appendChild(errDiv);
});

window.addEventListener("unhandledrejection", function(e) {
  console.error("Simulation Promise Rejection:", e.reason);
  const errDiv = document.createElement("div");
  errDiv.style.cssText = "position:absolute;inset:0;padding:20px;color:#ef4444;background:rgba(15,23,42,0.96);font-family:monospace;font-size:13px;z-index:9999;overflow:auto;";
  const msg = e.reason ? (e.reason.stack || e.reason.message || String(e.reason)) : "Unhandled Promise Rejection";
  const title = document.createElement("h4");
  title.textContent = "Simulation Promise Rejection";
  const detail = document.createElement("pre");
  detail.style.cssText = "white-space:pre-wrap;margin:0;";
  detail.textContent = String(msg);
  errDiv.replaceChildren(title, detail);
  document.body.appendChild(errDiv);
});

window.addEventListener("message", function(e) {
  if (e.source !== window.parent || !e.data) return;
  if (e.data.type === "bk:theme-sync") {
    __bkRedrawPausedFrame();
  } else if (e.data.type === "bk:steps-set-step") {
    if (typeof window.__stopLoop === "function") {
      window.__stopLoop();
    } else {
      window.__loop = false;
    }
    window.__currentStepIndex = e.data.stepIndex ?? 0;
    window.__currentStepData = e.data.step || null;
    const stepProps = e.data.props || e.data.step?.initialProps || {};
    window.__simProps = { ...(e.data.replaceProps ? {} : window.__simProps), ...stepProps, step: window.__currentStepIndex };
    window.dispatchEvent(new CustomEvent("bk:props", { detail: window.__simProps }));
    window.__bkStepCallbacks.forEach(function(fn) {
      try { fn(window.__currentStepIndex, window.__currentStepData, window.__simProps); } catch(err) { console.error(err); }
    });
    __bkRedrawFrame();
  } else if (e.data.type === "bk:steps-reset-step") {
    if (typeof window.__stopLoop === "function") {
      window.__stopLoop();
    } else {
      window.__loop = false;
    }
    if (e.data.props) {
      window.__simProps = { ...(e.data.replaceProps ? {} : window.__simProps), ...e.data.props, step: window.__currentStepIndex };
      window.dispatchEvent(new CustomEvent("bk:props", { detail: window.__simProps }));
    }
    window.__bkResetCallbacks.forEach(function(fn) {
      try { fn(window.__currentStepIndex, window.__currentStepData); } catch(err) { console.error(err); }
    });
    __bkRedrawFrame();
  } else if (e.data.type === "bk:set-props") {
    window.__simProps = { ...window.__simProps, ...e.data.props };
    window.dispatchEvent(new CustomEvent("bk:props", { detail: window.__simProps }));
    if (window.__loop && typeof window.__startLoop === "function") {
      window.__startLoop();
    } else {
      __bkRedrawFrame();
    }
  } else if (e.data.type === "bk:action") {
    window.dispatchEvent(new CustomEvent("bk:action", { detail: { action: e.data.action } }));
    __bkRedrawPausedFrame();
  } else if (e.data.type === "bk:sim-play-state") {
    if (e.data.playing) {
      if (typeof window.__startLoop === "function") window.__startLoop();
      else window.__loop = true;
    } else {
      if (typeof window.__stopLoop === "function") window.__stopLoop();
      else window.__loop = false;
    }
  } else if (e.data.type === "bk:play") {
    if (typeof window.__startLoop === "function") window.__startLoop();
    else window.__loop = true;
  } else if (e.data.type === "bk:pause") {
    if (typeof window.__stopLoop === "function") window.__stopLoop();
    else window.__loop = false;
  }
});

if (window.parent && window.parent !== window) {
  window.parent.postMessage({ type: "bk:request-theme" }, "*");
  window.parent.postMessage({ type: "bk:steps-ready" }, "*");
  window.addEventListener("pointerdown", function() {
    window.parent.postMessage({ type: "bk:steps-user-interacted" }, "*");
  }, { passive: true });

}

${canvasFramingRuntime(450)}
${canvasPlaybackRuntime}
window.bkOnStep = function(callback) {
  window.__bkStepCallbacks.push(callback);
  if (window.__currentStepData !== null) {
    try { callback(window.__currentStepIndex, window.__currentStepData, window.__simProps); } catch(err) { console.error(err); }
  }
};

window.bkOnReset = function(callback) {
  window.__bkResetCallbacks.push(callback);
};

window.bkSetup = function(requestedW, requestedH, loopFnOrOpts, maybeLoopFn) {
  window.bkSetupCalled = true;
  const canvas = document.getElementById("c");
  if (!canvas) return;
  const ctx = canvas.getContext("2d");

  const setup = window.bkResolveSetup(requestedW, requestedH, loopFnOrOpts, maybeLoopFn);
  requestedW = setup.width;
  requestedH = setup.height;
  const loopFn = setup.draw;
  const options = setup.options;
  if (typeof loopFn !== "function") return;

  const fitCanvas = () => window.bkFitCanvas(canvas, requestedW, requestedH, options);

  function renderFrame() {
    if (__bkCanDrawCanvas()) __bkDrawCanvasFrame(ctx, fitCanvas(), loopFn);
  }

  fitCanvas();
  __bkInstallCanvasPlayback(renderFrame, fitCanvas, true);

  window.addEventListener("resize", function() {
    fitCanvas();
    __bkRedrawPausedFrame(renderFrame);
  });
  window.addEventListener("bk:theme-changed", () => __bkRedrawPausedFrame(renderFrame));
};

window.bkCompleteStep = function(stepIndexOrMsg, feedbackMsg) {
  let stepIdx = window.__currentStepIndex || 0;
  let msg = "";
  let voice = undefined;
  if (typeof stepIndexOrMsg === "object" && stepIndexOrMsg !== null) {
    stepIdx = stepIndexOrMsg.stepIndex !== undefined ? stepIndexOrMsg.stepIndex : (window.__currentStepIndex || 0);
    msg = stepIndexOrMsg.feedback || stepIndexOrMsg.message || "";
    voice = stepIndexOrMsg.voice;
  } else if (typeof stepIndexOrMsg === "number") {
    stepIdx = stepIndexOrMsg;
    msg = feedbackMsg || "";
  } else if (typeof stepIndexOrMsg === "string") {
    msg = stepIndexOrMsg;
    if (typeof feedbackMsg === "string") voice = feedbackMsg;
  }
  if (window.parent && window.parent !== window) {
    window.parent.postMessage({
      type: "bk:steps-complete",
      stepIndex: stepIdx,
      feedback: msg,
      voice: voice
    }, "*");
  }
};
`)}
</script>
<script src="data:text/javascript;charset=utf-8;base64,${simJsBase64}"></script>
</body></html>`;
	return escAttr(doc);
}
