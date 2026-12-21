import test from 'node:test';
import assert from 'node:assert/strict';
import { TAU } from '../js/color.js';
import {
	SOLID_RADIUS,
	direction,
	hueAt,
	cubeRadius,
	solidRadius,
	solidRgb,
	sliceBoundary,
	sliceColor,
	shapePolar,
	shapeCenterRgb,
	buildShapeGrid,
	cornerPosition,
	gridIndex,
	blendGrids,
	hueToAngle,
	geometricHueAngle,
	hueAtGeometricAngle,
	pickerAngle,
	pickerHue,
} from '../js/ideal-shapes.js';

const close = (actual, expected, eps = 1e-9) => {
	assert.ok(Math.abs(actual - expected) <= eps, `expected ${actual} to be within ${eps} of ${expected}`);
};

const closeArray = (actual, expected, eps = 1e-9) => {
	assert.equal(actual.length, expected.length);
	for (let i = 0; i < expected.length; i++) close(actual[i], expected[i], eps);
};

test('direction lies in the plane perpendicular to the gray diagonal and has unit length', () => {
	for (const theta of [0, Math.PI / 6, Math.PI / 2, 2.3, Math.PI, 5.1]) {
		const dir = direction(theta);
		close(dir[0] + dir[1] + dir[2], 0, 1e-12);
		close(Math.hypot(dir[0], dir[1], dir[2]), 1, 1e-12);
	}
	closeArray(direction(0), [1 / Math.SQRT2, -1 / Math.SQRT2, 0]);
	closeArray(direction(Math.PI / 2), [1 / Math.sqrt(6), 1 / Math.sqrt(6), -2 / Math.sqrt(6)]);
});

test('hueAt maps the plane angle so pure red sits at 30 degrees', () => {
	close(hueAt(Math.PI / 6), 0);
	close(hueAt(Math.PI / 6 + TAU / 3), 120);
	close(hueAt(Math.PI / 6 - TAU / 12), 330);
	close(hueAt(Math.PI / 6 + TAU), 0);
});

test('cubeRadius collapses to zero at black and white and matches the cube slice in between', () => {
	const redAngle = Math.PI / 6;
	for (const v of [0, 1]) {
		close(cubeRadius(v, direction(redAngle)), 0);
	}
	// At i = 1/3 the slice is the triangle through pure red, green and blue.
	const radius = cubeRadius(1 / 3, direction(redAngle));
	close(radius, Math.sqrt(2 / 3));

	const red = shapePolar('cube', 1 / 3, redAngle);
	closeArray(red.rgb, [255, 0, 0], 1e-9);

	// At i = 0.5 the slice is a regular hexagon: circumradius √2/2, inradius √(3/8).
	close(cubeRadius(0.5, direction(0)), Math.SQRT1_2);
	close(cubeRadius(0.5, direction(redAngle)), Math.sqrt(3 / 8));
});

test('solidRadius defines the HSI cone-cylinder-cone, HSV cone and HSL bicone profiles', () => {
	close(solidRadius('hsi', 0), 0);
	close(solidRadius('hsi', 1 / 6), SOLID_RADIUS * 0.5);
	close(solidRadius('hsi', 1 / 3), SOLID_RADIUS);
	close(solidRadius('hsi', 0.5), SOLID_RADIUS);
	close(solidRadius('hsi', 2 / 3), SOLID_RADIUS);
	close(solidRadius('hsi', 5 / 6), SOLID_RADIUS * 0.5);
	close(solidRadius('hsi', 1), 0);

	close(solidRadius('hsv', 0), 0);
	close(solidRadius('hsv', 0.5), SOLID_RADIUS * 0.5);
	close(solidRadius('hsv', 1), SOLID_RADIUS);

	for (const v of [0, 0.25, 0.5, 0.75, 1]) {
		close(solidRadius('hsl', v), solidRadius('hsl', 1 - v));
	}
	close(solidRadius('hsl', 0), 0);
	close(solidRadius('hsl', 0.5), SOLID_RADIUS);
	close(solidRadius('hsl', 1), 0);
});

