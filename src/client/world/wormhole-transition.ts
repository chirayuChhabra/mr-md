import { bkRegisterWorldTransition, parseRgb } from "./registry.js";
import type { WorldFigureElement, WorldTransition } from "./types.js";

export function updateGravitationalObjectWarp(
	figure: WorldFigureElement | null,
	progress: number,
	time: number,
): void {
	if (!figure) return;
	const p = Math.max(0, Math.min(1.0, progress));

	const prev1 = figure.previousElementSibling as WorldFigureElement | null;
	const prev2 = (prev1?.previousElementSibling ??
		null) as WorldFigureElement | null;
	const next1 = figure.nextElementSibling as WorldFigureElement | null;
	const next2 = (next1?.nextElementSibling ??
		null) as WorldFigureElement | null;

	const siblings = [
		{ el: prev1, dir: 1, weight: 1.0 },
		{ el: prev2, dir: 1, weight: 0.45 },
		{ el: next1, dir: -1, weight: 1.0 },
		{ el: next2, dir: -1, weight: 0.45 },
	];

	const hum = p > 0.05 ? Math.sin(time * 0.038) * (p * 1.8) : 0;

	for (const { el, dir, weight } of siblings) {
		if (!el || el.classList.contains("bk-world-fullscreen")) continue;

		if (p <= 0.005) {
			if (el.__isGravityWarped) {
				el.style.transform = "";
				el.style.filter = "";
				el.style.transition =
					"transform 0.35s cubic-bezier(0.16, 1, 0.3, 1), filter 0.35s ease";
				el.__isGravityWarped = false;
				setTimeout(() => {
					if (!el.__isGravityWarped) el.style.transition = "";
				}, 360);
			}
			continue;
		}

		el.__isGravityWarped = true;
		el.style.transition = "none";
		el.style.willChange = "transform, filter";

		const pullY = dir * p * 26 * weight;
		const scaleX = 1 - p * 0.048 * weight;
		const scaleY = 1 + p * 0.028 * weight;
		const skewX = dir * p * 1.8 * weight;
		const blur = (p * 0.5 * weight).toFixed(2);

		el.style.transformOrigin = dir > 0 ? "center bottom" : "center top";
		el.style.transform = `translate3d(${hum * weight}px, ${pullY.toFixed(2)}px, 0) scale(${scaleX.toFixed(4)}, ${scaleY.toFixed(4)}) skewX(${skewX.toFixed(2)}deg)`;
		el.style.filter = parseFloat(blur) > 0.1 ? `blur(${blur}px)` : "";
	}
}

export function clearGravitationalObjectWarp(
	figure: WorldFigureElement | null,
): void {
	if (!figure) return;
	const prev1 = figure.previousElementSibling as WorldFigureElement | null;
	const prev2 = (prev1?.previousElementSibling ??
		null) as WorldFigureElement | null;
	const next1 = figure.nextElementSibling as WorldFigureElement | null;
	const next2 = (next1?.nextElementSibling ??
		null) as WorldFigureElement | null;

	for (const el of [prev1, prev2, next1, next2]) {
		if (el?.__isGravityWarped) {
			el.style.transition =
				"transform 0.38s cubic-bezier(0.16, 1, 0.3, 1), filter 0.38s ease";
			el.style.transform = "";
			el.style.filter = "";
			el.__isGravityWarped = false;
			setTimeout(() => {
				if (!el.__isGravityWarped) el.style.transition = "";
			}, 400);
		}
	}
}

