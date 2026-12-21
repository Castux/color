import test from 'node:test';
import assert from 'node:assert/strict';
import {
	TAU,
	clamp,
	clamp01,
	clamp255,
	srgbToLinear,
	hcl,
	hclToCartesian,
	rgbToCss,
	rgbToHex,
	hexToRgb,
	normalizeHex,
	hslToRgb,
	hslToHex,
	rgbToHsl,
	interpolate,
	interpolateHsl,
	BLEND_MODES,
	getBlendMode,
	applyBlend,
} from '../js/color.js';

const close = (actual, expected, eps = 1e-9) => {
	assert.ok(Math.abs(actual - expected) <= eps, `expected ${actual} to be within ${eps} of ${expected}`);
};

test('clamp helpers treat infinity as the matching bound and NaN as zero', () => {
	assert.equal(clamp01(-Infinity), 0);
	assert.equal(clamp01(Infinity), 1);
	assert.equal(clamp01(NaN), 0);
	assert.equal(clamp01(0.4), 0.4);
	assert.equal(clamp01(2), 1);

	assert.equal(clamp255(-Infinity), 0);
	assert.equal(clamp255(Infinity), 255);
	assert.equal(clamp255(NaN), 0);
	assert.equal(clamp255(300), 255);
	assert.equal(clamp255(-5), 0);

	assert.equal(clamp(5, 0, 1), 1);
	assert.equal(clamp(-5, 0, 1), 0);
});

test('srgbToLinear follows the sRGB transfer curve', () => {
	close(srgbToLinear(0), 0);
	close(srgbToLinear(1), 1);
	close(srgbToLinear(0.04045), 0.04045 / 12.92);
	close(srgbToLinear(0.5), Math.pow((0.555) / 1.055, 2.4));
});

test('hcl converts primitive and secondary colors', () => {
	const [rh, rc, rl] = hcl(255, 0, 0);
	close(rh, 0);
	close(rc, 1);
	close(rl, 0.5);

	const [gh, gc, gl] = hcl(0, 255, 0);
	close(gh, 1 / 3);
	close(gc, 1);
	close(gl, 0.5);

	const [bh, bc, bl] = hcl(0, 0, 255);
	close(bh, 2 / 3);
	close(bc, 1);
	close(bl, 0.5);

	close(hcl(255, 255, 0)[0], 1 / 6);
	close(hcl(0, 255, 255)[0], 0.5);
	close(hcl(255, 0, 255)[0], 5 / 6);

	const [grayH, grayC, grayL] = hcl(128, 128, 128);
	assert.equal(grayH, 0);
	assert.equal(grayC, 0);
	close(grayL, 128 / 255);

	// Wraps around to hue 0 when red is the max and green < blue.
	close(hcl(255, 0, 128)[0], ((0 - 128) / 255 / 6 + 1));
});

test('hclToCartesian places hue on the XZ plane and lightness on Y', () => {
	const atZero = hclToCartesian(0, 1, 0.5);
	close(atZero[0], 0.5);
	close(atZero[1], 0.5);
	close(atZero[2], 0, 1e-12);

	const quarter = hclToCartesian(0.25, 1, 0.25, 1);
	close(quarter[0], Math.cos(TAU * 0.25), 1e-12);
	close(quarter[1], 0.25);
	close(quarter[2], 1);
});

test('string conversions round-trip and clamp', () => {
	assert.deepEqual(hexToRgb('#abc'), [170, 187, 204]);
	assert.deepEqual(hexToRgb('#AABBCC'), [170, 187, 204]);
	assert.deepEqual(hexToRgb('aabbcc'), [170, 187, 204]);
	assert.equal(hexToRgb('#abcd'), null);
	assert.equal(hexToRgb('nope'), null);
	assert.equal(hexToRgb(null), null);
	assert.equal(normalizeHex('abc'), '#aabbcc');
	assert.equal(normalizeHex('#12345'), null);

	assert.equal(rgbToHex([255, 0, 128]), '#ff0080');
	assert.equal(rgbToHex([300, -10, 127.6]), '#ff0080');
	assert.equal(rgbToCss([300, -10, 127.6]), 'rgb(255, 0, 128)');
	assert.equal(rgbToCss([255, 0, 128], 0.5), 'rgba(255, 0, 128, 0.5)');
});

