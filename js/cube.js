import * as THREE from 'three';
import { clamp, clamp01, srgbToLinear, hslToRgb, rgbToHex } from './color.js';
import { bindRadiogroup } from './ui.js';
import { supportsWebGL } from './webgl.js';

const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

const HUE_TRACK = 'linear-gradient(90deg, hsl(0 100% 55%), hsl(45 100% 55%), hsl(90 100% 50%), hsl(150 100% 45%), hsl(200 100% 52%), hsl(250 100% 60%), hsl(300 100% 55%), hsl(340 100% 58%), hsl(360 100% 55%))';

// ── Slices of the RGB cube (from colorcube.js) ──────────────────────────────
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
		title: 'Intensity slice',
		text: 'HSI pins intensity to the average of red, green and blue. Fixing that average, r + g + b = 3i, cuts the cube as a triangle near black and white and opens into a clean hexagon in between.',
		formula: 'r + g + b = 3i',
		facts: ['Triangle below i = 1/3 and above i = 2/3', 'Hexagon in between', 'Saturated hues sit at its corners'],
		slice: intensitySlice,
		track: () => 'linear-gradient(90deg, #050508 0%, #8d8d99 50%, #ffffff 100%)',
	},
	hsv: {
		name: 'HSV',
		axis: 'Value',
		symbol: 'v',
		title: 'Value slice',
		text: 'HSV defines value as the brightest channel, max(r, g, b). Fixing it peels three faces off the cube and folds them around the gray corner at (v, v, v) — always a hexagon, growing from a black point at v = 0 to three full faces at v = 1.',
		formula: 'max(r, g, b) = v',
		facts: ['Three cube faces meet at the center', 'Hexagon for every 0 < v < 1', 'A point at black, three full faces at white'],
		slice: valueSlice,
		track: (hueHex) => `linear-gradient(90deg, #050508 0%, ${hueHex} 100%)`,
	},
	hsl: {
		name: 'HSL',
		axis: 'Lightness',
		symbol: 'l',
		title: 'Lightness slice',
		text: 'HSL sets lightness to the midpoint of the darkest and brightest channels, (max + min) / 2. The slice is a hexagon that drifts from black toward white — and at exactly 0.5 it is the full, flat hexagon of pure hues.',
		formula: '(max + min) / 2 = l',
		facts: ['Hexagon at every level in between', 'Full-size at l = 0.5', 'Touches black at 0 and white at 1'],
		slice: luminositySlice,
		track: (hueHex) => `linear-gradient(90deg, #050508 0%, ${hueHex} 50%, #ffffff 100%)`,
	},
};

// ── Geometry helpers ────────────────────────────────────────────────────────

// Every slice is a triangle fan around its center with at most six boundary
// corners (18 vertices). Meshes are allocated once at that size and rewritten
// in place whenever the sliders move.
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

	const material = new THREE.LineBasicMaterial({
		vertexColors: true,
		transparent: true,
		opacity: 0.62,
		depthWrite: false,
	});
	return new THREE.LineSegments(edges, material);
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

function createScene(canvas, ortho) {
	const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
	renderer.setClearColor(0x000000, 0);
	const scene = new THREE.Scene();
	const world = new THREE.Group();
	scene.add(world);

	const lines = makeCubeLines();
	world.add(lines);

	const sliceMesh = createFanMesh(new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }));
	world.add(sliceMesh);

	const hueMesh = createFanMesh(
		new THREE.MeshBasicMaterial({
			vertexColors: true,
			side: THREE.DoubleSide,
			transparent: true,
			opacity: ortho ? 0.3 : 0.42,
			depthWrite: false,
		})
	);
	if (!ortho) world.add(hueMesh);

	let camera;
	if (ortho) {
		camera = new THREE.OrthographicCamera(-0.9, 0.9, 0.9, -0.9, 0.1, 20);
		camera.position.set(3, 3, 3);
		camera.lookAt(0, 0, 0);
	} else {
		camera = new THREE.PerspectiveCamera(36, 1, 0.1, 50);
		// Stand the cube on its gray diagonal so lightness runs vertically.
		world.quaternion.setFromUnitVectors(new THREE.Vector3(1, 1, 1).normalize(), new THREE.Vector3(0, 1, 0));
	}

	return { renderer, scene, camera, world, sliceMesh, hueMesh, lines };
}

