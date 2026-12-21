// Ideal color-solid geometry, built around the RGB cube's gray diagonal.
//
// Every point is expressed in raw RGB cube coordinates (0..1, centered on
// 0.5 when written to geometry), so the cube scene's world rotation stands the
// shapes upright with black at the bottom and white at the top. A slice at
// level v is a ring around the diagonal with a per-angle radius:
//
//   cube  → the actual intersection of the cube with the plane sum = 3v
//   hsi   → a cone up to i = 1/3, a cylinder to i = 2/3, then a cone to white
//           (the cube's slice is a triangle, a hexagon, then a triangle again)
//   hsv   → a cone widening from black to white
//   hsl   → a double cone pinched at both black and white
//
// Pure math only (no Three.js) so it can run under Node's test runner.

import { TAU, clamp01, hcl, hslToRgb, srgbToLinear } from './color.js';

/** Radius shared by the ideal solids, between the cube slice's inscribed and circumscribed radii. */
export const SOLID_RADIUS = 0.66;

// Orthonormal basis for the plane perpendicular to the gray diagonal (1, 1, 1).
const E1 = [1 / Math.SQRT2, -1 / Math.SQRT2, 0];
const E2 = [1 / Math.sqrt(6), 1 / Math.sqrt(6), -2 / Math.sqrt(6)];

// Display angle of pure red in the horizontal basis; θ = 30° + 120°·hue turns.
const HUE_OFFSET = Math.PI / 6;

/** Unit direction in the slice plane at angle theta (counter-clockwise from E1). */
export function direction(theta, out = [0, 0, 0]) {
	const c = Math.cos(theta);
	const s = Math.sin(theta);
	out[0] = c * E1[0] + s * E2[0];
	out[1] = c * E1[1] + s * E2[1];
	out[2] = c * E1[2] + s * E2[2];
	return out;
}

/** Hue in degrees (0..360) at slice-plane angle theta. */
export function hueAt(theta) {
	const deg = ((theta - HUE_OFFSET) * 180) / Math.PI;
	return ((deg % 360) + 360) % 360;
}

/**
 * Distance from the slice center (v, v, v) to the RGB cube boundary along
 * unit direction dir (which must be perpendicular to the gray diagonal).
 */
export function cubeRadius(v, dir) {
	let t = Infinity;
	for (let i = 0; i < 3; i++) {
		const d = dir[i];
		if (d > 1e-12) t = Math.min(t, (1 - v) / d);
		else if (d < -1e-12) t = Math.min(t, v / -d);
	}
	return t === Infinity ? 0 : Math.max(0, t);
}

/** Slice-plane angle for a hue in degrees (pure red hue 0 sits at 30°). */
export function hueToAngle(hueDeg) {
	return HUE_OFFSET + (hueDeg * Math.PI) / 180;
}

/**
 * True angle (degrees, counter-clockwise from red when looking down the gray
 * diagonal from white) of a hexagonal HSV/HSL hue. Every color of a hue, at any
 * saturation and level, projects along this one direction, because it is a mix
 * of gray and the pure hue. Primaries and secondaries sit at multiples of 60°;
 * in between, the pure hue runs along a straight hexagon edge, so its angle is
 * not proportional to the hue.
 */
export function geometricHueAngle(hueDeg) {
	const h = ((hueDeg % 360) + 360) % 360;
	const sector = Math.min(5, Math.floor(h / 60));
	const t = h / 60 - sector;
	// Along the chord between two hexagon corners 60° apart (equal radii).
	const alpha = Math.atan2(t * Math.sin(Math.PI / 3), 1 - t + t * Math.cos(Math.PI / 3));
	return sector * 60 + (alpha * 180) / Math.PI;
}

/** Inverse of geometricHueAngle: hexagonal hue (degrees) at a true angle. */
export function hueAtGeometricAngle(angleDeg) {
	const a = ((angleDeg % 360) + 360) % 360;
	const sector = Math.min(5, Math.floor(a / 60));
	const alpha = ((a - sector * 60) * Math.PI) / 180;
	const t = Math.sin(alpha) / (Math.sin(alpha) + Math.sin(Math.PI / 3 - alpha));
	return sector * 60 + t * 60;
}

/**
 * Angle (degrees, counter-clockwise from red) at which the horizontal picker
 * draws a hue so it matches the stage seen from above. Raw HSV/HSL cube slices
 * need the true geometric angle; HSI hue already is that angle, and the ideal
 * solids are built with angle proportional to hue.
 */
