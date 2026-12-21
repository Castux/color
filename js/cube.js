import * as THREE from 'three';
import { TAU, clamp, clamp01, srgbToLinear, hslToRgb, rgbToHex } from './color.js';
import {
	buildShapeGrid,
	blendGrids,
	gridIndex,
	shapePolar,
	cornerPosition,
	sliceBoundary,
	sliceColor,
	pickerAngle,
	pickerHue,
	direction,
	hueToAngle,
} from './ideal-shapes.js';
import { bindRadiogroup, copyText } from './ui.js';
import { supportsWebGL } from './webgl.js';

const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

const HUE_TRACK = 'linear-gradient(90deg, hsl(0 100% 55%), hsl(45 100% 55%), hsl(90 100% 50%), hsl(150 100% 45%), hsl(200 100% 52%), hsl(250 100% 60%), hsl(300 100% 55%), hsl(340 100% 58%), hsl(360 100% 55%))';

const CUBE_LINE_OPACITY = 0.9;
const HUE_OPACITY = 0.42;
const MORPH_MS = 850;
const SHAPE_AROUND = 96;
const SHAPE_SEGMENTS = 42; // multiple of 3 so the HSI kinks at 1/3 and 2/3 land on rows
const RING_AROUND = 144;

// Picker viewports (world units). Horizontal is centered on the gray axis;
// vertical puts the gray axis near the left edge with black at the bottom and
// white at the top. Both fit a full cube slice with a little margin.
const HORIZ_HALF = 0.92;
const VERT_X_MIN = -0.15;
const VERT_Y_MAX = 1.06;
const VERT_SPAN = 1.12;
// A raw cube hue slice is the same triangle (black, white, pure hue) in every
// space; only the ideal shapes are deformed. The picker draws it with its true
// proportions: the black-white diagonal (length sqrt(3)) fills the unit level
// axis and distances from the axis are divided by sqrt(3) to match.
const CUBE_VERT_SCALE = 1 / Math.sqrt(3);

function verticalRadius(shape, level, hueDeg, space) {
	if (shape === 'cube') return sliceBoundary('cube', level, hueDeg, 'hsi').radius * CUBE_VERT_SCALE;
	return sliceBoundary(shape, level, hueDeg, space).radius;
}

// Picker angles for the horizontal slice outline: an even sweep plus the raw
// slice's corners (in HSI their angles move with the level), so the polyline
// never cuts a corner.
const SLICE_E1 = direction(0);
const SLICE_E2 = direction(Math.PI / 2);
const RED_ANGLE = (hueToAngle(0) * 180) / Math.PI;

function horizontalOutlineAngles(shape, space, level) {
	const angles = [];
	for (let i = 0; i <= 180; i++) angles.push((i / 180) * 360);
	if (shape === 'cube') {
		for (const corner of SPACES[space].slice(level).corners) {
			const c = [corner[0] - level, corner[1] - level, corner[2] - level];
			const x = c[0] * SLICE_E1[0] + c[1] * SLICE_E1[1] + c[2] * SLICE_E1[2];
			const y = c[0] * SLICE_E2[0] + c[1] * SLICE_E2[1] + c[2] * SLICE_E2[2];
			if (Math.hypot(x, y) < 1e-9) continue;
			angles.push(((((Math.atan2(y, x) * 180) / Math.PI - RED_ANGLE) % 360) + 360) % 360);
		}
	}
	return angles.sort((a, b) => a - b);
}

// Levels for the vertical slice outline: an even sweep plus every corner, so
// the polyline passes exactly through the triangle tip and the trapezoid's
// shoulders instead of cutting across them.
function verticalOutlineLevels(shape, hueDeg, space) {
	const levels = [];
	for (let i = 0; i <= 64; i++) levels.push(i / 64);
	if (shape === 'cube') {
		// The raw slice is a triangle whose tip is the hue's most saturated
		// color; its radius rises then falls, so find the peak by ternary search.
		let lo = 0;
		let hi = 1;
		for (let i = 0; i < 60; i++) {
			const a = lo + (hi - lo) / 3;
			const b = hi - (hi - lo) / 3;
			if (verticalRadius(shape, a, hueDeg, space) < verticalRadius(shape, b, hueDeg, space)) lo = a;
			else hi = b;
		}
		levels.push((lo + hi) / 2);
	} else {
		// Ideal profiles bend at 1/3 and 2/3 (HSI) or 1/2 (HSL).
		levels.push(1 / 3, 1 / 2, 2 / 3);
	}
	return levels.sort((x, y) => x - y);
}

// Picker point [radius, height] of a (level, saturation) pair in the vertical
// view. In a raw cube the height is the position along the gray diagonal.
function verticalPoint(shape, level, sat, hueDeg, space) {
	if (shape !== 'cube') return [sliceBoundary(shape, level, hueDeg, space).radius * sat, level];
	const rgb = sliceColor('cube', sat, level, hueDeg, space).map((c) => c / 255);
	const mean = (rgb[0] + rgb[1] + rgb[2]) / 3;
	const dist = Math.hypot(rgb[0] - mean, rgb[1] - mean, rgb[2] - mean);
	return [dist * CUBE_VERT_SCALE, mean];
}

// Inverse of verticalPoint: the space's own level and saturation of the raw
// cube color under a picker point (height m, horizontal distance x).
function verticalPick(shape, m, x, hueDeg, space) {
	if (shape !== 'cube') {
		const boundary = sliceBoundary(shape, m, hueDeg, space).radius;
		return { level: m, saturation: boundary > 1e-9 ? clamp01(Math.max(0, x) / boundary) : 0 };
	}
	const boundary = sliceBoundary('cube', m, hueDeg, 'hsi').radius * CUBE_VERT_SCALE;
	const t = boundary > 1e-9 ? clamp01(Math.max(0, x) / boundary) : 0;
	if (space === 'hsi') return { level: m, saturation: t };
	const rgb = sliceColor('cube', t, m, hueDeg, 'hsi').map((c) => c / 255);
	const max = Math.max(...rgb);
	const min = Math.min(...rgb);
	if (space === 'hsv') return { level: max, saturation: max > 1e-9 ? (max - min) / max : 0 };
	const l = (max + min) / 2;
	const chroma = 1 - Math.abs(2 * l - 1);
	return { level: l, saturation: chroma > 1e-9 ? clamp01((max - min) / chroma) : 0 };
}
const HUE_STEPS = 720;
const MAX_LAYER_CACHE = 6;

// ── Raw cube slices (from colorcube.js) ─────────────────────────────────────
// Each returns a center and boundary corners in raw 0..1 RGB cube coordinates.

