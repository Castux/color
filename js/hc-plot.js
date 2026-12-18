// 2D polar Hue × Chroma scatter plot, drawn on a plain 2D canvas.
// Mirrors HclPlot's lifecycle: points are set by the controller, drawing only
// happens while the plot is the active view, and hover lookups are throttled
// to one per animation frame.

import { TAU } from './color.js';
import { tipHtml, positionTip } from './ui.js';

export class HcPlot {
	/**
	 * @param {HTMLElement} wrap positioned container (`.hc-wrap`)
	 * @param {HTMLCanvasElement} canvas
	 * @param {HTMLElement} tip tooltip element (`.plot-tip`)
	 */
	constructor(wrap, canvas, tip) {
		this.wrap = wrap;
		this.canvas = canvas;
		this.tip = tip;
		this.ctx = canvas.getContext('2d');
		this.points = [];
		this.layout = null;
		this.active = false;
		this._raf = 0;
		this._screen = new Float32Array(0);
		this._hoverQueued = false;
		this._lastPointer = null;

		this._onPointerMove = this._pointerMove.bind(this);
		this._onPointerLeave = this.hideTip.bind(this);
		canvas.addEventListener('pointermove', this._onPointerMove);
		canvas.addEventListener('pointerleave', this._onPointerLeave);

		this.resizeObserver = new ResizeObserver(() => this._requestDraw());
		this.resizeObserver.observe(wrap);
	}

	setPoints(points) {
		this.points = points;
		this.hideTip();
		this._requestDraw();
	}

	setActive(active) {
		this.active = active;
		if (active) {
			this._requestDraw();
		} else {
			this.hideTip();
			if (this._raf) cancelAnimationFrame(this._raf);
			this._raf = 0;
		}
	}

	_requestDraw() {
		if (!this.active || this._raf) return;
		this._raf = requestAnimationFrame(() => {
			this._raf = 0;
			this.draw();
		});
	}

	draw() {
		if (!this.active) return;
		const width = this.wrap.clientWidth;
		const height = this.wrap.clientHeight;
		if (!width || !height) return;

		const ctx = this.ctx;
		const dpr = Math.min(window.devicePixelRatio || 1, 2);
		this.canvas.width = Math.max(1, Math.round(width * dpr));
		this.canvas.height = Math.max(1, Math.round(height * dpr));
		ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
		ctx.clearRect(0, 0, width, height);

		const cx = width / 2;
		const cy = height / 2;
		const R = Math.max(40, Math.min(width, height) / 2 - 26);
		this.layout = { cx, cy, R };

		// Hue wheel backdrop
		if (ctx.createConicGradient) {
			const wheel = ctx.createConicGradient(0, cx, cy);
			for (let i = 0; i <= 12; i++) wheel.addColorStop(i / 12, `hsl(${i * 30} 100% 55%)`);
			ctx.save();
			ctx.beginPath();
			ctx.arc(cx, cy, R, 0, TAU);
			ctx.clip();
			ctx.globalAlpha = 0.13;
			ctx.fillStyle = wheel;
			ctx.fillRect(cx - R, cy - R, R * 2, R * 2);
			ctx.restore();
		}

		// Grid
		ctx.strokeStyle = 'rgba(255,255,255,0.055)';
		ctx.lineWidth = 1;
		for (const f of [0.25, 0.5, 0.75]) {
			ctx.beginPath();
			ctx.arc(cx, cy, R * f, 0, TAU);
			ctx.stroke();
		}
		ctx.beginPath();
		ctx.moveTo(cx - R, cy);
		ctx.lineTo(cx + R, cy);
		ctx.moveTo(cx, cy - R);
		ctx.lineTo(cx, cy + R);
		ctx.stroke();

		// Points — cache screen coordinates for the hover hit-test.
		const points = this.points;
		const count = points.length;
		if (this._screen.length < count * 2) this._screen = new Float32Array(count * 2);
		if (count <= 4500) {
			const radius = count > 2200 ? 1.7 : 2.3;
			for (let i = 0; i < count; i++) {
				const p = points[i];
				const px = cx + p.nx * R;
				const py = cy - p.ny * R;
				this._screen[i * 2] = px;
				this._screen[i * 2 + 1] = py;
				ctx.beginPath();
				ctx.arc(px, py, radius, 0, TAU);
				ctx.fillStyle = p.color;
				ctx.fill();
			}
		} else {
			for (let i = 0; i < count; i++) {
				const p = points[i];
				const px = cx + p.nx * R;
				const py = cy - p.ny * R;
				this._screen[i * 2] = px;
				this._screen[i * 2 + 1] = py;
				ctx.fillStyle = p.color;
				ctx.fillRect(px - 1.1, py - 1.1, 2.2, 2.2);
			}
		}

		// Rim
		ctx.strokeStyle = 'rgba(255,255,255,0.2)';
		ctx.lineWidth = 1.3;
		ctx.beginPath();
		ctx.arc(cx, cy, R, 0, TAU);
		ctx.stroke();
	}

	_pointerMove(event) {
		this._lastPointer = event;
		if (this._hoverQueued) return;
		this._hoverQueued = true;
		requestAnimationFrame(() => {
			this._hoverQueued = false;
			this._checkHover();
		});
	}

	_checkHover() {
		const event = this._lastPointer;
		const layout = this.layout;
		const points = this.points;
		if (!event || !layout || !this.active || !points.length) return;
		const rect = this.canvas.getBoundingClientRect();
		const mx = event.clientX - rect.left;
		const my = event.clientY - rect.top;

		let bestIndex = -1;
		let bestDistance = 13 * 13;
		const screen = this._screen;
		for (let i = 0; i < points.length; i++) {
			const dx = screen[i * 2] - mx;
			const dy = screen[i * 2 + 1] - my;
			const d = dx * dx + dy * dy;
			if (d < bestDistance) {
				bestDistance = d;
				bestIndex = i;
			}
		}

		if (bestIndex === -1) {
			this.hideTip();
			return;
		}

		const p = points[bestIndex];
		this.tip.innerHTML = tipHtml(p.rgb, [p.h, p.c, p.l]);
		this.tip.classList.add('is-visible');
		positionTip(this.tip, screen[bestIndex * 2], screen[bestIndex * 2 + 1], rect.width);
	}

	hideTip() {
		this._lastPointer = null;
		this.tip?.classList.remove('is-visible');
	}
}