test('solidRgb maps HSL and HSV solids to the expected colors', () => {
	closeArray(solidRgb('hsl', 1, 0.5, 0), [255, 0, 0]);
	closeArray(solidRgb('hsl', 1, 0.5, 120), [0, 255, 0]);
	closeArray(solidRgb('hsl', 0, 0.25, 0), [63.75, 63.75, 63.75]);
	closeArray(solidRgb('hsi', 1, 0, 0), [0, 0, 0]);
	closeArray(solidRgb('hsi', 1, 1, 0), [255, 255, 255]);

	// HSV keeps saturation 0 as white at full value (not 50% gray).
	closeArray(solidRgb('hsv', 0, 1, 200), [255, 255, 255]);
	closeArray(solidRgb('hsv', 1, 1, 120), [0, 255, 0]);
	closeArray(solidRgb('hsv', 1, 0.5, 0), [127.5, 0, 0]);
	closeArray(solidRgb('hsv', 0, 0, 0), [0, 0, 0]);
	closeArray(solidRgb('hsv', 0.5, 1, 0), [255, 127.5, 127.5]);
	// HSV(120°, 0.5, 0.5) → RGB (63.75, 127.5, 63.75).
	closeArray(solidRgb('hsv', 0.5, 0.5, 120), [63.75, 127.5, 63.75]);
});

test('shapeCenterRgb stays on the gray diagonal', () => {
	closeArray(shapeCenterRgb('cube', 0.5), [127.5, 127.5, 127.5]);
	closeArray(shapeCenterRgb('hsl', 0.5), [127.5, 127.5, 127.5]);
	closeArray(shapeCenterRgb('hsl', 0), [0, 0, 0]);
	closeArray(shapeCenterRgb('hsv', 1), [255, 255, 255]);
});

test('sliceColor returns the gray axis at zero saturation and raw cube colors at the rim', () => {
	for (const space of ['hsi', 'hsv', 'hsl']) {
		closeArray(sliceColor('cube', 0, 0.5, 137, space), [127.5, 127.5, 127.5]);
	}
	closeArray(sliceColor('cube', 1, 1 / 3, 0, 'hsi'), [255, 0, 0]);
	closeArray(sliceColor('cube', 0.5, 1 / 3, 0, 'hsi'), [170, 42.5, 42.5]);
	closeArray(sliceColor('cube', 1, 0.5, 180, 'hsi'), [0, 191.25, 191.25]);

	closeArray(sliceColor('cube', 1, 0.5, 0, 'hsv'), [127.5, 0, 0]);
	closeArray(sliceColor('cube', 0.5, 0.5, 0, 'hsv'), [127.5, 63.75, 63.75]);
	closeArray(sliceColor('cube', 1, 1, 120, 'hsv'), [0, 255, 0]);

	closeArray(sliceColor('cube', 1, 0.5, 180, 'hsl'), [0, 255, 255]);
	closeArray(sliceColor('cube', 1, 0.25, 0, 'hsl'), [127.5, 0, 0]);
});

test('sliceColor returns ideal solid colors matching their formulas', () => {
	closeArray(sliceColor('hsi', 1, 0.5, 0), [255, 0, 0]);
	closeArray(sliceColor('hsi', 0.5, 0.5, 180), [63.75, 191.25, 191.25]);
	closeArray(sliceColor('hsv', 1, 0.5, 120), [0, 127.5, 0]);
	closeArray(sliceColor('hsv', 0, 1, 45), [255, 255, 255]);
	closeArray(sliceColor('hsl', 1, 0.5, 240), [0, 0, 255]);
	closeArray(sliceColor('hsl', 1, 0, 0), [0, 0, 0]);
});