function intensitySlice(level) {
	const center = [level, level, level];
	let corners;
	if (level < 1 / 3) {
		corners = [
			[3 * level, 0, 0],
			[0, 3 * level, 0],
			[0, 0, 3 * level],
		];
	} else if (level < 2 / 3) {
		corners = [
			[0, 1, 3 * level - 1],
			[0, 3 * level - 1, 1],
			[3 * level - 1, 0, 1],
			[1, 0, 3 * level - 1],
			[1, 3 * level - 1, 0],
			[3 * level - 1, 1, 0],
		];
	} else {
		corners = [
			[3 * level - 2, 1, 1],
			[1, 3 * level - 2, 1],
			[1, 1, 3 * level - 2],
		];
	}
	return { center, corners };
}

function luminositySlice(level) {
	const center = [level, level, level];
	let corners;
	if (level < 0.5) {
		corners = [
			[2 * level, 0, 0],
			[2 * level, 2 * level, 0],
			[0, 2 * level, 0],
			[0, 2 * level, 2 * level],
			[0, 0, 2 * level],
			[2 * level, 0, 2 * level],
		];
	} else {
		corners = [
			[2 * level - 1, 1, 1],
			[2 * level - 1, 2 * level - 1, 1],
			[1, 2 * level - 1, 1],
			[1, 2 * level - 1, 2 * level - 1],
			[1, 1, 2 * level - 1],
			[2 * level - 1, 1, 2 * level - 1],
		];
	}
	return { center, corners };
}

function valueSlice(level) {
	const center = [level, level, level];
	const corners = [
		[level, 0, 0],
		[level, level, 0],
		[0, level, 0],
		[0, level, level],
		[0, 0, level],
		[level, 0, level],
	];
	return { center, corners };
}

const SPACES = {
	hsi: {
		name: 'HSI',
		axis: 'Intensity',
		symbol: 'i',
		formula: 'r + g + b = 3i',
		slice: intensitySlice,
		// Most saturated color of the hue at each intensity, as on the cube slice.
		track: (_hueHex, hueDeg) => {
			const stops = [];
			for (let k = 0; k <= 12; k++) {
				const i = k / 12;
				const hex = rgbToHex(sliceBoundary('cube', i, hueDeg, 'hsi').rgb.map(Math.round));
				stops.push(`${hex} ${((i * 100).toFixed(1))}%`);
			}
			return `linear-gradient(90deg, ${stops.join(', ')})`;
		},
		ideal: { solid: 'Cone-cylinder-cone' },
	},
	hsv: {
		name: 'HSV',
		axis: 'Value',
		symbol: 'v',
		formula: 'max(r, g, b) = v',
		slice: valueSlice,
		track: (hueHex) => `linear-gradient(90deg, #050508 0%, ${hueHex} 100%)`,
		ideal: { solid: 'Cone' },
	},
	hsl: {
		name: 'HSL',
		axis: 'Lightness',
		symbol: 'l',
		formula: '(max + min) / 2 = l',
		slice: luminositySlice,
		track: (hueHex) => `linear-gradient(90deg, #050508 0%, ${hueHex} 50%, #ffffff 100%)`,
		ideal: { solid: 'Bicone' },
	},
};

// ── 3D stage geometry helpers ────────────────────────────────────────────────

// Every cube slice is a triangle fan around its center with at most six
// boundary corners (18 vertices). The mesh is allocated once at that size and
// rewritten in place whenever the sliders move.
const MAX_CORNERS = 6;
const MAX_VERTICES = MAX_CORNERS * 3;

function createFanMesh(material) {
	const geometry = new THREE.BufferGeometry();
	const position = new THREE.BufferAttribute(new Float32Array(MAX_VERTICES * 3), 3);
	const color = new THREE.BufferAttribute(new Float32Array(MAX_VERTICES * 3), 3);
	position.setUsage(THREE.DynamicDrawUsage);
	color.setUsage(THREE.DynamicDrawUsage);
	geometry.setAttribute('position', position);
	geometry.setAttribute('color', color);
	geometry.setDrawRange(0, 0);
	const mesh = new THREE.Mesh(geometry, material);
	mesh.frustumCulled = false;
	return mesh;
}

function writeFan(mesh, center, corners, linearCenter, linearCorners) {
	const position = mesh.geometry.getAttribute('position');
	const color = mesh.geometry.getAttribute('color');
	const n = corners.length;
	let v = 0;
	const write = (pt, col) => {
		position.setXYZ(v, pt[0] - 0.5, pt[1] - 0.5, pt[2] - 0.5);
		color.setXYZ(v, col[0], col[1], col[2]);
		v++;
	};

	for (let i = 0; i < n; i++) {
		const j = (i + 1) % n;
		write(center, linearCenter);
		write(corners[i], linearCorners[i]);
		write(corners[j], linearCorners[j]);
	}

	position.needsUpdate = true;
	color.needsUpdate = true;
	mesh.geometry.setDrawRange(0, n * 3);
}

function createShapeMesh(grid) {
	const geometry = new THREE.BufferGeometry();
	const position = new THREE.BufferAttribute(new Float32Array(grid.positions.length), 3);
	const color = new THREE.BufferAttribute(new Float32Array(grid.colors.length), 3);
	position.setUsage(THREE.DynamicDrawUsage);
	color.setUsage(THREE.DynamicDrawUsage);
	geometry.setIndex(new THREE.BufferAttribute(gridIndex(grid.rows, grid.around), 1));
	geometry.setAttribute('position', position);
	geometry.setAttribute('color', color);
	const material = new THREE.MeshBasicMaterial({
		vertexColors: true,
		side: THREE.DoubleSide,
		transparent: true,
		depthWrite: true,
	});
	const mesh = new THREE.Mesh(geometry, material);
	mesh.frustumCulled = false;
	mesh.renderOrder = 1;
	return mesh;
}

function createRingMesh(around) {
	const geometry = new THREE.BufferGeometry();
	const position = new THREE.BufferAttribute(new Float32Array(around * 3), 3);
	position.setUsage(THREE.DynamicDrawUsage);
	geometry.setAttribute('position', position);
	const material = new THREE.LineBasicMaterial({
		color: 0x2b2140,
		transparent: true,
		opacity: 0,
		depthWrite: false,
	});
	const ring = new THREE.LineLoop(geometry, material);
	ring.frustumCulled = false;
	ring.renderOrder = 2;
	return ring;
}

// Corner dot: an ink ring around a white disc, tinted by the vertex color, so
// the white corner still reads on a white stage.
function makeCornerTexture() {
	const canvas = document.createElement('canvas');
	canvas.width = canvas.height = 64;
	const ctx = canvas.getContext('2d');
	ctx.fillStyle = '#2b2140';
	ctx.beginPath();
	ctx.arc(32, 32, 29, 0, TAU);
	ctx.fill();
	ctx.fillStyle = '#ffffff';
	ctx.beginPath();
	ctx.arc(32, 32, 22, 0, TAU);
	ctx.fill();
	const texture = new THREE.CanvasTexture(canvas);
	texture.colorSpace = THREE.SRGBColorSpace;
	return texture;
}

/**
 * The cube's wireframe: a soft ink underlay (so near-white edges stay visible
 * on the white stage) and the colored edges. Each child keeps its full opacity
 * in userData so the morph can fade the group.
 */
