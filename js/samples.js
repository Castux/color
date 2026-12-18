// Procedural sample artwork for the image analyser.
// Each sample draws into a 2D canvas context using `w` and `h`; `drawNeon`
// normalises its hand-placed shapes to a 640 × 420 design space.

export const SAMPLE_W = 640;
export const SAMPLE_H = 420;

function roundRectPath(ctx, x, y, w, h, r) {
	const radius = Math.min(r, w / 2, h / 2);
	ctx.beginPath();
	ctx.moveTo(x + radius, y);
	ctx.arcTo(x + w, y, x + w, y + h, radius);
	ctx.arcTo(x + w, y + h, x, y + h, radius);
	ctx.arcTo(x, y + h, x, y, radius);
	ctx.arcTo(x, y, x + w, y, radius);
	ctx.closePath();
}

export function drawSunset(ctx, w, h) {
	const horizon = h * 0.7;

	const sky = ctx.createLinearGradient(0, 0, 0, horizon);
	sky.addColorStop(0, '#13052b');
	sky.addColorStop(0.25, '#3a1172');
	sky.addColorStop(0.5, '#901b76');
	sky.addColorStop(0.72, '#e2466c');
	sky.addColorStop(0.88, '#ff7d4f');
	sky.addColorStop(1, '#ffc35f');
	ctx.fillStyle = sky;
	ctx.fillRect(0, 0, w, horizon);

	// Stars
	let seed = 7;
	const rand = () => {
		seed = (seed * 16807) % 2147483647;
		return seed / 2147483647;
	};
	for (let i = 0; i < 80; i++) {
		const x = rand() * w;
		const y = rand() * horizon * 0.55;
		const r = rand() * 1.3 + 0.3;
		ctx.fillStyle = `rgba(255, 236, 255, ${0.25 + rand() * 0.55})`;
		ctx.beginPath();
		ctx.arc(x, y, r, 0, Math.PI * 2);
		ctx.fill();
	}

	// Sun
	const sx = w * 0.6;
	const sy = horizon - 48;
	const glow = ctx.createRadialGradient(sx, sy, 8, sx, sy, 240);
	glow.addColorStop(0, 'rgba(255, 238, 180, 0.95)');
	glow.addColorStop(0.22, 'rgba(255, 170, 95, 0.55)');
	glow.addColorStop(0.6, 'rgba(255, 90, 110, 0.18)');
	glow.addColorStop(1, 'rgba(255, 90, 110, 0)');
	ctx.fillStyle = glow;
	ctx.fillRect(0, 0, w, horizon);

	ctx.fillStyle = '#fff2c8';
	ctx.beginPath();
	ctx.arc(sx, sy, 58, 0, Math.PI * 2);
	ctx.fill();

	ctx.fillStyle = 'rgba(255, 138, 92, 0.5)';
	for (let i = 0; i < 4; i++) {
		const y = sy + 14 + i * 12;
		ctx.fillRect(sx - 66, y, 132, 3 + i * 1.3);
	}

	// Cloud streaks
	const streaks = [
		[w * 0.06, h * 0.16, w * 0.42, 16, 'rgba(255, 110, 150, 0.32)'],
		[w * 0.4, h * 0.26, w * 0.36, 12, 'rgba(255, 150, 120, 0.35)'],
		[w * 0.62, h * 0.12, w * 0.3, 10, 'rgba(200, 120, 220, 0.3)'],
		[w * 0.12, h * 0.38, w * 0.3, 11, 'rgba(255, 130, 110, 0.3)'],
		[w * 0.55, h * 0.42, w * 0.34, 9, 'rgba(255, 180, 120, 0.35)'],
	];
	for (const [x, y, len, thick, color] of streaks) {
		ctx.fillStyle = color;
		roundRectPath(ctx, x, y, len, thick, thick / 2);
		ctx.fill();
	}

	// Mountain ridges
	function ridge(base, a1, f1, p1, a2, f2, p2, color) {
		ctx.beginPath();
		ctx.moveTo(0, h);
		for (let x = 0; x <= w; x += 6) {
			const y = base - a1 * Math.sin(x * f1 + p1) - a2 * Math.sin(x * f2 + p2);
			ctx.lineTo(x, y);
		}
		ctx.lineTo(w, h);
		ctx.closePath();
		ctx.fillStyle = color;
		ctx.fill();
	}
	ridge(horizon - 22, 34, 0.008, 0.6, 16, 0.021, 1.9, '#4c1a68');
	ridge(horizon - 6, 26, 0.011, 2.2, 12, 0.031, 0.4, '#2e1250');
	ridge(horizon + 10, 20, 0.014, 4.1, 9, 0.04, 2.7, '#1a0c33');

	// Water
	const waterTop = horizon + 8;
	const water = ctx.createLinearGradient(0, waterTop, 0, h);
	water.addColorStop(0, '#e05576');
	water.addColorStop(0.25, '#9c2a7c');
	water.addColorStop(0.6, '#3a1668');
	water.addColorStop(1, '#150a30');
	ctx.fillStyle = water;
	ctx.fillRect(0, waterTop, w, h - waterTop);

	// Sun reflection ripples
	for (let i = 0; i < 15; i++) {
		const t = i / 14;
		const y = waterTop + 10 + t * (h - waterTop - 16);
		const half = 62 * (1 - t * 0.72) + 6;
		const xoff = Math.sin(i * 1.7) * 10 * t;
		ctx.fillStyle = `rgba(${255 - Math.round(30 * t)}, ${205 - Math.round(70 * t)}, ${130 - Math.round(50 * t)}, ${0.62 - t * 0.42})`;
		ctx.beginPath();
		ctx.ellipse(sx + xoff, y, half, 3.4 - t * 1.8, 0, 0, Math.PI * 2);
		ctx.fill();
	}

	// Shimmer lines
	ctx.strokeStyle = 'rgba(255, 200, 220, 0.12)';
	ctx.lineWidth = 1;
	for (let i = 0; i < 8; i++) {
		const y = waterTop + 8 + i * 10;
		ctx.beginPath();
		ctx.moveTo(20 + (i % 3) * 40, y);
		ctx.lineTo(w - 30 - (i % 4) * 30, y);
		ctx.stroke();
	}
}

