import { bkRegisterWorldTransition } from "./registry.js";
import type { WorldTransition } from "./types.js";

const PIXEL_PALETTE = [
	"#070214",
	"#1a0833",
	"#2e0854",
	"#4c0587",
	"#6b21a8",
	"#9333ea",
	"#06b6d4",
	"#38bdf8",
	"#4ade80",
	"#ffffff",
];

export const pixelGatewayTransition: WorldTransition = {
	id: "pixel",

	initInline(portalData) {
		portalData.pixelStars = Array.from({ length: 36 }, () => ({
			nx: Math.random(),
			ny: Math.random() * 0.58,
			isCross: Math.random() < 0.25,
			blinkSpeed: 1 + Math.floor(Math.random() * 4),
			phase: Math.floor(Math.random() * 12),
		}));
		portalData.pixelMotes = Array.from({ length: 16 }, () => ({
			x: Math.random(),
			y: Math.random(),
			speedY: 0.04 + Math.random() * 0.05,
			swaySpeed: 1.5 + Math.random() * 2.0,
			swayAmp: 0.015 + Math.random() * 0.02,
			phase: Math.random() * Math.PI * 2,
			colorIdx: Math.floor(Math.random() * 3),
		}));
	},

	renderInline(portalData, time, dt) {
		const {
			ctx,
			width: w,
			height: h,
			chargeProgress,
			pixelStars,
			pixelCubes,
		} = portalData;
		if (!ctx || w === 0 || h === 0) return;

		const PX = 6;
		const cols = Math.ceil(w / PX);
		const rows = Math.ceil(h / PX);
		const midC = Math.floor(cols / 2);
		const midR = Math.floor(rows / 2);

		ctx.fillStyle = PIXEL_PALETTE[0];
		ctx.fillRect(0, 0, w, h);

		if (pixelStars) {
			const tick = Math.floor(time * 0.005);
			for (const star of pixelStars) {
				if ((tick + star.phase) % (star.blinkSpeed * 2) >= star.blinkSpeed)
					continue;
				const sx = ((star.gx ?? Math.floor(star.nx * cols)) % cols) * PX;
				const sy = ((star.gy ?? Math.floor(star.ny * rows)) % rows) * PX;
				ctx.fillStyle = PIXEL_PALETTE[7];
				ctx.fillRect(sx, sy, PX, PX);
				if (star.isCross) {
					ctx.fillStyle = PIXEL_PALETTE[6];
					ctx.fillRect(sx - PX, sy, PX, PX);
					ctx.fillRect(sx + PX, sy, PX, PX);
					ctx.fillRect(sx, sy - PX, PX, PX);
					ctx.fillRect(sx, sy + PX, PX, PX);
				}
			}
		}

		const speedMult = 1 + chargeProgress * 3.5;
		const cycleOffset = Math.floor(time * 0.008 * speedMult);
		const maxDist = Math.floor(Math.min(cols, rows) * 0.42);

		for (let r = 0; r < rows; r++) {
			for (let c = 0; c < cols; c++) {
				const dist = Math.floor(
					Math.hypot(c - midC, Math.floor((r - midR) * 1.5)),
				);
				if (dist > maxDist) continue;
				if (dist < 4) {
					ctx.fillStyle = "#000000";
					ctx.fillRect(c * PX, r * PX, PX, PX);
					continue;
				}
				const band = (dist + cycleOffset) % 6;
				let color =
					band === 0
						? PIXEL_PALETTE[9]
						: band === 1
							? PIXEL_PALETTE[7]
							: band === 2
								? PIXEL_PALETTE[5]
								: band === 3
									? PIXEL_PALETTE[3]
									: band === 4
										? PIXEL_PALETTE[2]
										: PIXEL_PALETTE[1];
				if ((c + r) % 2 === 0 && band > 1) color = PIXEL_PALETTE[band];
				ctx.fillStyle = color;
				ctx.fillRect(c * PX, r * PX, PX, PX);
			}
		}

		if (pixelCubes) {
			for (const cube of pixelCubes) {
				cube.angle += cube.speed * dt * speedMult;
				const curDist = cube.dist * (1 - chargeProgress * 0.3);
				const px = (midC + Math.floor(Math.cos(cube.angle) * curDist)) * PX;
				const py =
					(midR + Math.floor(Math.sin(cube.angle) * curDist * 0.55)) * PX;
				const sz = cube.size * PX;
				ctx.fillStyle = PIXEL_PALETTE[8];
				ctx.fillRect(px, py - PX, sz, PX);
				ctx.fillStyle = PIXEL_PALETTE[6];
				ctx.fillRect(px, py, sz, sz);
				ctx.fillStyle = PIXEL_PALETTE[2];
				ctx.fillRect(px + sz - PX, py, PX, sz);
			}
		}

		ctx.fillStyle = `rgba(180, 220, 255, ${(0.08 + 0.05 * Math.sin(time * 0.003)).toFixed(2)})`;
		for (let i = 0; i < cols; i += 2) {
			const ry1 = ((i * 2 + Math.floor(time * 0.015)) % (rows * 2)) * PX * 0.5;
			if (ry1 < h) ctx.fillRect(i * PX, ry1, PX * 2, PX);
		}
	},

	traverse({ slot, flightCanvas, startRect, onComplete }) {
		const screenW = window.innerWidth;
		const TOPBAR_H = 48;
		const screenH = window.innerHeight - TOPBAR_H;

		slot.style.position = "fixed";
		slot.style.left = "0px";
		slot.style.top = `${TOPBAR_H}px`;
		slot.style.width = "100vw";
		slot.style.height = `${screenH}px`;
		slot.style.zIndex = "100000";
		slot.style.pointerEvents = "none";
		slot.style.opacity = "0";

		const dpr = Math.min(window.devicePixelRatio || 1, 2);
		flightCanvas.style.top = `${TOPBAR_H}px`;
		flightCanvas.style.height = `${screenH}px`;
		flightCanvas.width = screenW * dpr;
		flightCanvas.height = screenH * dpr;
		const fCtx = flightCanvas.getContext("2d");
		if (!fCtx) {
			slot.style.opacity = "1";
			onComplete();
			return;
		}
		fCtx.setTransform(dpr, 0, 0, dpr, 0, 0);

		const accentHex =
			getComputedStyle(document.documentElement)
				.getPropertyValue("--accent")
				.trim() || "#10b981";
		const COLS = Math.ceil(screenW / 40);
		const ROWS = Math.ceil(screenH / 40);
		const originCol = Math.floor((startRect.left + startRect.width / 2) / 40);
		const originRow = Math.floor(
			(startRect.top - TOPBAR_H + startRect.height / 2) / 40,
		);
		const grid: Array<{ x: number; y: number; delay: number }> = [];
		for (let r = 0; r < ROWS; r++) {
			for (let c = 0; c < COLS; c++) {
				const dist = Math.hypot(c - originCol, r - originRow);
				grid.push({
					x: c * 40,
					y: r * 40,
					delay: dist * 24 + Math.random() * 60,
				});
			}
		}

		const DURATION = 460;
		const startTime = performance.now();
		const step = (now: number) => {
			if (slot.closest(".bk-world--exiting") || !slot.isConnected) {
				fCtx.clearRect(0, 0, screenW, screenH);
				return;
			}
			const elapsed = now - startTime;
			const p = Math.min(1.0, elapsed / DURATION);
			fCtx.clearRect(0, 0, screenW, screenH);
			for (const block of grid) {
				if (elapsed <= block.delay) continue;
				const bP = Math.min(1.0, (elapsed - block.delay) / 110);
				const bSize = 38 * bP;
				fCtx.fillStyle = bP < 0.65 ? accentHex : "#050811";
				fCtx.fillRect(
					block.x + (40 - bSize) / 2,
					block.y + (40 - bSize) / 2,
					bSize,
					bSize,
				);
				if (bP < 0.9) {
					fCtx.strokeStyle = accentHex;
					fCtx.lineWidth = 1;
					fCtx.strokeRect(
						block.x + (40 - bSize) / 2,
						block.y + (40 - bSize) / 2,
						bSize,
						bSize,
					);
				}
			}
			if (p > 0.6) slot.style.opacity = String((p - 0.6) / 0.4);
			if (p < 1.0) requestAnimationFrame(step);
			else {
				slot.style.opacity = "1";
				fCtx.clearRect(0, 0, screenW, screenH);
				onComplete();
			}
		};
		requestAnimationFrame(step);
	},

	exit({ slot, flightCanvas, onComplete }) {
		const screenW = window.innerWidth;
		const TOPBAR_H = 48;
		const screenH = window.innerHeight - TOPBAR_H;
		slot.style.pointerEvents = "none";
		const dpr = Math.min(window.devicePixelRatio || 1, 2);
		flightCanvas.style.top = `${TOPBAR_H}px`;
		flightCanvas.style.height = `${screenH}px`;
		flightCanvas.width = screenW * dpr;
		flightCanvas.height = screenH * dpr;
		const fCtx = flightCanvas.getContext("2d");
		if (!fCtx) {
			slot.style.opacity = "0";
			onComplete();
			return;
		}
		fCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
		const accentHex =
			getComputedStyle(document.documentElement)
				.getPropertyValue("--accent")
				.trim() || "#10b981";
		const DURATION = 320;
		const startTime = performance.now();
		const step = (now: number) => {
			if (!slot.isConnected) {
				fCtx.clearRect(0, 0, screenW, screenH);
				return;
			}
			const p = Math.min(1.0, (now - startTime) / DURATION);
			slot.style.opacity = String(1.0 - p);
			fCtx.clearRect(0, 0, screenW, screenH);
			for (let i = 0; i < 80; i++) {
				const vx = (Math.sin(i * 123 + p * 5) * 0.5 + 0.5) * screenW;
				const vy = (Math.cos(i * 321 + p * 5) * 0.5 + 0.5) * screenH;
				const size = (6 + (i % 8)) * (1 - p);
				fCtx.fillStyle = accentHex;
				fCtx.fillRect(vx, vy, size, size);
			}
			if (p < 1.0) requestAnimationFrame(step);
			else {
				fCtx.clearRect(0, 0, screenW, screenH);
				onComplete();
			}
		};
		requestAnimationFrame(step);
	},
};

bkRegisterWorldTransition("pixel", pixelGatewayTransition);