test('hsl conversions', () => {
	assert.equal(hslToHex(0, 1, 0.5), '#ff0000');
	assert.equal(hslToHex(120, 1, 0.5), '#00ff00');
	assert.equal(hslToHex(240, 1, 0.5), '#0000ff');
	assert.equal(hslToHex(-120, 1, 0.5), '#0000ff');
	assert.equal(hslToHex(480, 1, 0.5), '#00ff00');
	assert.deepEqual(hslToRgb(0, 0, 1), [255, 255, 255]);
	assert.deepEqual(hslToRgb(0, 0, 0), [0, 0, 0]);
});

test('interpolate blends linearly without correction', () => {
	assert.deepEqual(interpolate([0, 0, 0], [255, 255, 255], 0.5, false), [127.5, 127.5, 127.5]);
	assert.deepEqual(interpolate([10, 20, 30], [110, 220, 330], 0, false), [10, 20, 30]);
	assert.deepEqual(interpolate([10, 20, 30], [110, 220, 330], 1, false), [110, 220, 330]);
});

test('interpolate with correctLightness preserves the in-between HCL lightness', () => {
	// Red and blue both have HCL lightness 0.5, but their RGB midpoint is dark
	// (l = 0.25). The corrected midpoint is shifted up to l = 0.5.
	const mid = interpolate([255, 0, 0], [0, 0, 255], 0.5, true);
	close(mid[0], 191.25);
	close(mid[1], 63.75);
	close(mid[2], 191.25);
	close(hcl(mid[0], mid[1], mid[2])[2], 0.5);

	// Black → white is already linear in lightness, so nothing changes.
	const bw = interpolate([0, 0, 0], [255, 255, 255], 0.5, true);
	close(bw[0], 127.5);
	close(bw[1], 127.5);
	close(bw[2], 127.5);
});

test('blend mode list is complete and unique', () => {
	assert.equal(BLEND_MODES.length, 12);
	assert.equal(new Set(BLEND_MODES.map((mode) => mode.name)).size, 12);
	for (const mode of BLEND_MODES) {
		assert.equal(typeof mode.fn, 'function');
		assert.ok(mode.desc.length > 10);
	}
	assert.equal(getBlendMode('Not a mode').name, 'Multiply');
	assert.equal(getBlendMode('Screen').name, 'Screen');
});

test('standard blend formulas', () => {
	const checks = [
		['Multiply', [0.5, 0.5, 0.5], [0.5, 0.2, 1], [0.25, 0.1, 0.5]],
		['Screen', [0.5, 0.5, 0.5], [0.5, 0, 1], [0.75, 0.5, 1]],
		['Overlay', [0.25, 0.75, 0.5], [0.5, 0.5, 0.5], [0.25, 0.75, 0.5]],
		['Linear burn', [0.6, 0.2, 0.8], [0.6, 0.6, 0.6], [0.2, 0, 0.4]],
		['Linear dodge', [0.6, 0.2, 0.8], [0.6, 0.6, 0.6], [1, 0.8, 1]],
		['Lighten', [0.6, 0.2, 0.8], [0.4, 0.5, 0.9], [0.6, 0.5, 0.9]],
		['Darken', [0.6, 0.2, 0.8], [0.4, 0.5, 0.9], [0.4, 0.2, 0.8]],
		['Hard light', [0.25, 0.75, 0.5], [0.25, 0.75, 0.5], [0.125, 0.875, 0.5]],
		['Soft light', [0.5, 0.5, 0.5], [0.25, 0.75, 0.5], [0.375, 0.625, 0.5]],
	];
	for (const [name, base, blend, expected] of checks) {
		const actual = applyBlend(name, base, blend);
		for (let i = 0; i < 3; i++) close(actual[i], expected[i], 1e-12);
	}
});

