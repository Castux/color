import test from 'node:test';
import assert from 'node:assert/strict';
import { TAU } from '../js/color.js';
import { processPixels, analyzePixels, MAX_HC_POINTS } from '../js/image-processing.js';

const rgba = (pixels) => Uint8ClampedArray.from(pixels.flatMap((p) => (p.length === 3 ? [...p, 255] : p)));

test('processPixels with every channel kept is the identity (alpha included)', () => {
	const src = rgba([[200, 100, 50], [0, 0, 0], [255, 255, 255], [12, 34, 56, 128]]);
	const out = processPixels(src, 2, 2, { hue: true, saturation: true, lightness: true });
	assert.deepEqual(Array.from(out.data), Array.from(src));
	assert.equal(out.width, 2);
	assert.equal(out.height, 2);
});

test('processPixels without lightness centres every pixel on mid gray', () => {
	// (200, 100, 50) has max 200, min 50, light 125. Removing lightness shifts
	// channels by +2.5 and resets light to 127.5; removing saturation then
	// stretches chroma to the available headroom (127.5).
	const src = rgba([[200, 100, 50]]);
	const out = processPixels(src, 1, 1, { hue: true, saturation: false, lightness: false });
	assert.deepEqual(Array.from(out.data), [255, 85, 0, 255]);
});

test('processPixels without saturation turns grays into red-scaled pixels', () => {
	// Gray 128: chroma 0 → r = light + maxChroma, g = b = light - maxChroma.
	const src = rgba([[128, 128, 128]]);
	const out = processPixels(src, 1, 1, { hue: true, saturation: false, lightness: false });
	assert.deepEqual(Array.from(out.data), [255, 0, 0, 255]);
});

test('processPixels without hue collapses to the max/min channel range', () => {
	const src = rgba([[200, 100, 50]]);
	const out = processPixels(src, 1, 1, { hue: false, saturation: true, lightness: true });
	assert.deepEqual(Array.from(out.data), [200, 50, 50, 255]);
});

test('processPixels preserves alpha', () => {
	const src = rgba([[10, 20, 30, 0], [40, 50, 60, 77], [70, 80, 90, 255]]);
	const out = processPixels(src, 3, 1, { hue: false, saturation: false, lightness: false });
	assert.deepEqual(Array.from(out.data.filter((_, i) => i % 4 === 3)), [0, 77, 255]);
});

test('analyzePixels deduplicates exact RGB colors and keeps first-seen order', () => {
	const data = rgba([[255, 0, 0], [0, 255, 0], [255, 0, 0], [0, 0, 255]]);
	const result = analyzePixels(data);
	assert.equal(result.uniqueCount, 3);
	assert.deepEqual(result.pixels, [[255, 0, 0], [0, 255, 0], [0, 0, 255]]);
	assert.equal(result.hcTotal, 3);
	assert.equal(result.hcPoints.length, 3);

	const red = result.hcPoints[0];
	assert.equal(red.h, 0);
	assert.equal(red.c, 1);
	assert.equal(red.l, 0.5);
	assert.ok(Math.abs(red.nx - 1) < 1e-12);
	assert.ok(Math.abs(red.ny) < 1e-12);
	assert.equal(red.color, 'rgb(255, 0, 0)');
	assert.deepEqual(red.rgb, [255, 0, 0]);

	const green = result.hcPoints[1];
	assert.ok(Math.abs(green.h - 1 / 3) < 1e-12);
	assert.ok(Math.abs(green.nx - Math.cos(TAU / 3)) < 1e-12);
	assert.ok(Math.abs(green.ny - Math.sin(TAU / 3)) < 1e-12);
});

test('analyzePixels deduplicates hue–chroma pairs on exact values', () => {
	// Both colors have the same quantised hue under the old 720-step bucket
	// (h ≈ 0.08366 and 0.08301 both round to 60/720) but are distinct pairs.
	const data = rgba([[255, 128, 0], [255, 127, 0], [255, 128, 0]]);
	const result = analyzePixels(data);
	assert.equal(result.uniqueCount, 2);
	assert.equal(result.hcTotal, 2);
	assert.equal(result.hcPoints.length, 2);
	assert.notEqual(result.hcPoints[0].h, result.hcPoints[1].h);
});

test('analyzePixels collapses equal hue–chroma pairs with different lightness', () => {
	// Grays all share hue 0 and chroma 0.
	const data = rgba([[0, 0, 0], [128, 128, 128], [255, 255, 255]]);
	const result = analyzePixels(data);
	assert.equal(result.uniqueCount, 3);
	assert.equal(result.hcTotal, 1);
	assert.equal(result.hcPoints.length, 1);
	assert.equal(result.hcPoints[0].rgb[0], 0);
});

test('analyzePixels samples hue–chroma points evenly above the cap and reports the true total', () => {
	const data = rgba([[255, 0, 0], [0, 255, 0], [0, 0, 255], [255, 255, 0], [0, 255, 255]]);
	const result = analyzePixels(data, { maxHcPoints: 2 });
	assert.equal(result.uniqueCount, 5);
	assert.equal(result.hcTotal, 5);
	assert.equal(result.hcPoints.length, 2);
	// Deterministic even stride: indices floor(0 * 2.5) = 0 and floor(1 * 2.5) = 2.
	assert.deepEqual(result.hcPoints[0].rgb, [255, 0, 0]);
	assert.deepEqual(result.hcPoints[1].rgb, [0, 0, 255]);

	const full = analyzePixels(data, { maxHcPoints: 5 });
	assert.equal(full.hcPoints.length, 5);
});

test('MAX_HC_POINTS is a positive default cap', () => {
	assert.ok(Number.isInteger(MAX_HC_POINTS) && MAX_HC_POINTS > 0);
});