export function pickerAngle(shape, space, hueDeg) {
	const h = ((hueDeg % 360) + 360) % 360;
	return shape === 'cube' && space !== 'hsi' ? geometricHueAngle(h) : h;
}

/** Inverse of pickerAngle: the hue drawn at a picker angle. */
export function pickerHue(shape, space, angleDeg) {
	const a = ((angleDeg % 360) + 360) % 360;
	return shape === 'cube' && space !== 'hsi' ? hueAtGeometricAngle(a) : a;
}

/** RGB (0..255) at the boundary of a shape's slice at one hue. */
function boundarySample(shape, level, hueDeg, space) {
	if (shape === 'cube') {
		if (space === 'hsi') {
			const dir = direction(hueToAngle(hueDeg));
			const radius = cubeRadius(level, dir);
			return { radius, rgb: cubeRgb(level, radius, dir) };
		}
		// HSV / HSL raw slices fold cube faces around the gray diagonal. Their
		// face-on projection is polar: radial fraction is saturation, angle is
		// hue, and the boundary is the fully saturated color projected onto the
		// plane perpendicular to the diagonal.
		const rgb = solidRgb(space, 1, level, hueDeg);
		const mean = (rgb[0] + rgb[1] + rgb[2]) / 765;
		const dr = rgb[0] / 255 - mean;
		const dg = rgb[1] / 255 - mean;
		const db = rgb[2] / 255 - mean;
		return { radius: Math.hypot(dr, dg, db), rgb };
	}
	return {
		radius: solidRadius(shape, level),
		rgb: solidRgb(shape, 1, level, hueDeg),
	};
}

/**
 * Boundary radius and color of the picker slice at `level` and `hueDeg`.
 * Shape is `'cube'` (raw RGB slice for `space`) or an ideal shape name.
 */
export function sliceBoundary(shape, level, hueDeg, space = 'hsi') {
	const lv = clamp01(level);
	return boundarySample(shape, lv, ((hueDeg % 360) + 360) % 360, space);
}

/**
 * Color at saturation (radial fraction 0..1) on the picker slice. For a raw
 * cube slice this is the actual RGB color at that point; for an ideal shape it
 * is the ideal solid's color.
 */
export function sliceColor(shape, saturation, level, hueDeg, space = 'hsi') {
	const lv = clamp01(level);
	const s = clamp01(saturation);
	const gray = lv * 255;
	const { rgb } = boundarySample(shape, lv, ((hueDeg % 360) + 360) % 360, space);
	return [
		gray + (rgb[0] - gray) * s,
		gray + (rgb[1] - gray) * s,
		gray + (rgb[2] - gray) * s,
	];
}

/** Radius of the ideal solid for `space` at level v in 0..1. */
export function solidRadius(space, v) {
	if (space === 'hsv') return SOLID_RADIUS * v;
	if (space === 'hsi') return SOLID_RADIUS * Math.min(1, 3 * v, 3 * (1 - v));
	if (space === 'hsl') return SOLID_RADIUS * (1 - Math.abs(2 * v - 1));
	return SOLID_RADIUS;
}

// Proper HSV → RGB via HSL, so s = 0 stays a gray ramp (white at v = 1) rather
// than collapsing to 50% gray.
function hsvToRgb(hue, saturation, value) {
	const l = value * (1 - saturation / 2);
	const s = l <= 0 || l >= 1 ? 0 : (value - l) / Math.min(l, 1 - l);
	return hslToRgb(hue, clamp01(s), l);
}

/** RGB (0..255) for a point on the ideal solid at saturation, level and hue. */
export function solidRgb(space, saturation, level, hue) {
	if (space === 'hsv') return hsvToRgb(hue, clamp01(saturation), level);
	return hslToRgb(hue, clamp01(saturation), level);
}

/** RGB (0..255) at the boundary of the RGB cube slice, for a centered level and direction. */
export function cubeRgb(level, radius, dir) {
	return [
		clamp01(level + radius * dir[0]) * 255,
		clamp01(level + radius * dir[1]) * 255,
		clamp01(level + radius * dir[2]) * 255,
	];
}

/**
 * Where a corner of the RGB cube (each channel 0 or 1) sits on a shape, in raw
 * cube coordinates. On the cube it stays put; on an ideal solid it goes to that
 * color's own (hue, level) spot on the rim: red at v = 1 on the HSV cone's lip,
 * at the equator of the HSL bicone, one third of the way up the HSI solid.
 * Black and white sit on the axis.
 */