test('sliceBoundary projects raw HSV and HSL folded slices and sizes ideal solids', () => {
	// Raw HSI is the planar cube cut; hue 0 at i = 1/2 hits (1, .25, .25).
	const hsi = sliceBoundary('cube', 0.5, 0, 'hsi');
	close(hsi.radius, Math.sqrt(0.375));
	closeArray(hsi.rgb, [255, 63.75, 63.75]);

	// Raw HSV folds the cube faces: at v = 1/2 the red rim is half as wide as
	// at full value, and the projected vector has length √(1/6).
	const hsv = sliceBoundary('cube', 0.5, 0, 'hsv');
	close(hsv.radius, Math.sqrt(1 / 6));
	closeArray(hsv.rgb, [127.5, 0, 0]);
	const hsvFull = sliceBoundary('cube', 1, 0, 'hsv');
	close(hsvFull.radius, Math.sqrt(2 / 3));

	// Raw HSL peaks at l = 1/2 and collapses at both ends.
	close(sliceBoundary('cube', 0.5, 180, 'hsl').radius, Math.sqrt(2 / 3));
	close(sliceBoundary('cube', 0.25, 180, 'hsl').radius, Math.sqrt(2 / 3) * 0.5);
	close(sliceBoundary('cube', 0, 0, 'hsl').radius, 0);
	close(sliceBoundary('cube', 1, 0, 'hsl').radius, 0);

	// Ideal solids: linear cone, bicone, and HSI's cone-cylinder-cone.
	close(sliceBoundary('hsi', 0.25, 0).radius, SOLID_RADIUS * 0.75);
	close(sliceBoundary('hsv', 0.25, 0).radius, SOLID_RADIUS * 0.25);
	close(sliceBoundary('hsl', 0.25, 0).radius, SOLID_RADIUS * 0.5);
	close(sliceBoundary('hsl', 0.75, 0).radius, SOLID_RADIUS * 0.5);
});

test('slice sampling wraps hue and clamps level and saturation', () => {
	const a = sliceBoundary('cube', 0.5, 30, 'hsv');
	const b = sliceBoundary('cube', 0.5, 390, 'hsv');
	const c = sliceBoundary('cube', 0.5, -330, 'hsv');
	assert.deepEqual(a, b);
	assert.deepEqual(a, c);
	closeArray(sliceColor('cube', 0.6, 0.5, 10, 'hsv'), [127.5, 63.75, 51]);
	closeArray(sliceColor('cube', 2, 0.5, 10, 'hsv'), [127.5, 21.25, 0]);
	closeArray(sliceColor('cube', -1, 0.5, 10, 'hsv'), [127.5, 127.5, 127.5]);
	closeArray(sliceColor('cube', 1, 2, 10, 'hsv'), [255, 42.5, 0]);
	closeArray(sliceColor('hsl', 1, 0.5, 0), [255, 0, 0]);
});

test('buildShapeGrid produces a capped grid of the expected dimensions', () => {
	const grid = buildShapeGrid('hsv', { around: 8, segments: 4 });
	assert.equal(grid.rows, 7);
	assert.equal(grid.positions.length, 7 * 8 * 3);
	assert.equal(grid.colors.length, 7 * 8 * 3);

	const vertex = (r, u) => {
		const i = (r * 8 + u) * 3;
		return Array.from(grid.positions.subarray(i, i + 3));
	};

	// Bottom/top center rows sit on the black and white cube corners.
	for (let u = 0; u < 8; u++) {
		closeArray(vertex(0, u), [-0.5, -0.5, -0.5]);
		closeArray(vertex(6, u), [0.5, 0.5, 0.5]);
	}

	// Lateral rings follow the cone profile: radius R·v around the level center.
	const dir0 = direction(0);
	for (const [r, v] of [[1, 0], [2, 0.25], [3, 0.5], [4, 0.75], [5, 1]]) {
		const radius = SOLID_RADIUS * v;
		const actual = vertex(r, 0);
		const expected = [
			v - 0.5 + radius * dir0[0],
			v - 0.5 + radius * dir0[1],
			v - 0.5 + radius * dir0[2],
		];
		closeArray(actual, expected, 1e-6);
	}
});

