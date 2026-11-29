import { defineSimulation } from "../../simulation.js";

// Keep the injected global identical to the package's optional authoring import.
export const simulationAuthoringRuntime = `window.defineSimulation = ${defineSimulation.toString()};`;

export const workspaceKeyboardBridge = `
window.addEventListener("keydown", function(event) {
  if (event.defaultPrevented || event.isComposing || event.altKey || event.ctrlKey || event.metaKey) return;
  const target = event.target;
  const editable = target && target.closest && target.closest('input, select, textarea, [contenteditable]:not([contenteditable="false"]), [role="textbox"], [role="slider"], [role="combobox"]');
  if (event.key === "Escape") {
    event.preventDefault();
    window.parent.postMessage({ type: "bk:workspace-close" }, "*");
  } else if (!editable && ([" ", "Space", "Spacebar", "r", "R"].includes(event.key) || (typeof window.__currentStepIndex === "number" && ["ArrowLeft", "ArrowRight"].includes(event.key)))) {
    event.preventDefault();
    event.stopImmediatePropagation();
    if (!event.repeat) window.parent.postMessage({ type: "bk:workspace-keydown", key: event.key }, "*");
  } else if (event.key === "Tab") {
    const focusable = Array.from(document.querySelectorAll('a[href], button, input, select, textarea, [tabindex]')).filter(function(el) {
      return !el.disabled && el.tabIndex >= 0 && el.getClientRects().length > 0 && !el.closest('[hidden], [inert]');
    });
    const current = document.activeElement;
    if (!focusable.length || (event.shiftKey ? current === focusable[0] : current === focusable[focusable.length - 1]) || !focusable.includes(current)) {
      event.preventDefault();
      window.parent.postMessage({ type: "bk:workspace-focus", direction: event.shiftKey ? "backward" : "forward" }, "*");
    }
  }
}, true);
`;

export const frameRedrawRuntime = `
function __bkRedrawFrame() {
  if (typeof window.__renderFrame === "function") window.__renderFrame();
}

function __bkRedrawPausedFrame(draw = __bkRedrawFrame) {
  if (!window.__loop && !window.__bkRestoring) draw();
}

let pausedInteractionFrame = null;
function redrawPausedInteraction() {
  if (window.__loop || pausedInteractionFrame !== null) return;
  pausedInteractionFrame = requestAnimationFrame(function() {
    pausedInteractionFrame = null;
    __bkRedrawPausedFrame();
  });
}
for (const type of ["pointerdown", "pointermove", "pointerup", "pointercancel", "keydown", "keyup"]) {
  window.addEventListener(type, redrawPausedInteraction, { capture: true, passive: true });
}
`;

export const canvasPlaybackRuntime = `
function __bkCanDrawCanvas() {
  return window.innerWidth >= 32 && window.innerHeight >= 32;
}

function __bkInstallCanvasPlayback(draw, fitCanvas, startImmediately) {
  let frameId = null;
  let drawing = false;

  function scheduleFrame() {
    if (frameId !== null) return;
    frameId = requestAnimationFrame(function() {
      frameId = null;
      drawAndSchedule();
    });
  }

  function drawAndSchedule() {
    drawing = true;
    try {
      draw();
    } finally {
      drawing = false;
    }
    if (window.__loop) scheduleFrame();
  }

  window.__renderFrame = draw;
  function start() {
    window.__loop = true;
    if (frameId !== null || drawing) return;
    if (startImmediately) drawAndSchedule();
    else scheduleFrame();
  }
  window.__startLoop = start;
  window.__stopLoop = function() {
    window.__loop = false;
    if (frameId !== null) cancelAnimationFrame(frameId);
    frameId = null;
  };

  function initDraw() {
    if (!__bkCanDrawCanvas()) {
      requestAnimationFrame(initDraw);
      return;
    }
    fitCanvas();
    if (frameId === null) drawAndSchedule();
  }
  initDraw();

  return {
    start,
    redrawWhenIdle() {
      if (frameId === null) __bkRedrawPausedFrame(draw);
    }
  };
}

function __bkDrawCanvasFrame(ctx, fit, draw) {
  ctx.save();
  ctx.scale(fit.scale, fit.scale);
  if (fit.framing === "contain") {
    draw(ctx, fit.width, fit.height);
  } else {
    ctx.fillStyle = window.bkColor("bg");
    ctx.fillRect(0, 0, fit.windowWidth, fit.windowHeight);

    ctx.save();
    ctx.translate(fit.offsetX, fit.offsetY);
    ctx.scale(fit.fitScale, fit.fitScale);
    draw(ctx, fit.width, fit.height, {
      width: fit.width,
      height: fit.height,
      scale: fit.fitScale,
      offsetX: fit.offsetX,
      offsetY: fit.offsetY,
      viewportWidth: fit.viewportWidth,
      viewportHeight: fit.viewportHeight,
      originX: fit.originX,
      originY: fit.originY,
      windowWidth: fit.windowWidth,
      windowHeight: fit.windowHeight,
      framing: fit.framing
    });
    ctx.restore();
  }
  ctx.restore();
}
`;
