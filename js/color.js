// Shared color math, lifted from the original color & colorcube experiments.
//
// Unit conventions:
//   • RGB channels are 0..255 unless a function says otherwise.
//   • HCL components are all 0..1: hue in turns (wraps at 1), chroma is
//     (max - min) / 255, lightness is (max + min) / 510 — the same HCL the
//     original repos used.
//   • Blend functions take base and blend channels in 0..1.

export const TAU = Math.PI * 2;

/** Clamp to [lo, hi]. */
export function clamp(value, lo, hi) {
	return value < lo ? lo : value > hi ? hi : value;
}

/** Clamp to 0..1. ±Infinity clamp to the matching bound; NaN (and anything non-positive) becomes 0. */
export function clamp01(value) {
	if (!(value > 0)) return 0;
	return value >= 1 ? 1 : value;
}

/** Clamp to 0..255. ±Infinity clamp to the matching bound; NaN becomes 0. */
export function clamp255(value) {
	if (!(value > 0)) return 0;
	return value >= 255 ? 255 : value;
}

/** sRGB (0..1) → linear-sRGB, for Three.js vertex colors. */
export function srgbToLinear(v) {
	return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
}

/**
 * RGB (0..255) → [h, c, l], each in 0..1.
 * This is the HCL used throughout the original repos:
 * h = hue in turns, c = (max - min) / 255, l = (max + min) / 510.
 */
export function hcl(r, g, b) {
	const max = Math.max(r, g, b);
	const min = Math.min(r, g, b);
	const chroma = max - min;
	const light = (max + min) / 2;

	if (chroma === 0) {
		return [0, 0, light / 255];
	}

	let h;
	if (max === r) h = (g - b) / chroma + (g < b ? 6 : 0);
	else if (max === g) h = (b - r) / chroma + 2;
	else h = (r - g) / chroma + 4;

	return [h / 6, chroma / 255, light / 255];
}

/**
 * HCL → cartesian point with lightness as the vertical axis.
 * `scale` multiplies the horizontal radius: HclPlot uses 0.5 so that pure
 * hues (chroma 1) sit on its radius-0.5 guide ring; the 2D HC plot uses 1.
 * Returns [x, y, z].
 */
export function hclToCartesian(h, c, l, scale = 0.5) {
	const angle = h * TAU;
	return [c * Math.cos(angle) * scale, l, c * Math.sin(angle) * scale];
}

/** RGB (0..255, floats allowed) → CSS rgb()/rgba() string, rounded and clamped. */
export function rgbToCss(color, alpha) {
	const r = Math.round(clamp255(color[0]));
	const g = Math.round(clamp255(color[1]));
	const b = Math.round(clamp255(color[2]));
	return alpha === undefined ? `rgb(${r}, ${g}, ${b})` : `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/** RGB (0..255, floats allowed) → #rrggbb lowercase. */
export function rgbToHex(color) {
	const toHex = (v) => Math.round(clamp255(v)).toString(16).padStart(2, '0');
	return `#${toHex(color[0])}${toHex(color[1])}${toHex(color[2])}`;
}