test('buildShapeGrid collapses the cube radius at the corners and matches cube boundary colors', () => {
	const grid = buildShapeGrid('cube', { around: 12, segments: 6 });
	// Row 3 is v = 1/3; u = 1 is 30°, where the slice hits pure red.
	const r = 3;
	const u = 1;
	const i = (r * 12 + u) * 3;
	assert.deepEqual(Array.from(grid.positions.subarray(i, i + 3)), [0.5, -0.5, -0.5]);
	close(grid.colors[i], 1, 1e-9);
	close(grid.colors[i + 1], 0, 1e-9);
	close(grid.colors[i + 2], 0, 1e-9);

	// At v = 0 and v = 1 every lateral point is the black or white cube corner.
	for (const row of [1, 7]) {
		const expected = row === 1 ? -0.5 : 0.5;
		const j = (row * 12 + 5) * 3;
		closeArray(Array.from(grid.positions.subarray(j, j + 3)), [expected, expected, expected], 1e-6);
	}
});

test('HSI and HSL grids match their profiles at the level ring', () => {
	for (const shape of ['hsi', 'hsl']) {
		const grid = buildShapeGrid(shape, { around: 8, segments: 4 });
		const dir0 = direction(0);
		// v = 0.5 is lateral row 3; both solids are widest there.
		const i = (3 * 8) * 3;
		const radius = SOLID_RADIUS;
		closeArray(
			Array.from(grid.positions.subarray(i, i + 3)),
			[radius * dir0[0], radius * dir0[1], radius * dir0[2]],
			1e-6
		);

		// v = 1/4 (row 2) is 3/4 radius for HSI and half for HSL.
		const j = (2 * 8) * 3;
		const expectedRadius = SOLID_RADIUS * (shape === 'hsi' ? 0.75 : 0.5);
		closeArray(
			Array.from(grid.positions.subarray(j, j + 3)),
			[-0.25 + expectedRadius * dir0[0], -0.25 + expectedRadius * dir0[1], -0.25 + expectedRadius * dir0[2]],
			1e-6
		);
	}
});

test('gridIndex covers every quad with valid vertex indices', () => {
	const rows = 5;
	const around = 8;
	const index = gridIndex(rows, around);
	assert.equal(index.length, (rows - 1) * around * 6);
	const max = rows * around - 1;
	let seenMax = false;
	for (const value of index) {
		assert.ok(Number.isInteger(value) && value >= 0 && value <= max, `bad index ${value}`);
		if (value === max) seenMax = true;
	}
	assert.ok(seenMax);
	assert.equal(index.length / 6, (rows - 1) * around);
});

test('blendGrids interpolates positions and colors linearly', () => {
	const a = { positions: new Float32Array([0, 2, 4]), colors: new Float32Array([1, 0, 0]) };
	const b = { positions: new Float32Array([2, 4, 8]), colors: new Float32Array([0, 1, 0]) };
	const positions = new Float32Array(3);
	const colors = new Float32Array(3);

	blendGrids(a, b, 0, positions, colors);
	closeArray(Array.from(positions), [0, 2, 4]);
	closeArray(Array.from(colors), [1, 0, 0]);

	blendGrids(a, b, 1, positions, colors);
	closeArray(Array.from(positions), [2, 4, 8]);
	closeArray(Array.from(colors), [0, 1, 0]);

	blendGrids(a, b, 0.25, positions, colors);
	closeArray(Array.from(positions), [0.5, 2.5, 5]);
	closeArray(Array.from(colors), [0.75, 0.25, 0]);
});