function makeCubeLines() {
	const box = new THREE.BoxGeometry(1, 1, 1);
	const edges = new THREE.EdgesGeometry(box);
	box.dispose();

	const position = edges.getAttribute('position');
	const colors = new Float32Array(position.count * 3);
	for (let i = 0; i < position.count; i++) {
		colors[i * 3] = srgbToLinear(clamp01(position.getX(i) + 0.5));
		colors[i * 3 + 1] = srgbToLinear(clamp01(position.getY(i) + 0.5));
		colors[i * 3 + 2] = srgbToLinear(clamp01(position.getZ(i) + 0.5));
	}
	edges.setAttribute('color', new THREE.BufferAttribute(colors, 3));

	const group = new THREE.Group();
	const add = (object, baseOpacity) => {
		object.userData.baseOpacity = baseOpacity;
		object.material.opacity = baseOpacity;
		group.add(object);
	};

	add(
		new THREE.LineSegments(
			edges,
			new THREE.LineBasicMaterial({ color: 0x2b2140, transparent: true, depthWrite: false })
		),
		0.3
	);
	add(
		new THREE.LineSegments(
			edges,
			new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false })
		),
		CUBE_LINE_OPACITY
	);

	return group;
}

/** The 8 cube corners, in the order used for their dots. */
const CORNERS = [];
for (let x = 0; x <= 1; x++) for (let y = 0; y <= 1; y++) for (let z = 0; z <= 1; z++) CORNERS.push([x, y, z]);

/** A dot at each cube corner; the morph repositions them (see writeCorners). */
function makeCornerDots() {
	const colors = [];
	for (const [x, y, z] of CORNERS) colors.push(srgbToLinear(x), srgbToLinear(y), srgbToLinear(z));
	const geometry = new THREE.BufferGeometry();
	const position = new THREE.BufferAttribute(new Float32Array(CORNERS.length * 3), 3);
	position.setUsage(THREE.DynamicDrawUsage);
	geometry.setAttribute('position', position);
	geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
	const dots = new THREE.Points(
		geometry,
		new THREE.PointsMaterial({
			size: 13,
			sizeAttenuation: false,
			map: makeCornerTexture(),
			vertexColors: true,
			transparent: true,
			// Always on top: the dots sit on the solid's surface, where the depth
			// test would clip them in half or hide the far ones.
			depthTest: false,
			depthWrite: false,
			alphaTest: 0.05,
		})
	);
	dots.frustumCulled = false;
	dots.renderOrder = 3;
	return dots;
}

function hueSrgb(hue) {
	const [r, g, b] = hslToRgb(hue * 360, 1, 0.5);
	return [r / 255, g / 255, b / 255];
}

function toLinear(c) {
	return [srgbToLinear(clamp01(c[0])), srgbToLinear(clamp01(c[1])), srgbToLinear(clamp01(c[2]))];
}

function updateSliceMesh(mesh, spaceKey, level) {
	const { center, corners } = SPACES[spaceKey].slice(level);
	writeFan(mesh, center, corners, toLinear(center), corners.map(toLinear));
}

function updateHueMesh(mesh, hue) {
	const pure = hueSrgb(hue);
	writeFan(mesh, [0, 0, 0], [pure, [1, 1, 1]], [0, 0, 0], [pure.map(srgbToLinear), [1, 1, 1]]);
}

function createScene(canvas) {
	const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
	renderer.setClearColor(0x000000, 0);
	const scene = new THREE.Scene();
	const world = new THREE.Group();
	scene.add(world);

	const lines = makeCubeLines();
	world.add(lines);
	const corners = makeCornerDots();
	world.add(corners);

	const sliceMesh = createFanMesh(new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, transparent: true }));
	world.add(sliceMesh);

	const hueMesh = createFanMesh(
		new THREE.MeshBasicMaterial({
			vertexColors: true,
			side: THREE.DoubleSide,
			transparent: true,
			opacity: HUE_OPACITY,
			depthWrite: false,
		})
	);
	world.add(hueMesh);

	const camera = new THREE.PerspectiveCamera(36, 1, 0.1, 50);
	// Stand the cube on its gray diagonal so lightness runs vertically.
	world.quaternion.setFromUnitVectors(new THREE.Vector3(1, 1, 1).normalize(), new THREE.Vector3(0, 1, 0));

	return { renderer, scene, camera, world, sliceMesh, hueMesh, lines, corners };
}