export function drawSpectrum(ctx, w, h) {
	// Rainbow base
	const base = ctx.createLinearGradient(0, 0, w, h * 0.5);
	for (let i = 0; i <= 18; i++) base.addColorStop(i / 18, `hsl(${(i * 30) % 360} 92% 56%)`);
	ctx.fillStyle = base;
	ctx.fillRect(0, 0, w, h);

	// Lightness wash: white at the top, black at the bottom
	const wash = ctx.createLinearGradient(0, 0, 0, h);
	wash.addColorStop(0, 'rgba(255,255,255,0.94)');
	wash.addColorStop(0.18, 'rgba(255,255,255,0.38)');
	wash.addColorStop(0.42, 'rgba(255,255,255,0)');
	wash.addColorStop(0.58, 'rgba(0,0,0,0)');
	wash.addColorStop(0.8, 'rgba(0,0,0,0.46)');
	wash.addColorStop(1, 'rgba(0,0,0,0.9)');
	ctx.fillStyle = wash;
	ctx.fillRect(0, 0, w, h);

	// Soft-light diagonal bands to mix complementary hues in
	ctx.save();
	ctx.globalCompositeOperation = 'soft-light';
	for (let i = 0; i < 7; i++) {
		const x = (i / 7) * w + 40;
		ctx.fillStyle = `hsl(${(i * 52 + 180) % 360} 100% 60%)`;
		ctx.globalAlpha = 0.6;
		ctx.beginPath();
		ctx.moveTo(x, 0);
		ctx.lineTo(x + 74, 0);
		ctx.lineTo(x - 110, h);
		ctx.lineTo(x - 184, h);
		ctx.closePath();
		ctx.fill();
	}
	ctx.restore();

	// Overlapping discs
	ctx.save();
	ctx.globalCompositeOperation = 'overlay';
	ctx.fillStyle = 'rgba(255,255,255,0.5)';
	ctx.beginPath();
	ctx.arc(w * 0.22, h * 0.38, 92, 0, Math.PI * 2);
	ctx.fill();
	ctx.beginPath();
	ctx.arc(w * 0.43, h * 0.68, 104, 0, Math.PI * 2);
	ctx.fill();
	ctx.restore();

	ctx.save();
	ctx.globalCompositeOperation = 'multiply';
	ctx.fillStyle = 'rgba(22, 12, 70, 0.62)';
	ctx.beginPath();
	ctx.arc(w * 0.68, h * 0.42, 112, 0, Math.PI * 2);
	ctx.fill();
	ctx.restore();

	ctx.save();
	ctx.strokeStyle = 'rgba(255,255,255,0.72)';
	ctx.lineWidth = 10;
	ctx.beginPath();
	ctx.arc(w * 0.78, h * 0.32, 56, 0.4, Math.PI * 1.75);
	ctx.stroke();
	ctx.restore();

	ctx.save();
	ctx.globalCompositeOperation = 'screen';
	const cyan = ctx.createRadialGradient(w * 0.84, h * 0.78, 4, w * 0.84, h * 0.78, 80);
	cyan.addColorStop(0, 'rgba(0, 240, 255, 0.9)');
	cyan.addColorStop(1, 'rgba(0, 240, 255, 0)');
	ctx.fillStyle = cyan;
	ctx.fillRect(w * 0.7, h * 0.6, w * 0.3, h * 0.4);
	ctx.restore();

	// A little grid of pure hue chips
	const chips = ['#ff2d55', '#ff9500', '#ffe600', '#34c759', '#00e5ff', '#2f6bff', '#9b4dff', '#ff4fd8'];
	chips.forEach((color, i) => {
		ctx.fillStyle = color;
		roundRectPath(ctx, w * 0.06 + i * 26, h * 0.83, 20, 20, 5);
		ctx.fill();
	});
}

