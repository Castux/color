import test from 'node:test';
import assert from 'node:assert/strict';
import { extractPalette, rgbToOklab, oklabToRgb } from '../js/palette.js';

function image(fills) {
	// fills: [[r, g, b, pixelCount], ...] → RGBA buffer
	const total = fills.reduce((sum, f) => sum + f[3], 0);
	const data = new Uint8ClampedArray(total * 4);
	let p = 0;
	for (const [r, g, b, count] of fills) {
		for (let i = 0; i < count; i++, p++) data.set([r, g, b, 255], p * 4);
	}
	return data;
}

const near = (rgb, target, tolerance = 6) => rgb.every((v, i) => Math.abs(v - target[i]) <= tolerance);

test('OKLab conversion round-trips sRGB', () => {
	for (const rgb of [[0, 0, 0], [255, 255, 255], [200, 40, 90], [12, 180, 240]]) {
		assert.ok(near(oklabToRgb(...rgbToOklab(...rgb)), rgb, 1), String(rgb));
	}
});

test('dominant colors come out largest first with shares summing to at most 1', () => {
	const palette = extractPalette(image([[20, 40, 160, 6000], [240, 240, 230, 3000], [90, 90, 90, 1000]]));
	assert.ok(near(palette.dominant[0].rgb, [20, 40, 160]));
	assert.ok(near(palette.dominant[1].rgb, [240, 240, 230]));
	assert.ok(palette.dominant[0].share > palette.dominant[1].share);
	assert.ok(palette.dominant.reduce((s, c) => s + c.share, 0) <= 1.0001);
});

test('a tiny vivid patch becomes an accent, not a dominant color', () => {
	const palette = extractPalette(image([[30, 50, 140, 9000], [215, 215, 205, 5000], [235, 40, 30, 140]]));
	assert.ok(!palette.dominant.some((c) => near(c.rgb, [235, 40, 30], 30)));
	assert.ok(palette.accents.some((c) => near(c.rgb, [235, 40, 30], 12)));
});

test('similar shades merge into one dominant color', () => {
	const palette = extractPalette(image([[100, 100, 200, 3000], [104, 100, 198, 3000], [98, 103, 202, 3000]]));
	assert.equal(palette.dominant.length, 1);
});

test('transparent pixels and empty images are handled', () => {
	assert.deepEqual(extractPalette(new Uint8ClampedArray(0)), { dominant: [], accents: [] });
	assert.deepEqual(extractPalette(new Uint8ClampedArray([255, 0, 0, 0, 0, 255, 0, 0])), { dominant: [], accents: [] });
});

test('extraction is deterministic', () => {
	const data = image([[10, 200, 90, 4000], [250, 120, 20, 2500], [60, 20, 120, 1500], [240, 230, 210, 800]]);
	assert.deepEqual(extractPalette(data), extractPalette(data));
});
