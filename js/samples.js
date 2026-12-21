// Sample images for the image analyser: one drawn procedurally onto a canvas
// (Sunset), the others bundled photos and paintings from assets/.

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

export const SAMPLES = [
	{ id: 'sunset', name: 'Sunset', draw: drawSunset },
	{
		id: 'lake',
		name: 'Autumn lake',
		src: 'assets/autumn-lake.jpg',
		credit: 'Lake Bohinj, CC0 (Wikimedia Commons)',
	},
	{
		id: 'vermeer',
		name: 'Vermeer',
		src: 'assets/girl-with-a-pearl-earring.jpg',
		credit: 'Girl with a Pearl Earring, Johannes Vermeer, c. 1665 (public domain)',
	},
];

/** Render a sample into a new canvas. Resolves to null if a bundled image fails to load. */
export function renderSample(sample) {
	if (sample.draw) {
		const canvas = document.createElement('canvas');
		canvas.width = SAMPLE_W;
		canvas.height = SAMPLE_H;
		sample.draw(canvas.getContext('2d'), SAMPLE_W, SAMPLE_H);
		return Promise.resolve(canvas);
	}
	return new Promise((resolve) => {
		const img = new Image();
		img.onload = () => {
			const canvas = document.createElement('canvas');
			canvas.width = img.naturalWidth;
			canvas.height = img.naturalHeight;
			canvas.getContext('2d').drawImage(img, 0, 0);
			resolve(canvas);
		};
		img.onerror = () => resolve(null);
		img.src = sample.src;
	});
}