export function drawNeon(ctx, w, h) {
	// Shapes below are authored in a 640 × 420 space and scaled to the canvas.
	const sx = w / SAMPLE_W;
	const sy = h / SAMPLE_H;

	const bg = ctx.createLinearGradient(0, 0, w, h);
	bg.addColorStop(0, '#060615');
	bg.addColorStop(0.5, '#150a3a');
	bg.addColorStop(1, '#041d2e');
	ctx.fillStyle = bg;
	ctx.fillRect(0, 0, w, h);

	// Perspective floor grid
	const horizon = h * 0.6;
	ctx.save();
	ctx.strokeStyle = 'rgba(0, 220, 255, 0.22)';
	ctx.lineWidth = 1.2;
	for (let i = -9; i <= 9; i++) {
		ctx.beginPath();
		ctx.moveTo(w * 0.5 + i * 16 * sx, horizon);
		ctx.lineTo(w * 0.5 + i * 150 * sx, h);
		ctx.stroke();
	}
	for (let i = 0; i < 7; i++) {
		const t = i / 7;
		const y = horizon + (h - horizon) * (t * t * 0.88 + t * 0.12);
		ctx.beginPath();
		ctx.moveTo(0, y);
		ctx.lineTo(w, y);
		ctx.stroke();
	}
	ctx.restore();

	// Horizon glow
	const hg = ctx.createLinearGradient(0, 0, w, 0);
	hg.addColorStop(0, 'rgba(255, 47, 185, 0)');
	hg.addColorStop(0.5, 'rgba(0, 240, 255, 0.85)');
	hg.addColorStop(1, 'rgba(255, 47, 185, 0)');
	ctx.fillStyle = hg;
	ctx.fillRect(0, horizon - 2, w, 4);

	const shapes = [
		{ x: 176, y: 162, r: 84, color: '#00f0ff', mode: 'ring', width: 14 },
		{ x: 430, y: 142, r: 94, color: '#ff2fb9', mode: 'fill', alpha: 0.78 },
		{ x: 296, y: 262, r: 92, color: '#ffb300', mode: 'ring', width: 12 },
		{ x: 526, y: 312, r: 56, color: '#6dff4f', mode: 'fill', alpha: 0.82 },
		{ x: 92, y: 326, r: 50, color: '#9b5cff', mode: 'fill', alpha: 0.86 },
	];

	for (const s of shapes) {
		const x = s.x * sx;
		const y = s.y * sy;
		const r = s.r * Math.min(sx, sy);
		ctx.save();
		ctx.shadowColor = s.color;
		ctx.shadowBlur = 48 * Math.min(sx, sy);
		if (s.mode === 'fill') {
			ctx.globalAlpha = s.alpha;
			ctx.fillStyle = s.color;
			ctx.beginPath();
			ctx.arc(x, y, r, 0, Math.PI * 2);
			ctx.fill();
			// inner gradient highlight
			const inner = ctx.createRadialGradient(x - r * 0.3, y - r * 0.3, 2, x, y, r);
			inner.addColorStop(0, 'rgba(255,255,255,0.55)');
			inner.addColorStop(1, 'rgba(255,255,255,0)');
			ctx.fillStyle = inner;
			ctx.beginPath();
			ctx.arc(x, y, r, 0, Math.PI * 2);
			ctx.fill();
		} else {
			ctx.strokeStyle = s.color;
			ctx.lineWidth = s.width * Math.min(sx, sy);
			ctx.lineCap = 'round';
			ctx.beginPath();
			ctx.arc(x, y, r, 0.25, Math.PI * 1.72);
			ctx.stroke();
		}
		ctx.restore();
	}

	// Bright cores + extra thin rings
	const arc = (cx, cy, r, start, end) => {
		ctx.beginPath();
		ctx.arc(cx * sx, cy * sy, r * Math.min(sx, sy), start, end);
		ctx.stroke();
	};
	ctx.save();
	ctx.lineCap = 'round';
	ctx.strokeStyle = 'rgba(255,255,255,0.8)';
	ctx.lineWidth = 2.5;
	arc(176, 162, 84, 0.4, Math.PI * 1.36);
	arc(296, 262, 92, 2.15, Math.PI * 1.55);
	ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
	ctx.lineWidth = 3;
	arc(430, 142, 58, 0, Math.PI * 2);
	ctx.strokeStyle = 'rgba(255, 47, 185, 0.85)';
	ctx.lineWidth = 5;
	arc(430, 142, 68, 0.6, Math.PI * 1.4);
	ctx.restore();

	// Sparkles
	ctx.fillStyle = 'rgba(255,255,255,0.85)';
	[[70, 96], [260, 74], [590, 84], [356, 190], [604, 230], [130, 220], [232, 360], [420, 380]].forEach(([x, y], i) => {
		ctx.beginPath();
		ctx.arc(x * sx, y * sy, (i % 2 ? 2.4 : 1.6) * Math.min(sx, sy), 0, Math.PI * 2);
		ctx.fill();
	});
}

export const SAMPLES = [
	{ id: 'sunset', name: 'Sunset', draw: drawSunset },
	{ id: 'spectrum', name: 'Spectrum', draw: drawSpectrum },
	{ id: 'neon', name: 'Neon', draw: drawNeon },
];