export const defaultWormholeTransition: WorldTransition = {
	id: "wormhole",

	initInline(portalData) {
		portalData.throatStars = [];
		const STAR_PALETTE = [
			"#ffffff",
			"#f0f9ff",
			"#e0f2fe",
			"#bae6fd",
			"#38bdf8",
			"#818cf8",
			"#c084fc",
			"#fde047",
		];
		for (let s = 0; s < 85; s++) {
			const r = Math.sqrt(Math.random()) * 0.94;
			const theta = Math.random() * Math.PI * 2;
			portalData.throatStars.push({
				nx: Math.cos(theta) * r,
				ny: Math.sin(theta) * r,
				depth: 0.15 + Math.random() * 0.85,
				size: 0.5 + Math.random() * 1.5,
				color: STAR_PALETTE[Math.floor(Math.random() * STAR_PALETTE.length)],
				alpha: 0.35 + Math.random() * 0.65,
				twinkleSpeed: 1.2 + Math.random() * 2.8,
				twinklePhase: Math.random() * Math.PI * 2,
				isCross: Math.random() < 0.18,
			});
		}

		portalData.exoticFilaments = [];
		for (let i = 0; i < 38; i++) {
			const u = Math.random();
			const rRatio = 1.02 + u ** 1.6 * 0.75;
			portalData.exoticFilaments.push({
				rRatio,
				angle: Math.random() * Math.PI * 2,
				arcLen: 0.3 + Math.random() * 0.85,
				baseSpeed: (1.8 + Math.random() * 0.8) / rRatio ** 1.4,
				width: 0.8 + Math.random() * 1.6,
				alpha: 0.25 + Math.random() * 0.55,
				isCyan: Math.random() < 0.65,
			});
		}

		portalData.quantumSparks = [];
		for (let d = 0; d < 24; d++) {
			portalData.quantumSparks.push({
				rRatio: 1.1 + Math.random() * 1.5,
				angle: Math.random() * Math.PI * 2,
				speed: 0.45 + Math.random() * 0.5,
				size: 0.7 + Math.random() * 1.2,
				alpha: 0.2 + Math.random() * 0.5,
			});
		}

		portalData.dischargeArcs = [];
		portalData.nextArcTime = 0;

		portalData.accretionBands = [];
		for (let i = 0; i < 32; i++) {
			const u = Math.random();
			const rRatio = 1.15 + u ** 1.5 * 1.05;
			portalData.accretionBands.push({
				rRatio,
				angle: Math.random() * Math.PI * 2,
				arcLen: 0.35 + Math.random() * 0.9,
				speed: (1.6 + Math.random() * 0.8) / rRatio ** 1.5,
				width: 1.0 + Math.random() * 2.2,
				alpha: 0.25 + Math.random() * 0.55,
				isHotCore: rRatio < 1.35,
			});
		}
	},

	renderInline(portalData, time, dt) {
		const {
			ctx,
			width: w,
			height: h,
			chargeProgress,
			mouse,
			throatStars,
			exoticFilaments,
			quantumSparks,
			accretionBands,
		} = portalData;
		if (!ctx || w === 0 || h === 0) return;

		ctx.clearRect(0, 0, w, h);

		if (
			!portalData.accentRgb ||
			(portalData.lastThemeCheck || 0) !== time >> 10
		) {
			portalData.lastThemeCheck = time >> 10;
			const computed = window.getComputedStyle(document.documentElement);
			const rawAccent =
				computed.getPropertyValue("--accent").trim() ||
				window
					.getComputedStyle(document.body)
					.getPropertyValue("--accent")
					.trim() ||
				"#38bdf8";
			portalData.accentRgb = parseRgb(rawAccent);
		}
		const [R, G, B] = portalData.accentRgb || [56, 189, 248];
		const R_hot = Math.min(255, Math.round(R * 0.45 + 255 * 0.55));
		const G_hot = Math.min(255, Math.round(G * 0.45 + 255 * 0.55));
		const B_hot = Math.min(255, Math.round(B * 0.45 + 255 * 0.55));
		const R_deep = Math.round(R * 0.65);
		const G_deep = Math.round(G * 0.65);
		const B_deep = Math.round(B * 0.65);

		const DISK_TILT = -0.22;
		const DISK_ASPECT = 0.36;
		const cx = w / 2;
		const cy = h / 2;
		const R0 = Math.min(w, h) * 0.29 * (1 + chargeProgress * 0.08);
		const mx = mouse?.x || 0;
		const my = mouse?.y || 0;
		const tx = cx + mx * 0.35;
		const ty = cy + my * 0.25;
		const vx = tx + mx * 0.85;
		const vy = ty + my * 0.65;
		const boost = 1 + chargeProgress * 3.8;

		if (accretionBands) {
			for (const b of accretionBands) {
				b.angle = (b.angle + b.speed * dt * boost) % (Math.PI * 2);
			}
		}

		ctx.save();
		for (let a = 0; a < 16; a++) {
			const baseAng = (a / 16) * Math.PI * 2;
			ctx.beginPath();
			for (let step = 0; step <= 16; step++) {
				const r = R0 * (1.05 + (step / 16) * 1.55);
				const twist = (1 / (r / R0) ** 1.6) * 0.42;
				const curAng = baseAng + twist;
				const gx = tx + Math.cos(curAng) * r;
				const gy = ty + Math.sin(curAng) * r * 0.94;
				if (step === 0) ctx.moveTo(gx, gy);
				else ctx.lineTo(gx, gy);
			}
			const rayAlpha =
				Math.max(0, 0.09 - a * 0.002) * (1 + chargeProgress * 0.8);
			ctx.strokeStyle = `rgba(${R}, ${G}, ${B}, ${rayAlpha.toFixed(3)})`;
			ctx.lineWidth = 1;
			ctx.stroke();
		}
		ctx.restore();

		for (let i = 0; i < 4; i++) {
			const rPhase =
				(time * 0.00045 * (1 + chargeProgress * 2.2) + i / 4) % 1.0;
			const rippleR = R0 * (1.06 + rPhase * 1.4);
			const rippleAlpha = (1 - rPhase) ** 2 * (0.16 + chargeProgress * 0.35);
			ctx.strokeStyle = `rgba(56, 189, 248, ${rippleAlpha.toFixed(3)})`;
			ctx.lineWidth = 1.2;
			ctx.beginPath();
			ctx.ellipse(tx, ty, rippleR, rippleR * 0.94, 0, 0, Math.PI * 2);
			ctx.stroke();
		}

		if (quantumSparks) {
			for (const q of quantumSparks) {
				q.rRatio -= q.speed * dt * 0.16 * boost;
				if (q.rRatio <= 1.01) {
					q.rRatio = 2.4 + Math.random() * 0.4;
					q.angle = Math.random() * Math.PI * 2;
				}
				q.angle += (1.4 / q.rRatio ** 1.5) * dt * boost;
				const qr = R0 * q.rRatio;
				const qx = tx + Math.cos(q.angle) * qr;
				const qy = ty + Math.sin(q.angle) * qr * 0.94;
				const qAlpha = (
					q.alpha * Math.min(1.0, (q.rRatio - 1.0) / 0.4)
				).toFixed(3);
				ctx.fillStyle = `rgba(224, 242, 254, ${qAlpha})`;
				ctx.beginPath();
				ctx.arc(qx, qy, q.size, 0, Math.PI * 2);
				ctx.fill();
			}
		}

		if (exoticFilaments) {
			for (const f of exoticFilaments) {
				f.angle += f.baseSpeed * dt * boost;
				const ang = ((f.angle % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
				const r = R0 * f.rRatio;
				const doppler = (Math.cos(ang + Math.PI * 0.65) + 1) / 2;
				ctx.strokeStyle =
					doppler > 0.45
						? `rgba(224, 242, 254, ${(f.alpha * (0.6 + chargeProgress * 0.4)).toFixed(3)})`
						: `rgba(168, 85, 247, ${(f.alpha * 0.35).toFixed(3)})`;
				ctx.lineWidth = f.width * (1 + chargeProgress * 0.5);
				ctx.beginPath();
				ctx.ellipse(tx, ty, r, r * 0.94, 0, ang, ang + f.arcLen);
				ctx.stroke();
			}
		}

		ctx.save();
		ctx.beginPath();
		ctx.rect(0, 0, w, h);
		ctx.ellipse(tx, ty, R0 * 1.01, R0 * 0.94 * 1.01, 0, 0, Math.PI * 2, true);
		ctx.clip();

		ctx.save();
		ctx.translate(tx, ty);
		ctx.rotate(DISK_TILT);
		if (accretionBands) {
			for (const b of accretionBands) {
				const r = R0 * b.rRatio;
				const midA =
					(((b.angle + b.arcLen * 0.5) % (Math.PI * 2)) + Math.PI * 2) %
					(Math.PI * 2);
				const doppler = (Math.sin(midA) * 0.25 - Math.cos(midA) * 0.75 + 1) / 2;
				const alpha = Math.min(
					0.85,
					b.alpha * (0.42 + chargeProgress * 0.4) * (0.5 + doppler * 0.9),
				);
				if (doppler > 0.55) {
					ctx.strokeStyle = `rgba(${R_hot}, ${G_hot}, ${B_hot}, ${alpha.toFixed(3)})`;
					ctx.lineWidth = b.width * (1.1 + chargeProgress * 0.5);
					ctx.shadowColor = `rgba(${R}, ${G}, ${B}, 0.7)`;
					ctx.shadowBlur = 6 + chargeProgress * 8;
				} else {
					ctx.strokeStyle = `rgba(${R_deep}, ${G_deep}, ${B_deep}, ${alpha.toFixed(3)})`;
					ctx.lineWidth = b.width;
					ctx.shadowBlur = 0;
				}
				ctx.beginPath();
				ctx.ellipse(0, 0, r, r * DISK_ASPECT, 0, b.angle, b.angle + b.arcLen);
				ctx.stroke();
				ctx.shadowBlur = 0;
			}
		}
		ctx.restore();

		ctx.save();
		ctx.strokeStyle = `rgba(${R_hot}, ${G_hot}, ${B_hot}, ${(0.45 + chargeProgress * 0.4).toFixed(2)})`;
		ctx.lineWidth = 2.2 + chargeProgress * 1.4;
		ctx.shadowColor = `rgba(${R}, ${G}, ${B}, 0.85)`;
		ctx.shadowBlur = 10 + chargeProgress * 12;
		ctx.beginPath();
		ctx.ellipse(
			tx,
			ty - R0 * 0.05,
			R0 * 1.15,
			R0 * 0.94 * 0.65,
			DISK_TILT * 0.35,
			Math.PI * 0.94,
			Math.PI * 2.06,
		);
		ctx.stroke();

		ctx.strokeStyle = `rgba(255, 255, 255, ${(0.8 + chargeProgress * 0.2).toFixed(2)})`;
		ctx.lineWidth = 1.2 + chargeProgress * 0.6;
		ctx.beginPath();
		ctx.ellipse(
			tx,
			ty - R0 * 0.05,
			R0 * 1.11,
			R0 * 0.94 * 0.61,
			DISK_TILT * 0.35,
			Math.PI * 1.02,
			Math.PI * 1.98,
		);
		ctx.stroke();
		ctx.shadowBlur = 0;
		ctx.restore();

		ctx.save();
		ctx.strokeStyle = `rgba(${R_hot}, ${G_hot}, ${B_hot}, ${(0.38 + chargeProgress * 0.35).toFixed(2)})`;
		ctx.lineWidth = 2.0 + chargeProgress * 1.2;
		ctx.shadowColor = `rgba(${R}, ${G}, ${B}, 0.8)`;
		ctx.shadowBlur = 8 + chargeProgress * 10;
		ctx.beginPath();
		ctx.ellipse(
			tx,
			ty + R0 * 0.05,
			R0 * 1.14,
			R0 * 0.94 * 0.62,
			DISK_TILT * 0.35,
			0.06,
			Math.PI - 0.06,
		);
		ctx.stroke();

		ctx.strokeStyle = `rgba(255, 255, 255, ${(0.75 + chargeProgress * 0.25).toFixed(2)})`;
		ctx.lineWidth = 1.1 + chargeProgress * 0.5;
		ctx.beginPath();
		ctx.ellipse(
			tx,
			ty + R0 * 0.05,
			R0 * 1.1,
			R0 * 0.94 * 0.58,
			DISK_TILT * 0.35,
			0.12,
			Math.PI - 0.12,
		);
		ctx.stroke();
		ctx.shadowBlur = 0;
		ctx.restore();
		ctx.restore();

		ctx.save();
		ctx.beginPath();
		ctx.ellipse(tx, ty, R0, R0 * 0.94, 0, 0, Math.PI * 2);
		ctx.clip();

		const skyGrad = ctx.createRadialGradient(vx, vy, 0, tx, ty, R0);
		skyGrad.addColorStop(0, "rgba(8, 14, 38, 1)");
		skyGrad.addColorStop(0.3, "rgba(5, 8, 24, 1)");
		skyGrad.addColorStop(0.7, "rgba(3, 4, 14, 1)");
		skyGrad.addColorStop(1, "#020308");
		ctx.fillStyle = skyGrad;
		ctx.fillRect(tx - R0 * 1.5, ty - R0 * 1.5, R0 * 3, R0 * 3);

		const nebGrad = ctx.createRadialGradient(vx, vy, 0, vx, vy, R0 * 0.75);
		nebGrad.addColorStop(
			0,
			`rgba(56, 189, 248, ${(0.32 + chargeProgress * 0.25).toFixed(2)})`,
		);
		nebGrad.addColorStop(
			0.35,
			`rgba(168, 85, 247, ${(0.22 + chargeProgress * 0.15).toFixed(2)})`,
		);
		nebGrad.addColorStop(0.7, "rgba(30, 27, 75, 0.15)");
		nebGrad.addColorStop(1, "rgba(0, 0, 0, 0)");
		ctx.fillStyle = nebGrad;
		ctx.beginPath();
		ctx.arc(vx, vy, R0 * 0.8, 0, Math.PI * 2);
		ctx.fill();

		for (const z of [0.18, 0.38, 0.6, 0.8, 0.94]) {
			const rz = R0 * (1 - z * 0.88);
			const zx = tx + (vx - tx) * z;
			const zy = ty + (vy - ty) * z;
			ctx.strokeStyle = `rgba(56, 189, 248, ${((1 - z) * (0.18 + chargeProgress * 0.4)).toFixed(3)})`;
			ctx.lineWidth = 1;
			ctx.beginPath();
			ctx.ellipse(zx, zy, rz, rz * 0.94, 0, 0, Math.PI * 2);
			ctx.stroke();
		}

		if (throatStars) {
			for (const star of throatStars) {
				const z = star.depth;
				const zScale = 1 - z * 0.75;
				const sx = tx + (vx - tx) * z + star.nx * R0 * zScale;
				const sy = ty + (vy - ty) * z + star.ny * R0 * 0.94 * zScale;
				const tw =
					0.5 +
					0.5 * Math.sin(time * 0.003 * star.twinkleSpeed + star.twinklePhase);

				if (chargeProgress > 0.05) {
					const streakLen = chargeProgress * 12 * (1 - z);
					const dist = Math.hypot(sx - vx, sy - vy || 1);
					ctx.strokeStyle = star.color;
					ctx.lineWidth = star.size * 0.8;
					ctx.beginPath();
					ctx.moveTo(sx, sy);
					ctx.lineTo(
						sx + ((sx - vx) / dist) * streakLen,
						sy + ((sy - vy) / dist) * streakLen,
					);
					ctx.stroke();
				} else {
					ctx.fillStyle = star.color;
					ctx.beginPath();
					ctx.arc(sx, sy, star.size, 0, Math.PI * 2);
					ctx.fill();
					if (star.isCross && star.size > 1.2) {
						ctx.strokeStyle = `rgba(255, 255, 255, ${(star.alpha * tw * 0.7).toFixed(2)})`;
						ctx.lineWidth = 0.8;
						ctx.beginPath();
						ctx.moveTo(sx - 3.5, sy);
						ctx.lineTo(sx + 3.5, sy);
						ctx.moveTo(sx, sy - 3.5);
						ctx.lineTo(sx, sy + 3.5);
						ctx.stroke();
					}
				}
			}
		}

		const beaconR = 3.2 + Math.sin(time * 0.006) * 1.2 + chargeProgress * 5.0;
		ctx.fillStyle = "#ffffff";
		ctx.shadowColor = "#38bdf8";
		ctx.shadowBlur = 14 + chargeProgress * 18;
		ctx.beginPath();
		ctx.arc(vx, vy, beaconR, 0, Math.PI * 2);
		ctx.fill();
		ctx.shadowBlur = 0;
		ctx.restore();

		ctx.save();
		ctx.strokeStyle = `rgba(34, 211, 238, ${(0.45 + chargeProgress * 0.45).toFixed(2)})`;
		ctx.lineWidth = 2.4 + chargeProgress * 1.2;
		ctx.beginPath();
		ctx.ellipse(tx, ty, R0 * 1.015, R0 * 0.94 * 1.015, 0, 0, Math.PI * 2);
		ctx.stroke();

		ctx.strokeStyle = `rgba(168, 85, 247, ${(0.4 + chargeProgress * 0.35).toFixed(2)})`;
		ctx.lineWidth = 1.8;
		ctx.beginPath();
		ctx.ellipse(tx, ty, R0 * 0.985, R0 * 0.94 * 0.985, 0, 0, Math.PI * 2);
		ctx.stroke();

		ctx.strokeStyle = "rgba(255, 255, 255, 0.98)";
		ctx.lineWidth = 1.8 + chargeProgress * 1.8;
		ctx.shadowColor = `rgba(${R}, ${G}, ${B}, ${(0.85 + chargeProgress * 0.15).toFixed(2)})`;
		ctx.shadowBlur = 12 + chargeProgress * 16;
		ctx.beginPath();
		ctx.ellipse(tx, ty, R0, R0 * 0.94, 0, 0, Math.PI * 2);
		ctx.stroke();
		ctx.shadowBlur = 0;
		ctx.restore();

		if (chargeProgress > 0.08) {
			if (time > (portalData.nextArcTime || 0)) {
				portalData.nextArcTime = time + 60 + Math.random() * 90;
				const startAng = Math.random() * Math.PI * 2;
				const span = 0.2 + Math.random() * 0.5;
				const arcPts: Array<{ x: number; y: number }> = [];
				for (let s = 0; s <= 6; s++) {
					const a = startAng + (s / 6) * span;
					const ar = R0 + (Math.random() - 0.5) * R0 * 0.08;
					arcPts.push({
						x: tx + Math.cos(a) * ar,
						y: ty + Math.sin(a) * ar * 0.94,
					});
				}
				portalData.activeArc = { pts: arcPts, alpha: 0.9 };
			}

			if (portalData.activeArc) {
				const arc = portalData.activeArc;
				arc.alpha -= dt * 4.5;
				if (arc.alpha > 0 && arc.pts.length > 1) {
					ctx.strokeStyle = `rgba(224, 242, 254, ${arc.alpha.toFixed(2)})`;
					ctx.lineWidth = 1.4;
					ctx.beginPath();
					ctx.moveTo(arc.pts[0].x, arc.pts[0].y);
					for (let p = 1; p < arc.pts.length; p++) {
						ctx.lineTo(arc.pts[p].x, arc.pts[p].y);
					}
					ctx.stroke();
				}
			}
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
		slot.style.transform = "scale(0.88)";
		slot.style.transformOrigin = "center center";

		const dpr = Math.min(window.devicePixelRatio || 1, 2);
		flightCanvas.style.top = `${TOPBAR_H}px`;
		flightCanvas.style.height = `${screenH}px`;
		flightCanvas.width = screenW * dpr;
		flightCanvas.height = screenH * dpr;
		const fCtx = flightCanvas.getContext("2d");
		if (!fCtx) {
			slot.style.opacity = "1";
			slot.style.transform = "none";
			onComplete();
			return;
		}
		fCtx.setTransform(dpr, 0, 0, dpr, 0, 0);

		const originX = startRect.left + startRect.width / 2;
		const originY = startRect.top - TOPBAR_H + startRect.height / 2;
		const startRadius = Math.min(startRect.width, startRect.height) * 0.29;
		const targetX = screenW / 2;
		const targetY = screenH / 2;

		const warpPool = Array.from({ length: 160 }, () => ({
			theta: Math.random() * Math.PI * 2,
			radius:
				Math.min(screenW, screenH) * 0.35 +
				Math.random() * (Math.max(screenW, screenH) * 0.65),
			z: 0.1 + Math.random() * 6.5,
			size: 1.0 + Math.random() * 2.2,
			color:
				Math.random() < 0.6
					? "#38bdf8"
					: Math.random() < 0.85
						? "#818cf8"
						: "#ffffff",
		}));
		const conduitRings = Array.from({ length: 16 }, (_, r) => ({
			z: (r / 16) * 6.0,
		}));

		const DURATION = 720;
		const startTime = performance.now();

		const step = (now: number) => {
			if (slot.closest(".bk-world--exiting") || !slot.isConnected) {
				fCtx.clearRect(0, 0, screenW, screenH);
				return;
			}
			const p = Math.min(1.0, (now - startTime) / DURATION);
			const easeP = p < 0.5 ? 2 * p * p : 1 - (-2 * p + 2) ** 2 / 2;
			fCtx.clearRect(0, 0, screenW, screenH);
			const curX = originX + (targetX - originX) * easeP;
			const curY = originY + (targetY - originY) * easeP;

			if (p < 0.38) {
				const p1 = p / 0.38;
				const throatR =
					startRadius +
					(Math.max(screenW, screenH) * 0.95 - startRadius) * p1 ** 2.2;
				fCtx.fillStyle = `rgba(2, 4, 12, ${(0.96 * p1).toFixed(3)})`;
				fCtx.fillRect(0, 0, screenW, screenH);
				fCtx.strokeStyle = "rgba(255, 255, 255, 0.95)";
				fCtx.lineWidth = 3 * (1 + p1 * 2);
				fCtx.shadowColor = "#38bdf8";
				fCtx.shadowBlur = 18;
				fCtx.beginPath();
				fCtx.arc(curX, curY, throatR, 0, Math.PI * 2);
				fCtx.stroke();
				fCtx.shadowBlur = 0;
			}

			if (p >= 0.22) {
				const p2 = (p - 0.22) / 0.78;
				const tunnelAlpha = p < 0.82 ? 1.0 : 1.0 - (p - 0.82) / 0.18;

				fCtx.save();
				fCtx.fillStyle = `rgba(2, 3, 10, ${(0.95 * tunnelAlpha).toFixed(3)})`;
				fCtx.fillRect(0, 0, screenW, screenH);
				fCtx.globalCompositeOperation = "lighter";

				for (const cr of conduitRings) {
					cr.z -= 0.08 * (1 + p2 * 6.5);
					if (cr.z <= 0.05) cr.z += 6.0;
					const ringRad = (Math.min(screenW, screenH) * 0.65) / (cr.z + 0.15);
					const ringAlpha =
						Math.sin((cr.z / 6.0) * Math.PI) * 0.45 * tunnelAlpha;
					fCtx.strokeStyle = `rgba(56, 189, 248, ${ringAlpha.toFixed(3)})`;
					fCtx.lineWidth = Math.min(6, 1.2 + (1 / cr.z) * 1.5);
					fCtx.beginPath();
					fCtx.arc(curX, curY, ringRad, 0, Math.PI * 2);
					fCtx.stroke();
				}

				for (const wp of warpPool) {
					wp.z -= 0.12 * (1 + p2 * 8.0);
					if (wp.z <= 0.04) {
						wp.z += 6.5;
						wp.theta = Math.random() * Math.PI * 2;
					}
					const trailZ = wp.z + 0.28 * (1 + p2 * 2.2);
					const headRad = wp.radius / (wp.z + 0.12);
					const tailRad = wp.radius / (trailZ + 0.12);
					const hx = curX + Math.cos(wp.theta) * headRad;
					const hy = curY + Math.sin(wp.theta) * headRad;
					const tx = curX + Math.cos(wp.theta) * tailRad;
					const ty = curY + Math.sin(wp.theta) * tailRad;
					const streakGrad = fCtx.createLinearGradient(tx, ty, hx, hy);
					streakGrad.addColorStop(0, "rgba(56, 189, 248, 0)");
					streakGrad.addColorStop(1, wp.color);
					fCtx.strokeStyle = streakGrad;
					fCtx.lineWidth = Math.min(5, wp.size * (1 + (1 / wp.z) * 0.8));
					fCtx.beginPath();
					fCtx.moveTo(tx, ty);
					fCtx.lineTo(hx, hy);
					fCtx.stroke();
				}

				const exitRadius = screenW * 0.8 * p2 ** 2.2;
				if (exitRadius > 2) {
					const exitGrad = fCtx.createRadialGradient(
						curX,
						curY,
						0,
						curX,
						curY,
						exitRadius,
					);
					exitGrad.addColorStop(
						0,
						`rgba(240, 249, 255, ${(0.95 * tunnelAlpha).toFixed(2)})`,
					);
					exitGrad.addColorStop(
						0.35,
						`rgba(56, 189, 248, ${(0.8 * tunnelAlpha).toFixed(2)})`,
					);
					exitGrad.addColorStop(
						0.75,
						`rgba(168, 85, 247, ${(0.35 * tunnelAlpha).toFixed(2)})`,
					);
					exitGrad.addColorStop(1, "rgba(0, 0, 0, 0)");
					fCtx.fillStyle = exitGrad;
					fCtx.beginPath();
					fCtx.arc(curX, curY, exitRadius, 0, Math.PI * 2);
					fCtx.fill();
				}
				fCtx.restore();
			}

			if (p > 0.65) {
				const p3 = (p - 0.65) / 0.35;
				slot.style.opacity = String(p3);
				slot.style.transform = `scale(${(0.88 + p3 * 0.12).toFixed(3)})`;
			}

			if (p < 1.0) {
				requestAnimationFrame(step);
			} else {
				slot.style.opacity = "1";
				slot.style.transform = "none";
				fCtx.clearRect(0, 0, screenW, screenH);
				onComplete();
			}
		};

		requestAnimationFrame(step);
	},

	exit({ slot, flightCanvas, onComplete }) {
		slot.style.pointerEvents = "none";
		slot.style.opacity = "0";
		slot.style.transform = "";
		flightCanvas
			?.getContext("2d")
			?.clearRect(0, 0, flightCanvas.width, flightCanvas.height);
		onComplete();
	},
};

bkRegisterWorldTransition("wormhole", defaultWormholeTransition);