test('color burn and color dodge handle 0/1 corners per the W3C spec', () => {
	const expectRgb = (actual, expected) => {
		for (let i = 0; i < 3; i++) close(actual[i], expected[i], 1e-12);
	};

	// Full blend color: dodge saturates to white, except where base is 0.
	expectRgb(applyBlend('Color dodge', [0.2, 0.4, 0.6], [1, 1, 1]), [1, 1, 1]);
	expectRgb(applyBlend('Color dodge', [0, 0.4, 0.6], [1, 1, 1]), [0, 1, 1]);
	expectRgb(applyBlend('Color dodge', [0.25, 0.5, 0], [0.5, 0, 0.5]), [0.5, 0.5, 0]);

	// Zero blend color: burn leaves a full base channel at 1, everything else 0.
	expectRgb(applyBlend('Color burn', [1, 0.2, 0], [0, 0, 0]), [1, 0, 0]);
	expectRgb(applyBlend('Color burn', [0.6, 0.2, 1], [0.5, 0, 1]), [0.2, 0, 1]);

	// Vivid light = burn below 0.5, dodge above 0.5.
	expectRgb(applyBlend('Vivid light', [1, 0.5, 0], [0, 0, 0]), [1, 0, 0]);
	expectRgb(applyBlend('Vivid light', [1, 0.5, 0], [1, 1, 1]), [1, 1, 0]);
	expectRgb(applyBlend('Vivid light', [0.2, 0.6, 0.9], [0.5, 0.5, 0.5]), [0.2, 0.6, 0.9]);
});

test('every blend mode stays finite and within 0..1 at the channel extremes', () => {
	const levels = [0, 0.2, 0.4, 0.6, 0.8, 1];
	for (const mode of BLEND_MODES) {
		for (const m of levels) {
			for (const base of levels) {
				const result = applyBlend(mode, [base, base, base], [m, m, m]);
				for (const value of result) {
					assert.ok(Number.isFinite(value), `${mode.name} produced ${value}`);
					assert.ok(value >= 0 && value <= 1, `${mode.name} produced ${value}`);
				}
			}
		}
	}
});

test('applyBlend accepts a mode object or name and can write into an output array', () => {
	const mode = getBlendMode('Multiply');
	const out = [0, 0, 0];
	const returned = applyBlend(mode, [1, 0.5, 0], [0.5, 0.5, 0.5], out);
	assert.equal(returned, out);
	assert.deepEqual(out, [0.5, 0.25, 0]);
	assert.deepEqual(applyBlend('Multiply', [1, 0.5, 0], [0.5, 0.5, 0.5]), [0.5, 0.25, 0]);
});

test('rgbToHsl inverts hslToRgb and reports gray as hue 0', () => {
	for (const [h, s, l] of [[0, 1, 0.5], [75, 0.6, 0.3], [200, 0.9, 0.7], [330, 0.4, 0.5]]) {
		const [r, g, b] = hslToRgb(h, s, l);
		const [h2, s2, l2] = rgbToHsl(r, g, b);
		close(h2, h, 1e-6);
		close(s2, s, 1e-9);
		close(l2, l, 1e-9);
	}
	assert.deepEqual(rgbToHsl(128, 128, 128).slice(0, 2), [0, 0]);
});

test('interpolateHsl takes the shorter way around the hue wheel', () => {
	// Red (0°) to magenta-ish 300° goes backwards through 330°, not through green.
	const red = hslToRgb(0, 1, 0.5);
	const violet = hslToRgb(300, 1, 0.5);
	const mid = rgbToHsl(...interpolateHsl(red, violet, 0.5));
	close(mid[0], 330, 1e-6);
	// 350° to 10° crosses 0°.
	const across = rgbToHsl(...interpolateHsl(hslToRgb(350, 1, 0.5), hslToRgb(10, 1, 0.5), 0.5));
	close(across[0], 0, 1e-6);
	// Endpoints are exact.
	const end = interpolateHsl(red, violet, 1);
	for (let i = 0; i < 3; i++) close(end[i], violet[i], 1e-6);
});

test('interpolateHsl borrows the hue of a gray, black or white endpoint', () => {
	const red = hslToRgb(0, 1, 0.5);
	const mid = rgbToHsl(...interpolateHsl([255, 255, 255], red, 0.5));
	close(mid[0], 0, 1e-6);
	close(mid[2], 0.75, 1e-9);
	const fromBlack = rgbToHsl(...interpolateHsl([0, 0, 0], hslToRgb(120, 1, 0.5), 0.5));
	close(fromBlack[0], 120, 1e-6);
});