test('cornerPosition keeps cube corners, and places ideal corners on their rim', () => {
	assert.deepEqual(cornerPosition('cube', [1, 0, 1]), [1, 0, 1]);
	// black and white sit on the axis for every shape
	for (const shape of ['hsi', 'hsv', 'hsl']) {
		assert.deepEqual(cornerPosition(shape, [0, 0, 0]), [0, 0, 0]);
		assert.deepEqual(cornerPosition(shape, [1, 1, 1]), [1, 1, 1]);
	}
	// every ideal corner of a pure color lies on the solid's boundary at its own level
	const levelOf = { hsv: (c) => Math.max(...c), hsl: (c) => (Math.max(...c) + Math.min(...c)) / 2, hsi: (c) => (c[0] + c[1] + c[2]) / 3 };
	for (const shape of ['hsi', 'hsv', 'hsl']) {
		for (const corner of [[1, 0, 0], [1, 1, 0], [0, 1, 0], [0, 1, 1], [0, 0, 1], [1, 0, 1]]) {
			const level = levelOf[shape](corner);
			const p = cornerPosition(shape, corner);
			const offset = Math.hypot(p[0] - level, p[1] - level, p[2] - level);
			assert.ok(Math.abs(offset - solidRadius(shape, level)) < 1e-9, `${shape} ${corner}`);
		}
	}
});

// ── Horizontal picker vs the stage seen from above ──────────────────────────
// Looking down the gray diagonal from white, angles in the (E1, E2) basis of
// `direction` run counter-clockwise (E1 × E2 points at white). The picker must
// draw every color at the same polar position as its 3D point, up to a fixed
// rotation, with angles also counter-clockwise.

const dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const E1 = direction(0);
const E2 = direction(Math.PI / 2);
const wrapDeg = (d) => ((((d + 180) % 360) + 360) % 360) - 180;

/** True top-down polar position (radius, degrees from red, counter-clockwise) of an RGB point. */
function topView(rgb, level) {
	const c = rgb.map((x) => x / 255 - level);
	const x = dot3(c, E1);
	const y = dot3(c, E2);
	const red = (hueToAngle(0) * 180) / Math.PI;
	return { radius: Math.hypot(x, y), angle: (Math.atan2(y, x) * 180) / Math.PI - red };
}

test('the slice basis turns counter-clockwise seen from white', () => {
	const cross = [
		E1[1] * E2[2] - E1[2] * E2[1],
		E1[2] * E2[0] - E1[0] * E2[2],
		E1[0] * E2[1] - E1[1] * E2[0],
	];
	closeArray(cross, [1, 1, 1].map((v) => v / Math.sqrt(3)));
});

test('geometricHueAngle is the projected angle of the pure hue and inverts cleanly', () => {
	for (let h = 0; h < 360; h += 7.5) {
		const pure = solidRgb('hsl', 1, 0.5, h);
		const view = topView(pure, 0.5);
		close(wrapDeg(geometricHueAngle(h) - view.angle), 0, 1e-9);
		close(wrapDeg(hueAtGeometricAngle(geometricHueAngle(h)) - h), 0, 1e-9);
	}
	for (const h of [0, 30, 60, 90, 180, 270]) close(geometricHueAngle(h), h, 1e-9);
	assert.ok(Math.abs(geometricHueAngle(15) - 15) > 1);
});

test('horizontal picker matches the top view in every space, raw and ideal', () => {
	for (const mode of ['cube', 'ideal']) {
		for (const space of ['hsi', 'hsv', 'hsl']) {
			const shape = mode === 'cube' ? 'cube' : space;
			for (const level of [0.1, 0.3, 0.5, 0.7, 0.9]) {
				for (let h = 0; h < 360; h += 5) {
					close(wrapDeg(pickerHue(shape, space, pickerAngle(shape, space, h)) - h), 0, 1e-9);
					for (const s of [0.4, 1]) {
						const radius = sliceBoundary(shape, level, h, space).radius * s;
						const angle = pickerAngle(shape, space, h);
						let truth;
						if (mode === 'cube') {
							// Raw slices: the color is its own position in the cube.
							truth = topView(sliceColor(shape, s, level, h, space), level);
						} else {
							// Ideal solids put hue h at direction(hueToAngle(h)).
							const dir = direction(hueToAngle(h));
							const pos = dir.map((d) => (level + d * solidRadius(space, level) * s) * 255);
							truth = topView(pos, level);
						}
						close(radius, truth.radius, 1e-9);
						if (truth.radius > 1e-9) close(wrapDeg(angle - truth.angle), 0, 1e-7);
					}
				}
			}
		}
	}
});