export function initCube() {
	if (!supportsWebGL()) throw new Error('WebGL is not available');

	const hueSlider = document.getElementById('cube-hue');
	const levelSlider = document.getElementById('cube-level');
	const satSlider = document.getElementById('cube-sat');
	const satOut = document.getElementById('cube-sat-out');
	const hueOut = document.getElementById('cube-hue-out');
	const levelOut = document.getElementById('cube-level-out');
	const levelLabel = document.getElementById('cube-level-label');
	const levelFormula = document.getElementById('cube-level-formula');
	const hueSwatch = document.getElementById('cube-hue-swatch');
	const hueHexEl = document.getElementById('cube-hue-hex');
	const centerSwatch = document.getElementById('cube-center-swatch');
	const centerValue = document.getElementById('cube-center-value');
	const spaceChip = document.getElementById('cube-space-chip');
	const levelChip = document.getElementById('cube-level-chip');
	const rotateToggle = document.getElementById('cube-rotate-toggle');
	const spaceSeg = document.getElementById('space-seg');
	const spaceButtons = Array.from(spaceSeg.querySelectorAll('[data-space]'));
	const modeSeg = document.getElementById('cube-mode');
	const modeButtons = Array.from(modeSeg.querySelectorAll('[data-mode]'));

	const stageCanvas = document.getElementById('cube-canvas');
	const stage = document.getElementById('cube-stage');

	const pickerHCanvas = document.getElementById('picker-h-canvas');
	const pickerVCanvas = document.getElementById('picker-v-canvas');
	const pickerSubtitle = document.getElementById('picker-subtitle');
	const pickerHLabel = document.getElementById('picker-h-label');
	const pickerVLabel = document.getElementById('picker-v-label');
	const pickerSwatch = document.getElementById('picker-swatch');
	const pickerHex = document.getElementById('picker-hex');
	const pickerRgb = document.getElementById('picker-rgb');
	const pickerMeta = document.getElementById('picker-meta');

	const main = createScene(stageCanvas);

	const grids = new Map();
	function getGrid(shape) {
		// The raw cube's rows follow HSV value when the space is HSV, so its
		// morph to the cone lifts the white faces flat instead of sliding rows.
		const cubeSpace = shape === 'cube' && state.space === 'hsv' ? 'hsv' : null;
		const key = cubeSpace ? 'cube-hsv' : shape;
		if (!grids.has(key)) {
			grids.set(key, buildShapeGrid(shape, { around: SHAPE_AROUND, segments: SHAPE_SEGMENTS, cubeSpace }));
		}
		return grids.get(key);
	}

	const state = {
		space: 'hsi',
		hue: 180 / 360,
		saturation: 1,
		level: 0.5,
		autoRotate: !reducedMotion.matches,
		mode: 'cube',
	};

	const shapeMesh = createShapeMesh(getGrid('cube'));
	main.world.add(shapeMesh);
	const ringMesh = createRingMesh(RING_AROUND);
	main.world.add(ringMesh);

	// The 3D stage is always a blend of shape morph.a and morph.b at morph.t.
	// Settled states keep a === b and t === 1; a cube↔ideal toggle or a space
	// change while ideal starts a new pair and animates t toward 1 (0 reverses).
	const morph = {
		a: 'cube',
		b: 'cube',
		t: 1,
		fromT: 1,
		targetT: 1,
		start: 0,
		animating: false,
	};

	const view = { theta: 0.72, elev: 0.36, distance: 3.45 };
	const defaults = { theta: 0.72, elev: 0.36 };

	let mainActive = false;
	let visible = true;
	let dragging = false;
	let dirty = true;
	let raf = 0;
	let lastTime = 0;
	let lastX = 0;
	let lastY = 0;

	hueSlider.style.setProperty('--track', HUE_TRACK);
	bindRadiogroup(spaceSeg);
	bindRadiogroup(modeSeg);

	// ── Morph helpers ────────────────────────────────────────────────────────

	function targetShape() {
		return state.mode === 'ideal' ? state.space : 'cube';
	}

	function cubeWeight() {
		const wa = morph.a === 'cube' ? 1 : 0;
		const wb = morph.b === 'cube' ? 1 : 0;
		return wa * (1 - morph.t) + wb * morph.t;
	}

	function writeShape() {
		const position = shapeMesh.geometry.getAttribute('position');
		const color = shapeMesh.geometry.getAttribute('color');
		blendGrids(getGrid(morph.a), getGrid(morph.b), morph.t, position.array, color.array);
		position.needsUpdate = true;
		color.needsUpdate = true;
	}

	// Corner dots follow the same morph as the surface: each rides from its
	// place on shape a to its place on shape b.
	function writeCorners() {
		const position = main.corners.geometry.getAttribute('position');
		const t = morph.t;
		CORNERS.forEach((corner, i) => {
			const a = cornerPosition(morph.a, corner);
			const b = cornerPosition(morph.b, corner);
			for (let k = 0; k < 3; k++) position.array[i * 3 + k] = a[k] * (1 - t) + b[k] * t - 0.5;
		});
		position.needsUpdate = true;
	}

	function writeRing() {
		const position = ringMesh.geometry.getAttribute('position');
		const level = state.level;
		const inv = 1 - morph.t;
		for (let u = 0; u < RING_AROUND; u++) {
			const theta = (u / RING_AROUND) * TAU;
			const pa = shapePolar(morph.a, level, theta);
			const pb = shapePolar(morph.b, level, theta);
			const radius = pa.radius * inv + pb.radius * morph.t + 0.006;
			const dir = pa.dir;
			position.setXYZ(
				u,
				level + radius * dir[0] - 0.5,
				level + radius * dir[1] - 0.5,
				level + radius * dir[2] - 0.5
			);
		}
		position.needsUpdate = true;
	}

	function applyMorphVisuals() {
		const cw = cubeWeight();
		const hasCube = cw > 0.004;
		const hasSolid = cw < 0.996;

		writeCorners();
		main.lines.visible = hasCube;
		for (const line of main.lines.children) line.material.opacity = line.userData.baseOpacity * cw;

		main.sliceMesh.visible = hasCube;
		main.sliceMesh.material.opacity = cw;
		main.sliceMesh.material.depthWrite = cw > 0.5;

		main.hueMesh.visible = hasCube;
		main.hueMesh.material.opacity = HUE_OPACITY * cw;

		shapeMesh.visible = hasSolid;
		shapeMesh.material.opacity = hasSolid ? clamp01((1 - cw) / 0.2) : 0;
		if (hasSolid) writeShape();

		ringMesh.visible = hasSolid;
		ringMesh.material.opacity = hasSolid ? clamp01(1 - cw) : 0;
		if (hasSolid) writeRing();
	}

	function settleMorph() {
		if (morph.targetT === 1) {
			morph.a = morph.b;
			morph.t = 1;
		} else {
			morph.b = morph.a;
			morph.t = 1;
		}
		morph.fromT = 1;
		morph.targetT = 1;
		morph.animating = false;
	}

	function animateT(target) {
		if (!morph.animating && target === morph.t) return;
		if (reducedMotion.matches || target === morph.t) {
			morph.fromT = morph.t;
			morph.targetT = target;
			settleMorph();
			applyMorphVisuals();
			paintPickers();
			invalidate();
			return;
		}
		morph.fromT = morph.t;
		morph.targetT = target;
		morph.start = performance.now();
		morph.animating = true;
		dirty = true;
		scheduleFrame();
	}

	function transitionTo(shape) {
		if (morph.animating) {
			if (shape === morph.a) {
				animateT(0);
				return;
			}
			if (shape === morph.b) {
				animateT(1);
				return;
			}
			morph.t = morph.targetT;
			settleMorph();
			applyMorphVisuals();
		}
		const current = morph.b;
		if (shape === current) return;
		morph.a = current;
		morph.b = shape;
		morph.t = 0;
		morph.fromT = 0;
		morph.targetT = 1;
		morph.animating = false;
		applyMorphVisuals();
		paintPickers();
		animateT(1);
	}

	// ── 2D slice pickers ─────────────────────────────────────────────────────
	// Both pickers are rasterised from the same slice math the stage uses:
	//   horizontal → level cut viewed down the gray diagonal (hue = angle,
	//                saturation = radial fraction)
	//   vertical   → constant-hue slice (level on the vertical axis, saturation
	//                outward from the gray axis)
	// Raw cube slices show the actual cube colors; ideal mode shows the ideal
	// solid's colors. During a morph the two shapes cross-fade.

	let pickerSize = 0;
	let pickerScale = 1;
	let pickerSamples = null;
	const layerCache = { h: new Map(), v: new Map() };

	function buildPickerSamples(size) {
		const n = size * size;
		const radii = new Float32Array(n);
		const hues = new Float32Array(n);
		let p = 0;
		for (let y = 0; y < size; y++) {
			const v = ((y + 0.5) / size * 2 - 1) * HORIZ_HALF;
			for (let x = 0; x < size; x++, p++) {
				const u = ((x + 0.5) / size * 2 - 1) * HORIZ_HALF;
				radii[p] = Math.hypot(u, v);
				// Counter-clockwise from the top, as the stage looks from above.
				let turn = Math.atan2(-u, -v) / TAU;
				if (turn < 0) turn += 1;
				hues[p] = turn;
			}
		}
		pickerSamples = { radii, hues };
	}

	function currentLayers() {
		if (!morph.animating) return [{ shape: morph.b, alpha: 1 }];
		return [
			{ shape: morph.a, alpha: 1 - morph.t },
			{ shape: morph.b, alpha: morph.t },
		].filter((layer) => layer.alpha > 0.002);
	}

	function makeLayerCanvas() {
		const canvas = document.createElement('canvas');
		canvas.width = pickerSize;
		canvas.height = pickerSize;
		return canvas;
	}

	function renderHorizontalLayer(shape, space, level, hueDeg) {
		const size = pickerSize;
		const canvas = makeLayerCanvas();
		const ctx = canvas.getContext('2d');
		const image = ctx.createImageData(size, size);
		const data = image.data;
		const lv = clamp01(level);
		const gray = lv * 255;
		const radii = new Float32Array(HUE_STEPS);
		const colors = new Float32Array(HUE_STEPS * 3);
		let maxRadius = 0;
		// Boundary lookup by picker angle (0.5° steps): each pixel only needs angle → s.
		for (let i = 0; i < HUE_STEPS; i++) {
			const boundary = sliceBoundary(shape, lv, pickerHue(shape, space, (i / HUE_STEPS) * 360), space);
			radii[i] = boundary.radius;
			colors[i * 3] = boundary.rgb[0];
			colors[i * 3 + 1] = boundary.rgb[1];
			colors[i * 3 + 2] = boundary.rgb[2];
			if (boundary.radius > maxRadius) maxRadius = boundary.radius;
		}
		// For a raw cube slice the boundary color is the hue's actual RGB, and
		// mixing it with the gray center reproduces the color at every point.
		const pxPerWorld = size / (2 * HORIZ_HALF);
		const n = size * size;
		const { radii: pixelRadii, hues } = pickerSamples;
		for (let p = 0; p < n; p++) {
			const r = pixelRadii[p];
			if (r > maxRadius + 0.6 / pxPerWorld) continue;
			const h = hues[p] * HUE_STEPS;
			const i0 = Math.floor(h) % HUE_STEPS;
			const i1 = (i0 + 1) % HUE_STEPS;
			const f = h - Math.floor(h);
			const rad = radii[i0] + (radii[i1] - radii[i0]) * f;
			const edge = (rad - r) * pxPerWorld;
			if (edge < -0.5) continue;
			const alpha = edge >= 0.5 ? 255 : Math.round(clamp01(edge + 0.5) * 255);
			if (alpha <= 0) continue;
			const s = rad > 1e-9 ? Math.min(1, r / rad) : 0;
			const o = p * 4;
			for (let c = 0; c < 3; c++) {
				const base = i0 * 3 + c;
				const next = i1 * 3 + c;
				const boundaryChannel = colors[base] + (colors[next] - colors[base]) * f;
				data[o + c] = gray + (boundaryChannel - gray) * s;
			}
			data[o + 3] = alpha;
		}
		ctx.putImageData(image, 0, 0);
		return canvas;
	}

	function renderVerticalLayer(shape, space, hueDeg) {
		const size = pickerSize;
		const canvas = makeLayerCanvas();
		const ctx = canvas.getContext('2d');
		const image = ctx.createImageData(size, size);
		const data = image.data;
		const pxPerWorld = size / VERT_SPAN;
		for (let y = 0; y < size; y++) {
			const level = VERT_Y_MAX - ((y + 0.5) / size) * VERT_SPAN;
			// Soft row coverage where the solid ends at level 0 (black) and 1 (white).
			const edgeY = Math.min((1 - level) * pxPerWorld, level * pxPerWorld);
			if (edgeY < -0.5) continue;
			const alphaY = clamp01(edgeY + 0.5);
			if (alphaY <= 0) continue;
			const lv = clamp01(level);
			const boundary = sliceBoundary(shape, lv, hueDeg, shape === 'cube' ? 'hsi' : space);
			const rad = verticalRadius(shape, lv, hueDeg, space);
			if (rad <= 1e-9) continue;
			const gray = lv * 255;
			const br = boundary.rgb;
			for (let x = 0; x < size; x++) {
				const worldX = VERT_X_MIN + ((x + 0.5) / size) * VERT_SPAN;
				const edgeR = (rad - worldX) * pxPerWorld;
				if (edgeR < -0.5) break;
				const edgeL = worldX * pxPerWorld;
				if (edgeL < -0.5) continue;
				const alpha = Math.round(clamp01(Math.min(edgeR + 0.5, edgeL + 0.5)) * alphaY * 255);
				if (alpha <= 0) continue;
				const s = Math.min(1, Math.max(0, worldX / rad));
				const o = (y * size + x) * 4;
				data[o] = gray + (br[0] - gray) * s;
				data[o + 1] = gray + (br[1] - gray) * s;
				data[o + 2] = gray + (br[2] - gray) * s;
				data[o + 3] = alpha;
			}
		}
		ctx.putImageData(image, 0, 0);
		return canvas;
	}

	function getLayerCanvas(viewKey, key, render) {
		const cache = layerCache[viewKey];
		const hit = cache.get(key);
		if (hit) {
			cache.delete(key);
			cache.set(key, hit);
			return hit;
		}
		const canvas = render();
		cache.set(key, canvas);
		if (cache.size > MAX_LAYER_CACHE) cache.delete(cache.keys().next().value);
		return canvas;
	}

	/** Pixel for a radius at a picker angle (degrees, counter-clockwise from the top). */
	function horizontalToPixel(radius, angleDeg) {
		const rad = (angleDeg * Math.PI) / 180;
		const u = -radius * Math.sin(rad);
		const v = -radius * Math.cos(rad);
		return [
			(u + HORIZ_HALF) / (2 * HORIZ_HALF) * pickerSize,
			(v + HORIZ_HALF) / (2 * HORIZ_HALF) * pickerSize,
		];
	}

	function verticalToPixel(radius, level) {
		return [
			(radius - VERT_X_MIN) / VERT_SPAN * pickerSize,
			(VERT_Y_MAX - level) / VERT_SPAN * pickerSize,
		];
	}

	function drawOutline(ctx, viewKey, shape, space) {
		const hueDeg = state.hue * 360;
		ctx.strokeStyle = 'rgba(43, 33, 64, 0.7)';
		ctx.lineWidth = Math.max(2, 2 * pickerScale);
		ctx.beginPath();
		if (viewKey === 'h') {
			horizontalOutlineAngles(shape, space, state.level).forEach((angle, i) => {
				const radius = sliceBoundary(shape, state.level, pickerHue(shape, space, angle), space).radius;
				const [x, y] = horizontalToPixel(radius, angle);
				if (i === 0) ctx.moveTo(x, y);
				else ctx.lineTo(x, y);
			});
			ctx.closePath();
		} else {
			verticalOutlineLevels(shape, hueDeg, space).forEach((level, i) => {
				const radius = verticalRadius(shape, level, hueDeg, space);
				const [x, y] = verticalToPixel(radius, level);
				if (i === 0) ctx.moveTo(x, y);
				else ctx.lineTo(x, y);
			});
			const [axisTopX, axisTopY] = verticalToPixel(0, 1);
			const [axisBottomX, axisBottomY] = verticalToPixel(0, 0);
			ctx.lineTo(axisTopX, axisTopY);
			ctx.lineTo(axisBottomX, axisBottomY);
			ctx.closePath();
		}
		ctx.stroke();
	}

	function drawMarker(ctx, viewKey, shape, space) {
		const hueDeg = state.hue * 360;
		const level = clamp01(state.level);
		const sat = clamp01(state.saturation);
		const [x, y] =
			viewKey === 'h'
				? horizontalToPixel(sliceBoundary(shape, level, hueDeg, space).radius * sat, pickerAngle(shape, space, hueDeg))
				: verticalToPixel(...verticalPoint(shape, level, sat, hueDeg, space));
		const r = 6 * pickerScale;
		ctx.beginPath();
		ctx.arc(x, y, r, 0, TAU);
		ctx.lineWidth = 6 * pickerScale;
		ctx.strokeStyle = '#ffffff';
		ctx.stroke();
		ctx.lineWidth = 3 * pickerScale;
		ctx.strokeStyle = '#2b2140';
		ctx.stroke();
	}

	function paintView(viewKey, canvas, layers) {
		const ctx = canvas.getContext('2d');
		const size = pickerSize;
		ctx.setTransform(1, 0, 0, 1, 0, 0);
		ctx.clearRect(0, 0, size, size);
		const hueDeg = state.hue * 360;
		for (const layer of layers) {
			const shape = layer.shape;
			const space = state.space;
			const layerCanvas =
				viewKey === 'h'
					? getLayerCanvas('h', `h|${shape}|${shape === 'cube' ? space : ''}|${state.level.toFixed(5)}`, () =>
							renderHorizontalLayer(shape, space, state.level)
						)
					: getLayerCanvas('v', `v|${shape}|${shape === 'cube' ? 'hsi' : ''}|${hueDeg.toFixed(2)}`, () =>
							renderVerticalLayer(shape, space, hueDeg)
						);
			ctx.globalAlpha = layer.alpha;
			ctx.drawImage(layerCanvas, 0, 0);
		}
		for (const layer of layers) {
			ctx.globalAlpha = layer.alpha;
			drawOutline(ctx, viewKey, layer.shape, state.space);
			drawMarker(ctx, viewKey, layer.shape, state.space);
		}
		ctx.globalAlpha = 1;
	}

	function paintPickers() {
		if (!pickerSize || !pickerSamples) return;
		const layers = currentLayers();
		paintView('h', pickerHCanvas, layers);
		paintView('v', pickerVCanvas, layers);
	}

	function resizePickers() {
		const cssWidth = pickerHCanvas.clientWidth;
		if (!cssWidth) return;
		const dpr = Math.min(window.devicePixelRatio || 1, 2);
		// Up to 720 px so the slices stay sharp when the picker is swapped to the big panel.
		const size = Math.min(720, Math.max(160, Math.round(cssWidth * dpr)));
		pickerScale = size / cssWidth;
		if (size !== pickerSize) {
			pickerSize = size;
			for (const canvas of [pickerHCanvas, pickerVCanvas]) {
				canvas.width = size;
				canvas.height = size;
			}
			buildPickerSamples(size);
			layerCache.h.clear();
			layerCache.v.clear();
			// Resizing clears the canvases; cached layer bitmaps are size-bound.
		}
		paintPickers();
	}

	function pickedColor() {
		return sliceColor(targetShape(), state.saturation, state.level, state.hue * 360, state.space);
	}

	const pickerReadout = document.getElementById('picker-readout');
	const copyPicked = () => {
		const hex = pickerHex.textContent;
		copyText(hex, `Copied ${hex}`);
	};
	pickerReadout.addEventListener('click', copyPicked);
	pickerReadout.addEventListener('keydown', (event) => {
		if (event.key === 'Enter' || event.key === ' ') {
			event.preventDefault();
			copyPicked();
		}
	});

	function updatePickerReadout() {
		const space = SPACES[state.space];
		const rgb = pickedColor();
		const hex = rgbToHex(rgb).toUpperCase();
		const r = Math.round(clamp(rgb[0], 0, 255));
		const g = Math.round(clamp(rgb[1], 0, 255));
		const b = Math.round(clamp(rgb[2], 0, 255));
		pickerSwatch.style.background = hex;
		pickerHex.textContent = hex;
		pickerRgb.textContent = `rgb(${r}, ${g}, ${b})`;
		pickerMeta.textContent = `H ${Math.round(state.hue * 360)}° · S ${Math.round(state.saturation * 100)}% · ${space.symbol} ${state.level.toFixed(2)}`;
	}

	function syncHueSlider() {
		hueSlider.value = String(Math.round(state.hue * 360));
	}

	function syncLevelSlider() {
		levelSlider.value = String(Math.round(state.level * 1000));
	}

	function pickHorizontal(event) {
		const rect = pickerHCanvas.getBoundingClientRect();
		const nx = clamp((event.clientX - rect.left) / rect.width, 0, 1);
		const ny = clamp((event.clientY - rect.top) / rect.height, 0, 1);
		const u = (nx * 2 - 1) * HORIZ_HALF;
		const v = (ny * 2 - 1) * HORIZ_HALF;
		const r = Math.hypot(u, v);
		const angle = (Math.atan2(-u, -v) * 180) / Math.PI;
		const hueDeg = r < 1e-6 ? state.hue * 360 : pickerHue(targetShape(), state.space, angle);
		const boundary = sliceBoundary(targetShape(), state.level, hueDeg, state.space).radius;
		state.hue = hueDeg / 360;
		state.saturation = boundary > 1e-9 ? clamp01(r / boundary) : 0;
		syncHueSlider();
		applyHue();
		updateUI();
	}

	function pickVertical(event) {
		const rect = pickerVCanvas.getBoundingClientRect();
		const nx = clamp((event.clientX - rect.left) / rect.width, 0, 1);
		const ny = clamp((event.clientY - rect.top) / rect.height, 0, 1);
		const worldX = VERT_X_MIN + nx * VERT_SPAN;
		const height = clamp01(VERT_Y_MAX - ny * VERT_SPAN);
		const picked = verticalPick(targetShape(), height, worldX, state.hue * 360, state.space);
		state.level = picked.level;
		state.saturation = picked.saturation;
		syncLevelSlider();
		applySlice();
		updateUI();
	}

	function bindPickerPointer(canvas, pick) {
		let active = null;
		canvas.addEventListener('pointerdown', (event) => {
			if (event.pointerType === 'mouse' && event.button !== 0) return;
			active = event.pointerId;
			canvas.setPointerCapture?.(event.pointerId);
			canvas.classList.add('is-dragging');
			pick(event);
			event.preventDefault();
		});
		canvas.addEventListener('pointermove', (event) => {
			if (active !== event.pointerId) return;
			pick(event);
		});
		const end = (event) => {
			if (active !== event.pointerId) return;
			active = null;
			canvas.releasePointerCapture?.(event.pointerId);
			canvas.classList.remove('is-dragging');
		};
		canvas.addEventListener('pointerup', end);
		canvas.addEventListener('pointercancel', end);
	}

	function nudgeHorizontal(event) {
		const hueStep = event.shiftKey ? 10 : 1;
		const satStep = event.shiftKey ? 0.1 : 0.02;
		let handled = true;
		if (event.key === 'ArrowLeft') state.hue = (((state.hue * 360 - hueStep) % 360) + 360) % 360 / 360;
		else if (event.key === 'ArrowRight') state.hue = (((state.hue * 360 + hueStep) % 360) + 360) % 360 / 360;
		else if (event.key === 'ArrowUp') state.saturation = clamp01(state.saturation + satStep);
		else if (event.key === 'ArrowDown') state.saturation = clamp01(state.saturation - satStep);
		else handled = false;
		if (!handled) return;
		event.preventDefault();
		syncHueSlider();
		applyHue();
		updateUI();
	}

	function nudgeVertical(event) {
		const levelStep = event.shiftKey ? 0.1 : 0.01;
		const satStep = event.shiftKey ? 0.1 : 0.02;
		let handled = true;
		if (event.key === 'ArrowUp') state.level = clamp01(state.level + levelStep);
		else if (event.key === 'ArrowDown') state.level = clamp01(state.level - levelStep);
		else if (event.key === 'ArrowRight') state.saturation = clamp01(state.saturation + satStep);
		else if (event.key === 'ArrowLeft') state.saturation = clamp01(state.saturation - satStep);
		else handled = false;
		if (!handled) return;
		event.preventDefault();
		syncLevelSlider();
		applySlice();
		updateUI();
	}

	// ── 3D rendering ─────────────────────────────────────────────────────────

	function resizeMain() {
		const width = stage.clientWidth;
		const height = stage.clientHeight;
		if (!width || !height) return;
		main.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
		main.renderer.setSize(width, height, false);
		main.camera.aspect = width / height;
		main.camera.updateProjectionMatrix();
		drawMain();
	}

	function updateMainCamera() {
		const aspect = main.camera.aspect || 1;
		const fit = Math.max(1, 1.0 / aspect);
		const d = view.distance * fit;
		const cosElev = Math.cos(view.elev);
		main.camera.position.set(
			d * cosElev * Math.sin(view.theta),
			d * Math.sin(view.elev),
			d * cosElev * Math.cos(view.theta)
		);
		main.camera.lookAt(0, 0, 0);
	}

	function drawMain() {
		updateMainCamera();
		main.renderer.render(main.scene, main.camera);
		dirty = false;
	}

	// The rAF loop only runs while the cube is active, on screen and either
	// rotating or playing the cube↔solid morph. Other changes render one frame.
	function scheduleFrame() {
		if (raf || !mainActive || !visible) return;
		lastTime = performance.now();
		raf = requestAnimationFrame(tick);
	}

	function tick(now) {
		raf = 0;
		if (!mainActive || !visible) return;
		const dt = Math.min(0.05, (now - lastTime) / 1000);
		lastTime = now;

		if (morph.animating) {
			const k = clamp01((now - morph.start) / MORPH_MS);
			const ease = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
			morph.t = morph.fromT + (morph.targetT - morph.fromT) * ease;
			if (k >= 1) settleMorph();
			applyMorphVisuals();
			paintPickers();
			dirty = true;
		}

		const rotating = state.autoRotate && !dragging;
		if (rotating) {
			view.theta += dt * 0.24;
			dirty = true;
		}
		if (dirty) drawMain();
		if (rotating || morph.animating) scheduleFrame();
	}

	function invalidate() {
		dirty = true;
		scheduleFrame();
	}

	// ── State → UI ───────────────────────────────────────────────────────────

	function applySlice() {
		updateSliceMesh(main.sliceMesh, state.space, state.level);
	}

	function applyHue() {
		updateHueMesh(main.hueMesh, state.hue);
	}

	function syncModeControls() {
		modeButtons.forEach((button) => {
			const active = button.dataset.mode === state.mode;
			button.classList.toggle('is-active', active);
			button.setAttribute('aria-checked', String(active));
		});
	}

	function updateUI() {
		const ideal = state.mode === 'ideal';
		const space = SPACES[state.space];
		const hueDeg = Math.round(state.hue * 360);
		const hueRgb = hslToRgb(hueDeg, 1, 0.5);
		const hueHex = rgbToHex(hueRgb);
		const level = state.level;
		const gray = Math.round(level * 255);
		const solid = space.ideal.solid.toLowerCase();

		hueOut.textContent = `${hueDeg}°`;
		levelOut.textContent = level.toFixed(2);
		satOut.textContent = `${Math.round(state.saturation * 100)}%`;
		satSlider.value = String(Math.round(state.saturation * 1000));
		levelLabel.textContent = space.axis;
		levelFormula.textContent = space.formula;
		hueSwatch.style.background = hueHex;
		hueHexEl.textContent = hueHex.toUpperCase();
		centerSwatch.style.background = `rgb(${gray}, ${gray}, ${gray})`;
		centerValue.textContent = `${gray}·${gray}·${gray}`;

		spaceChip.textContent = ideal ? `${space.name} ${solid}` : `${space.name} · ${space.axis}`;
		levelChip.textContent = `${space.symbol} = ${level.toFixed(2)}`;
		pickerSubtitle.textContent = ideal ? `ideal ${solid}` : 'raw cube slices';
		pickerHLabel.textContent = `${space.symbol} = ${level.toFixed(2)}`;
		pickerVLabel.textContent = `${hueDeg}°`;

		stageCanvas.setAttribute(
			'aria-label',
			ideal
				? `Interactive 3D ideal ${space.name} ${solid} showing the current ${space.axis.toLowerCase()} cut`
				: 'Interactive 3D RGB cube showing the selected color space slice'
		);
		pickerHCanvas.setAttribute(
			'aria-label',
			`${ideal ? `Horizontal level cut through the ideal ${space.name} ${solid}` : `Horizontal level cut through the RGB cube for ${space.name}`}. Click or drag to pick hue and saturation. Arrow keys: left and right change hue, up and down change saturation.`
		);
		pickerVCanvas.setAttribute(
			'aria-label',
			`${ideal ? `Vertical constant-hue slice through the ideal ${space.name} ${solid}` : `Vertical constant-hue triangle through the RGB cube for ${space.name}`}. Click or drag to pick ${space.axis.toLowerCase()} and saturation. Arrow keys: up and down change ${space.axis.toLowerCase()}, left and right change saturation.`
		);
		levelSlider.style.setProperty('--track', space.track(hueHex, hueDeg));
		// Gray at the current level out to the slice boundary color at this hue.
		const satShape = targetShape();
		const satStart = rgbToHex(sliceColor(satShape, 0, level, hueDeg, state.space));
		const satEnd = rgbToHex(sliceColor(satShape, 1, level, hueDeg, state.space));
		satSlider.style.setProperty('--track', `linear-gradient(90deg, ${satStart} 0%, ${satEnd} 100%)`);

		spaceButtons.forEach((button) => {
			const active = button.dataset.space === state.space;
			button.classList.toggle('is-active', active);
			button.setAttribute('aria-checked', String(active));
		});
		syncModeControls();

		applyMorphVisuals();
		paintPickers();
		updatePickerReadout();
		invalidate();
	}

	// ── Events ───────────────────────────────────────────────────────────────

	hueSlider.addEventListener('input', () => {
		state.hue = Number(hueSlider.value) / 360;
		applyHue();
		updateUI();
	});

	levelSlider.addEventListener('input', () => {
		state.level = Number(levelSlider.value) / 1000;
		applySlice();
		updateUI();
	});

	satSlider.addEventListener('input', () => {
		state.saturation = Number(satSlider.value) / 1000;
		updateUI();
	});

	spaceButtons.forEach((button) => {
		button.addEventListener('click', () => {
			if (state.space === button.dataset.space) return;
			state.space = button.dataset.space;
			applySlice();
			if (state.mode === 'ideal' || morph.animating) transitionTo(targetShape());
			updateUI();
		});
	});

	modeButtons.forEach((button) => {
		button.addEventListener('click', () => {
			if (state.mode === button.dataset.mode) return;
			state.mode = button.dataset.mode;
			transitionTo(targetShape());
			updateUI();
		});
	});


	rotateToggle.addEventListener('click', () => {
		state.autoRotate = !state.autoRotate;
		syncRotateToggle();
		if (state.autoRotate) {
			dirty = true;
			scheduleFrame();
		}
	});

	function syncRotateToggle() {
		rotateToggle.setAttribute('aria-pressed', String(state.autoRotate));
		rotateToggle.classList.toggle('is-on', state.autoRotate);
	}

	const onMotionChange = () => {
		state.autoRotate = !reducedMotion.matches;
		syncRotateToggle();
		if (reducedMotion.matches && morph.animating) {
			morph.t = morph.targetT;
			settleMorph();
			applyMorphVisuals();
			paintPickers();
			dirty = true;
		}
		syncModeControls();
		if (state.autoRotate) {
			dirty = true;
			scheduleFrame();
		}
	};
	reducedMotion.addEventListener?.('change', onMotionChange);

	bindPickerPointer(pickerHCanvas, pickHorizontal);
	bindPickerPointer(pickerVCanvas, pickVertical);
	pickerHCanvas.addEventListener('keydown', nudgeHorizontal);
	pickerVCanvas.addEventListener('keydown', nudgeVertical);

	stageCanvas.addEventListener('pointerdown', (event) => {
		if (event.pointerType === 'mouse' && event.button !== 0) return;
		dragging = true;
		lastX = event.clientX;
		lastY = event.clientY;
		stageCanvas.setPointerCapture?.(event.pointerId);
		stageCanvas.classList.add('is-dragging');
		event.preventDefault();
	});

	stageCanvas.addEventListener('pointermove', (event) => {
		if (!dragging) return;
		const dx = event.clientX - lastX;
		const dy = event.clientY - lastY;
		lastX = event.clientX;
		lastY = event.clientY;
		view.theta -= dx * 0.008;
		view.elev = clamp(view.elev + dy * 0.006, -1.25, 1.25);
		invalidate();
	});

	function endDrag(event) {
		if (!dragging) return;
		dragging = false;
		stageCanvas.releasePointerCapture?.(event.pointerId);
		stageCanvas.classList.remove('is-dragging');
		// Resume rotation (or draw the final drag frame) now that dragging ended.
		if (state.autoRotate) scheduleFrame();
		else if (dirty) drawMain();
	}
	stageCanvas.addEventListener('pointerup', endDrag);
	stageCanvas.addEventListener('pointercancel', endDrag);

	stageCanvas.addEventListener('dblclick', () => {
		view.theta = defaults.theta;
		view.elev = defaults.elev;
		invalidate();
	});

	// ── Swap the picker and the cube between the small and the large panel ──
	const layout = stage.closest('.cube-layout');
	const stageCard = stage.closest('.stage-card');
	const pickerCard = pickerHCanvas.closest('.picker-card');
	const swapButtons = Array.from(layout.querySelectorAll('[data-swap]'));
	const SWAP_KEY = 'color-lab:picker-large';

	function applySwap(large) {
		const [bigCol, smallCol] = [stageCard.parentElement, pickerCard.parentElement];
		const swapped = layout.classList.contains('is-swapped');
		if (large !== swapped) {
			// Trade places: each card goes where the other was.
			bigCol.appendChild(pickerCard);
			smallCol.appendChild(stageCard);
			layout.classList.toggle('is-swapped', large);
		}
		const label = large ? 'Make the cube large and the picker small' : 'Make the picker large and the cube small';
		swapButtons.forEach((button) => {
			button.setAttribute('aria-label', label);
			button.setAttribute('aria-pressed', String(large));
		});
	}

	function toggleSwap(event) {
		const large = !layout.classList.contains('is-swapped');
		const button = event.currentTarget;
		const hadFocus = document.activeElement === button;
		const run = () => {
			applySwap(large);
			// Moving a panel drops focus; put it back on the button that was used.
			if (hadFocus) button.focus({ preventScroll: true });
		};
		try {
			localStorage.setItem(SWAP_KEY, large ? '1' : '0');
		} catch {
			// Storage can be unavailable (private mode); the swap still works.
		}
		if (document.startViewTransition && !reducedMotion.matches) document.startViewTransition(run);
		else run();
	}

	swapButtons.forEach((button) => button.addEventListener('click', toggleSwap));
	try {
		if (localStorage.getItem(SWAP_KEY) === '1') applySwap(true);
	} catch {
		// Ignore unavailable storage.
	}

	new ResizeObserver(resizeMain).observe(stage);
	new ResizeObserver(resizePickers).observe(pickerHCanvas);

	// Pause the animation loop while the cube is scrolled out of view.
	if ('IntersectionObserver' in window) {
		new IntersectionObserver(
			(entries) => {
				const entry = entries[entries.length - 1];
				visible = entry.isIntersecting;
				if (visible && mainActive) invalidate();
			},
			{ rootMargin: '80px' }
		).observe(stage);
	}

	// ── Boot ─────────────────────────────────────────────────────────────────

	syncRotateToggle();
	applySlice();
	applyHue();
	updateUI();
	resizeMain();
	resizePickers();

	return {
		setActive(active) {
			mainActive = active;
			if (active) {
				dirty = true;
				scheduleFrame();
			} else if (raf) {
				cancelAnimationFrame(raf);
				raf = 0;
			}
		},
	};
}