export function initCube() {
	if (!supportsWebGL()) throw new Error('WebGL is not available');

	const hueSlider = document.getElementById('cube-hue');
	const levelSlider = document.getElementById('cube-level');
	const hueOut = document.getElementById('cube-hue-out');
	const levelOut = document.getElementById('cube-level-out');
	const levelLabel = document.getElementById('cube-level-label');
	const hueSwatch = document.getElementById('cube-hue-swatch');
	const hueHexEl = document.getElementById('cube-hue-hex');
	const centerSwatch = document.getElementById('cube-center-swatch');
	const centerValue = document.getElementById('cube-center-value');
	const spaceChip = document.getElementById('cube-space-chip');
	const levelChip = document.getElementById('cube-level-chip');
	const explainTitle = document.getElementById('cube-explain-title');
	const explainText = document.getElementById('cube-explain-text');
	const badge = document.getElementById('cube-axis-badge');
	const formula = document.getElementById('cube-formula');
	const facts = document.getElementById('cube-facts');
	const rotateToggle = document.getElementById('cube-rotate-toggle');
	const spaceSeg = document.getElementById('space-seg');
	const spaceButtons = Array.from(spaceSeg.querySelectorAll('[data-space]'));

	const stageCanvas = document.getElementById('cube-canvas');
	const stage = document.getElementById('cube-stage');
	const pickerCanvas = document.getElementById('picker-canvas');
	const pickerStage = document.getElementById('picker-stage');

	const main = createScene(stageCanvas, false);
	const picker = createScene(pickerCanvas, true);

	const state = {
		space: 'hsi',
		hue: 180 / 360,
		level: 0.5,
		autoRotate: !reducedMotion.matches,
	};

	const view = { theta: 0.72, elev: 0.36, distance: 2.95 };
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

	// ── Rendering ────────────────────────────────────────────────────────────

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
		const fit = Math.max(1, 0.86 / aspect);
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

	// The rAF loop only runs while the cube is active, on screen and actually
	// rotating. One-off changes render a single frame and let the loop idle.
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
		const rotating = state.autoRotate && !dragging;
		if (rotating) {
			view.theta += dt * 0.24;
			dirty = true;
		}
		if (dirty) drawMain();
		if (rotating) scheduleFrame();
	}

	function invalidate() {
		dirty = true;
		scheduleFrame();
	}

	function resizePicker() {
		const width = pickerStage.clientWidth;
		const height = pickerStage.clientHeight;
		if (!width || !height) return;
		picker.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
		picker.renderer.setSize(width, height, false);
		const aspect = width / height;
		const halfH = 0.9;
		picker.camera.left = -halfH * aspect;
		picker.camera.right = halfH * aspect;
		picker.camera.top = halfH;
		picker.camera.bottom = -halfH;
		picker.camera.updateProjectionMatrix();
		drawPicker();
	}

	function drawPicker() {
		picker.renderer.render(picker.scene, picker.camera);
	}

	// ── State → UI ───────────────────────────────────────────────────────────

	function applySlice() {
		updateSliceMesh(main.sliceMesh, state.space, state.level);
		updateSliceMesh(picker.sliceMesh, state.space, state.level);
	}

	function applyHue() {
		updateHueMesh(main.hueMesh, state.hue);
	}

	function setFacts(items) {
		facts.replaceChildren(
			...items.map((fact) => {
				const span = document.createElement('span');
				span.className = 'fact';
				span.textContent = fact;
				return span;
			})
		);
	}

	function updateUI() {
		const space = SPACES[state.space];
		const hueDeg = Math.round(state.hue * 360);
		const hueRgb = hslToRgb(hueDeg, 1, 0.5);
		const hueHex = rgbToHex(hueRgb);
		const level = state.level;
		const gray = Math.round(level * 255);

		hueOut.textContent = `${hueDeg}°`;
		levelOut.textContent = level.toFixed(2);
		levelLabel.textContent = space.axis;
		hueSwatch.style.background = hueHex;
		hueHexEl.textContent = hueHex.toUpperCase();
		centerSwatch.style.background = `rgb(${gray}, ${gray}, ${gray})`;
		centerValue.textContent = `${gray}·${gray}·${gray}`;

		spaceChip.textContent = `${space.name} · ${space.axis}`;
		levelChip.textContent = `${space.symbol} = ${level.toFixed(2)}`;
		explainTitle.textContent = space.title;
		explainText.textContent = space.text;
		badge.textContent = space.name;
		formula.textContent = space.formula;
		setFacts(space.facts);

		levelSlider.style.setProperty('--track', space.track(hueHex));

		spaceButtons.forEach((button) => {
			const active = button.dataset.space === state.space;
			button.classList.toggle('is-active', active);
			button.setAttribute('aria-checked', String(active));
		});

		drawPicker();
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

	spaceButtons.forEach((button) => {
		button.addEventListener('click', () => {
			if (state.space === button.dataset.space) return;
			state.space = button.dataset.space;
			applySlice();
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
		if (state.autoRotate) {
			dirty = true;
			scheduleFrame();
		}
	};
	reducedMotion.addEventListener?.('change', onMotionChange);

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

	new ResizeObserver(resizeMain).observe(stage);
	new ResizeObserver(resizePicker).observe(pickerStage);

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
	resizePicker();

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