export function cornerPosition(shape, corner) {
	if (shape === 'cube') return corner.slice();
	const [r, g, b] = corner;
	const max = Math.max(r, g, b);
	const min = Math.min(r, g, b);
	const level = shape === 'hsv' ? max : shape === 'hsl' ? (max + min) / 2 : (r + g + b) / 3;
	if (max === min) return [level, level, level];
	const hueDeg = hcl(r * 255, g * 255, b * 255)[0] * 360;
	const dir = direction(hueToAngle(hueDeg));
	const radius = solidRadius(shape, level);
	return [level + radius * dir[0], level + radius * dir[1], level + radius * dir[2]];
}

/** Boundary point of a shape at a level: its direction, radius and RGB. */
export function shapePolar(shape, level, theta) {
	const dir = direction(theta);
	if (shape === 'cube') {
		const radius = cubeRadius(level, dir);
		return { dir, radius, rgb: cubeRgb(level, radius, dir) };
	}
	return {
		dir,
		radius: solidRadius(shape, level),
		rgb: solidRgb(shape, 1, level, hueAt(theta)),
	};
}

/** Color at the center of a shape's level cut (on the gray diagonal). */
export function shapeCenterRgb(shape, level) {
	if (shape === 'cube') {
		const gray = level * 255;
		return [gray, gray, gray];
	}
	return solidRgb(shape, 0, level, 0);
}

/**
 * Build the full surface grid for one shape ('cube' | 'hsi' | 'hsv' | 'hsl').
 * Rows run bottom-center → lateral rings (v = 0..1) → top-center so flat caps
 * close automatically while pinched shapes simply collapse at the ends.
 * Positions are centered RGB coords; colors are linear for Three.js.
 */
export function buildShapeGrid(shape, { around = 96, segments = 40, cubeSpace = null } = {}) {
	// With cubeSpace 'hsv' the cube's rows follow HSV's own value (max channel)
	// instead of the gray-diagonal level, so row v pairs with the cone's row v:
	// the three black faces run up the sides and the three white faces are the
	// top cap, which a morph lifts flat while the white corner stays put.
	const hsvCube = shape === 'cube' && cubeSpace === 'hsv';
	const rows = segments + 3;
	const count = rows * around;
	const positions = new Float32Array(count * 3);
	const colors = new Float32Array(count * 3);

	for (let r = 0; r < rows; r++) {
		const isBottom = r === 0;
		const isTop = r === rows - 1;
		const level = isBottom ? 0 : isTop ? 1 : (r - 1) / segments;
		const isCenter = isBottom || isTop;

		for (let u = 0; u < around; u++) {
			const i = (r * around + u) * 3;
			let raw;
			let rgb;

			if (hsvCube && !isCenter) {
				rgb = solidRgb('hsv', 1, level, hueAt((u / around) * TAU));
				raw = [rgb[0] / 255, rgb[1] / 255, rgb[2] / 255];
			} else if (isCenter) {
				raw = [level, level, level];
				rgb = shapeCenterRgb(shape, level);
			} else {
				const polar = shapePolar(shape, level, (u / around) * TAU);
				raw = [
					level + polar.radius * polar.dir[0],
					level + polar.radius * polar.dir[1],
					level + polar.radius * polar.dir[2],
				];
				rgb = polar.rgb;
			}

			positions[i] = raw[0] - 0.5;
			positions[i + 1] = raw[1] - 0.5;
			positions[i + 2] = raw[2] - 0.5;
			colors[i] = srgbToLinear(clamp01(rgb[0] / 255));
			colors[i + 1] = srgbToLinear(clamp01(rgb[1] / 255));
			colors[i + 2] = srgbToLinear(clamp01(rgb[2] / 255));
		}
	}

	return { positions, colors, around, rows };
}

/** Triangle indices for a shape grid (counter-clockwise quads, double-sided material). */
export function gridIndex(rows, around) {
	const indices = new Uint16Array((rows - 1) * around * 6);
	let k = 0;
	for (let r = 0; r < rows - 1; r++) {
		for (let u = 0; u < around; u++) {
			const next = (u + 1) % around;
			const a = r * around + u;
			const b = r * around + next;
			const c = (r + 1) * around + u;
			const d = (r + 1) * around + next;
			indices[k++] = a;
			indices[k++] = c;
			indices[k++] = b;
			indices[k++] = b;
			indices[k++] = c;
			indices[k++] = d;
		}
	}
	return indices;
}

/** Blend two same-sized shape grids into the given position/color buffers. */
export function blendGrids(a, b, t, positions, colors) {
	const inv = 1 - t;
	for (let i = 0; i < positions.length; i++) {
		positions[i] = a.positions[i] * inv + b.positions[i] * t;
		colors[i] = a.colors[i] * inv + b.colors[i] * t;
	}
}
