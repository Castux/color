// Pure pixel processing for the image analyser. No DOM or ImageData types are
// used here, so the whole module can be imported and tested directly in Node.

import { TAU, hcl, rgbToCss } from './color.js';

/** Maximum number of hue–chroma pairs drawn in the 2D plot. */
export const MAX_HC_POINTS = 40000;

/**
 * Mute the hue, saturation and/or lightness channels of an RGBA buffer,
 * following the original color/index.js algorithm exactly.
 *
 * @param {Uint8ClampedArray|Uint8Array} src RGBA bytes
 * @param {number} width
 * @param {number} height
 * @param {{hue: boolean, saturation: boolean, lightness: boolean}} keep channels to keep
 * @returns {{ data: Uint8ClampedArray, width: number, height: number }}
 */
export function processPixels(src, width, height, keep) {
	const out = new Uint8ClampedArray(src.length);
	const keepHue = keep.hue;
	const keepSaturation = keep.saturation;
	const keepLightness = keep.lightness;

	for (let i = 0; i < src.length; i += 4) {
		let r = src[i];
		let g = src[i + 1];
		let b = src[i + 2];
		const a = src[i + 3];

		const max = Math.max(r, g, b);
		const min = Math.min(r, g, b);
		let light = (max + min) / 2;
		const chroma = (max - min) / 2;

		if (!keepHue) {
			r = max;
			g = min;
			b = min;
		}
		if (!keepLightness) {
			r = r - light + 127.5;
			g = g - light + 127.5;
			b = b - light + 127.5;
			light = 127.5;
		}
		if (!keepSaturation) {
			const maxChroma = light > 127.5 ? 255 - light : light;
			if (chroma !== 0) {
				r = ((r - light) / chroma) * maxChroma + light;
				g = ((g - light) / chroma) * maxChroma + light;
				b = ((b - light) / chroma) * maxChroma + light;
			} else {
				r = light + maxChroma;
				g = light - maxChroma;
				b = light - maxChroma;
			}
		}

		out[i] = Math.floor(r);
		out[i + 1] = Math.floor(g);
		out[i + 2] = Math.floor(b);
		out[i + 3] = a;
	}

	return { data: out, width, height };
}

/**
 * Extract the unique RGB colors in an RGBA buffer and build the deduplicated
 * hue–chroma points for the 2D polar plot.
 *
 * Hue–chroma pairs are deduplicated on their exact (h, c) values. When there
 * are more than `maxHcPoints`, an evenly spaced deterministic subset is
 * returned; `hcTotal` always reports the true number of pairs found so the UI
 * can say how much is being shown.
 *
 * @param {Uint8ClampedArray|Uint8Array} data RGBA bytes
 * @param {{ maxHcPoints?: number }} [options]
 */
export function analyzePixels(data, options = {}) {
	const maxHcPoints = options.maxHcPoints ?? MAX_HC_POINTS;

	const pixels = [];
	const seen = new Set();
	for (let i = 0; i < data.length; i += 4) {
		const key = (data[i] << 16) | (data[i + 1] << 8) | data[i + 2];
		if (!seen.has(key)) {
			seen.add(key);
			pixels.push([data[i], data[i + 1], data[i + 2]]);
		}
	}

	const allHc = [];
	const hcSeen = new Set();
	for (const [r, g, b] of pixels) {
		const [h, c, l] = hcl(r, g, b);
		const key = `${h}|${c}`;
		if (hcSeen.has(key)) continue;
		hcSeen.add(key);
		const angle = h * TAU;
		const shift = (l - 0.5) * 255;
		allHc.push({
			nx: c * Math.cos(angle),
			ny: c * Math.sin(angle),
			color: rgbToCss([r - shift, g - shift, b - shift]),
			rgb: [r, g, b],
			h,
			c,
			l,
		});
	}

	let hcPoints = allHc;
	if (allHc.length > maxHcPoints) {
		hcPoints = new Array(maxHcPoints);
		const stride = allHc.length / maxHcPoints;
		for (let i = 0; i < maxHcPoints; i++) hcPoints[i] = allHc[Math.floor(i * stride)];
	}

	return {
		pixels,
		uniqueCount: pixels.length,
		hcPoints,
		hcTotal: allHc.length,
	};
}