/** #rgb or #rrggbb → [r, g, b] (0..255). Returns null when invalid. */
export function hexToRgb(hex) {
	if (typeof hex !== 'string') return null;
	let value = hex.trim().replace(/^#/, '');
	if (/^[0-9a-f]{3}$/i.test(value)) {
		value = value.split('').map((ch) => ch + ch).join('');
	}
	if (!/^[0-9a-f]{6}$/i.test(value)) return null;
	return [
		parseInt(value.slice(0, 2), 16),
		parseInt(value.slice(2, 4), 16),
		parseInt(value.slice(4, 6), 16),
	];
}

/** Normalise user input to #rrggbb, or null when invalid. */
export function normalizeHex(input) {
	const parsed = hexToRgb(input);
	return parsed ? rgbToHex(parsed) : null;
}

/** HSL (h 0..360, s/l 0..1) → [r, g, b] 0..255. */
export function hslToRgb(h, s, l) {
	const hp = (((h % 360) + 360) % 360) / 60;
	const c = (1 - Math.abs(2 * l - 1)) * s;
	const x = c * (1 - Math.abs((hp % 2) - 1));
	let r = 0, g = 0, b = 0;

	if (hp < 1) { r = c; g = x; }
	else if (hp < 2) { r = x; g = c; }
	else if (hp < 3) { g = c; b = x; }
	else if (hp < 4) { g = x; b = c; }
	else if (hp < 5) { r = x; b = c; }
	else { r = c; b = x; }

	const m = l - c / 2;
	return [(r + m) * 255, (g + m) * 255, (b + m) * 255];
}

/** RGB (0..255) → HSL (h 0..360, s/l 0..1). Gray colors report hue 0. */
export function rgbToHsl(r, g, b) {
	const rn = r / 255;
	const gn = g / 255;
	const bn = b / 255;
	const max = Math.max(rn, gn, bn);
	const min = Math.min(rn, gn, bn);
	const l = (max + min) / 2;
	const d = max - min;
	if (d < 1e-12) return [0, 0, l];

	const s = d / (1 - Math.abs(2 * l - 1));
	let h;
	if (max === rn) h = ((gn - bn) / d) % 6;
	else if (max === gn) h = (bn - rn) / d + 2;
	else h = (rn - gn) / d + 4;
	return [(h * 60 + 360) % 360, s, l];
}

/** HSL (h 0..360, s/l 0..1) → #rrggbb lowercase. */
export function hslToHex(h, s, l) {
	return rgbToHex(hslToRgb(h, s, l));
}

/**
 * Interpolate two RGB colors (0..255) at position x (0..1).
 * With correctLightness the target lightness is interpolated linearly in HCL
 * and the RGB result is shifted to match — exactly like the original interp.js.
 * Returns unclamped floats; callers should clamp before display.
 */
export function interpolate(a, b, x, correctLightness) {
	const p = [
		a[0] * (1 - x) + b[0] * x,
		a[1] * (1 - x) + b[1] * x,
		a[2] * (1 - x) + b[2] * x,
	];

	if (correctLightness) {
		const a2 = hcl(a[0], a[1], a[2]);
		const b2 = hcl(b[0], b[1], b[2]);
		const p2 = hcl(p[0], p[1], p[2]);

		const targetLight = a2[2] * (1 - x) + b2[2] * x;
		const lightDiff = targetLight - p2[2];

		p[0] += lightDiff * 255;
		p[1] += lightDiff * 255;
		p[2] += lightDiff * 255;
	}

	return p;
}

/**
 * Interpolate two RGB colors (0..255) linearly in HSL. Hue takes the shorter
 * way around the wheel. A color with no hue of its own (gray, black or white)
 * borrows the other color's hue so the blend does not sweep through the wheel.
 * Returns unclamped floats like `interpolate`.
 */
export function interpolateHsl(a, b, x) {
	const [h1, s1, l1] = rgbToHsl(a[0], a[1], a[2]);
	const [h2, s2, l2] = rgbToHsl(b[0], b[1], b[2]);
	const hueless = (s, l) => s < 1e-9 || l < 1e-9 || l > 1 - 1e-9;
	const start = hueless(s1, l1) ? (hueless(s2, l2) ? 0 : h2) : h1;
	const end = hueless(s2, l2) ? start : h2;
	const delta = ((end - start + 540) % 360) - 180;
	return hslToRgb(start + delta * x, s1 + (s2 - s1) * x, l1 + (l2 - l1) * x);
}

// ── Blend modes (from mult.js) ──────────────────────────────────────────────
// Each per-channel function receives the base channel b and the blend color
// channel m, both 0..1. Results are clamped by applyBlend.

// W3C compositing corner cases: burn(b, 0) keeps a full base channel at 1,
// and dodge(b, 1) keeps an empty base channel at 0.
const colorBurn = (b, m) => (m === 0 ? (b === 1 ? 1 : 0) : 1 - Math.min(1, (1 - b) / m));
const colorDodge = (b, m) => (m === 1 ? (b === 0 ? 0 : 1) : Math.min(1, b / (1 - m)));

export const BLEND_MODES = [
	{
		name: 'Multiply',
		desc: 'Darkens: multiplies each base channel by the blend color.',
		fn: (b, m) => b * m,
	},
	{
		name: 'Screen',
		desc: 'Lightens: inverts, multiplies, and inverts again.',
		fn: (b, m) => 1 - (1 - b) * (1 - m),
	},
	{
		name: 'Overlay',
		desc: 'Multiplies darks and screens lights for punchy contrast.',
		fn: (b, m) => (b < 0.5 ? 2 * b * m : 1 - (1 - 2 * (b - 0.5)) * (1 - m)),
	},
	{
		name: 'Color burn',
		desc: 'Darkens the base by dividing by the inverted blend color.',
		fn: colorBurn,
	},
	{
		name: 'Linear burn',
		desc: 'Darkens by adding base and blend, then subtracting white.',
		fn: (b, m) => b + m - 1,
	},
	{
		name: 'Color dodge',
		desc: 'Brightens the base by dividing by the inverted blend color.',
		fn: colorDodge,
	},
	{
		name: 'Linear dodge',
		desc: 'Adds base and blend values — a vivid additive mix.',
		fn: (b, m) => b + m,
	},
	{
		name: 'Lighten',
		desc: 'Keeps whichever channel is brighter.',
		fn: (b, m) => Math.max(b, m),
	},
	{
		name: 'Darken',
		desc: 'Keeps whichever channel is darker.',
		fn: (b, m) => Math.min(b, m),
	},
	{
		name: 'Hard light',
		desc: 'Like overlay, with the blend color as the source.',
		fn: (b, m) => (m > 0.5 ? 1 - (1 - b) * (1 - 2 * (m - 0.5)) : 2 * b * m),
	},
	{
		name: 'Soft light',
		desc: 'A gentler, diffuse version of hard light.',
		fn: (b, m) => (m > 0.5 ? 1 - (1 - b) * (1 - (m - 0.5)) : b * (m + 0.5)),
	},
	{
		name: 'Vivid light',
		desc: 'Burns darks and dodges lights based on the blend color.',
		fn: (b, m) => (m > 0.5 ? colorDodge(b, 2 * m - 1) : colorBurn(b, 2 * m)),
	},
];

const BLEND_FNS = new Map(BLEND_MODES.map((mode) => [mode.name, mode]));

/** Look up a blend mode by name. Falls back to the first mode (Multiply). */
export function getBlendMode(name) {
	return BLEND_FNS.get(name) || BLEND_MODES[0];
}

/**
 * Blend a base RGB with a blend color, both 0..1 per channel.
 * `mode` may be a mode object from BLEND_MODES or a mode name.
 * Returns clamped [r, g, b] in 0..1, written into `out` when provided.
 */
export function applyBlend(mode, base, blend, out) {
	const resolved = typeof mode === 'string' ? getBlendMode(mode) : mode;
	const fn = resolved.fn;
	const target = out || [0, 0, 0];
	target[0] = clamp01(fn(base[0], blend[0]));
	target[1] = clamp01(fn(base[1], blend[1]));
	target[2] = clamp01(fn(base[2], blend[2]));
	return target;
}
