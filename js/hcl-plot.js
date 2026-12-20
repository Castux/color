import * as THREE from 'three';
import { TAU, hcl, clamp01, srgbToLinear, hclToCartesian } from './color.js';
import { tipHtml, positionTip } from './ui.js';
import { supportsWebGL } from './webgl.js';

const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

let pointTexture = null;
let diamondTexture = null;

function getPointTexture() {
	if (pointTexture) return pointTexture;
	const canvas = document.createElement('canvas');
	canvas.width = canvas.height = 64;
	const ctx = canvas.getContext('2d');
	const gradient = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
	gradient.addColorStop(0, 'rgba(255,255,255,1)');
	gradient.addColorStop(0.5, 'rgba(255,255,255,0.96)');
	gradient.addColorStop(1, 'rgba(255,255,255,0)');
	ctx.fillStyle = gradient;
	ctx.fillRect(0, 0, 64, 64);
	pointTexture = new THREE.CanvasTexture(canvas);
	pointTexture.colorSpace = THREE.SRGBColorSpace;
	return pointTexture;
}

function getDiamondTexture() {
	if (diamondTexture) return diamondTexture;
	const canvas = document.createElement('canvas');
	canvas.width = canvas.height = 64;
	const ctx = canvas.getContext('2d');
	ctx.translate(32, 32);
	ctx.rotate(Math.PI / 4);
	ctx.shadowColor = 'rgba(255,255,255,0.9)';
	ctx.shadowBlur = 6;
	ctx.fillStyle = '#ffffff';
	ctx.fillRect(-15, -15, 30, 30);
	diamondTexture = new THREE.CanvasTexture(canvas);
	diamondTexture.colorSpace = THREE.SRGBColorSpace;
	return diamondTexture;
}

/** The eight corners of the RGB cube. */
const CUBE_CORNERS = [
	[255, 0, 0],
	[255, 255, 0],
	[0, 255, 0],
	[0, 255, 255],
	[0, 0, 255],
	[255, 0, 255],
	[0, 0, 0],
	[255, 255, 255],
];

/** RGB (0..255) → HCL cartesian point, lightness up. */
function hclPoint(r, g, b) {
	const [h, c, l] = hcl(r, g, b);
	return hclToCartesian(h, c, l, 0.5);
}

function buildGuideGeometry() {
	const positions = [];
	const pushSeg = (ax, ay, az, bx, by, bz) => {
		positions.push(ax, ay, az, bx, by, bz);
	};

	const ring = (y) => {
		const segments = 96;
		for (let i = 0; i < segments; i++) {
			const a0 = (i / segments) * TAU;
			const a1 = ((i + 1) / segments) * TAU;
			pushSeg(Math.cos(a0) * 0.5, y, Math.sin(a0) * 0.5, Math.cos(a1) * 0.5, y, Math.sin(a1) * 0.5);
		}
	};

	ring(0);
	ring(0.5);
	ring(1);

	for (let i = 0; i < 6; i++) {
		const a = (i / 6) * TAU;
		pushSeg(Math.cos(a) * 0.5, 0, Math.sin(a) * 0.5, Math.cos(a) * 0.5, 1, Math.sin(a) * 0.5);
	}

	pushSeg(0, -0.03, 0, 0, 1.03, 0);

	const geometry = new THREE.BufferGeometry();
	geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
	return geometry;
}

/**
 * A small, self-contained 3D scatter plot of colors in HCL space.
 * Auto-rotates gently, supports drag-to-orbit, double-click reset and hover
 * tooltips with the original RGB and HCL values.
 *
 * Rendering is lazy: the rAF loop only runs while the plot is active, on
 * screen and either auto-rotating or waiting to draw a change.
 */
export class HclPlot {
	constructor(container, options = {}) {
		if (!supportsWebGL()) throw new Error('WebGL is not available');
		this.container = container;
		this.options = Object.assign(
			{ maxPoints: 200000, pointSize: 0, autoRotate: true, label: 'HCL color scatter plot' },
			options
		);
		this.active = false;
		this.visible = true;
		this.dirty = true;
		this.dragging = false;
		this.points = null;
		this.meta = [];
		this.plottedCount = 0;
		this.totalCount = 0;
		this._raf = 0;
		this._last = 0;

		this.canvas = document.createElement('canvas');
		this.canvas.className = 'plot3d__canvas';
		this.canvas.setAttribute('role', 'img');
		this.canvas.setAttribute('aria-label', this.options.label);
		container.appendChild(this.canvas);

		this.tip = document.createElement('div');
		this.tip.className = 'plot-tip';
		container.appendChild(this.tip);

		this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
		this.renderer.setClearColor(0x000000, 0);

		this.scene = new THREE.Scene();
		this.camera = new THREE.PerspectiveCamera(36, 1, 0.05, 50);
		this.target = new THREE.Vector3(0, 0.5, 0);

		this.theta = 0.62;
		this.phi = 1.13;
		this.radius = 2.25;
		this.defaultView = { theta: this.theta, phi: this.phi };
		this.autoRotate = this.options.autoRotate && !reducedMotion.matches;

		this.raycaster = new THREE.Raycaster();
		this.pointer = new THREE.Vector2();
		this._hoverQueued = false;
		this._lastPointer = null;

		// Guide rings + spokes.
		this.guides = new THREE.LineSegments(
			buildGuideGeometry(),
			new THREE.LineBasicMaterial({ color: 0x2a2640, transparent: true, opacity: 0.2, depthWrite: false })
		);
		this.guides.frustumCulled = false;
		this.scene.add(this.guides);

		// Coloured diamond markers at the RGB cube corners, mapped to HCL.
		const cornerPos = [];
		const cornerCol = [];
		for (const [r, g, b] of CUBE_CORNERS) {
			const p = hclPoint(r, g, b);
			cornerPos.push(p[0], p[1], p[2]);
			// Compress the range so both black and white corners stay visible on the light stage.
			const lift = (v) => srgbToLinear(0.1 + 0.75 * (v / 255));
			cornerCol.push(lift(r), lift(g), lift(b));
		}
		const cornerGeometry = new THREE.BufferGeometry();
		cornerGeometry.setAttribute('position', new THREE.Float32BufferAttribute(cornerPos, 3));
		cornerGeometry.setAttribute('color', new THREE.Float32BufferAttribute(cornerCol, 3));
		this.corners = new THREE.Points(
			cornerGeometry,
			new THREE.PointsMaterial({
				size: 0.06,
				map: getDiamondTexture(),
				vertexColors: true,
				transparent: true,
				opacity: 0.95,
				depthWrite: false,
				alphaTest: 0.02,
			})
		);
		this.corners.frustumCulled = false;
		this.scene.add(this.corners);

		this._onPointerDown = this._pointerDown.bind(this);
		this._onPointerMove = this._pointerMove.bind(this);
		this._onPointerUp = this._pointerUp.bind(this);
		this._onPointerLeave = this._pointerLeave.bind(this);
		this._onDoubleClick = this._doubleClick.bind(this);

		this.canvas.addEventListener('pointerdown', this._onPointerDown);
		this.canvas.addEventListener('pointermove', this._onPointerMove);
		this.canvas.addEventListener('pointerup', this._onPointerUp);
		this.canvas.addEventListener('pointercancel', this._onPointerUp);
		this.canvas.addEventListener('pointerleave', this._onPointerLeave);
		this.canvas.addEventListener('dblclick', this._onDoubleClick);

		this._onMotionChange = () => {
			this.autoRotate = this.options.autoRotate && !reducedMotion.matches;
			if (this.autoRotate) this._requestRender();
		};
		reducedMotion.addEventListener?.('change', this._onMotionChange);

		this.resizeObserver = new ResizeObserver(() => this.resize());
		this.resizeObserver.observe(container);

		// Pause the animation loop while the plot is scrolled out of view.
		if ('IntersectionObserver' in window) {
			this.intersectionObserver = new IntersectionObserver(
				(entries) => {
					const entry = entries[entries.length - 1];
					this.visible = entry.isIntersecting;
					if (this.visible) this._requestRender();
					else this._stop();
				},
				{ rootMargin: '80px' }
			);
			this.intersectionObserver.observe(container);
		}

		this.resize();
	}

	/**
	 * Replace the plotted colors. Points beyond maxPoints are sampled evenly
	 * across the list. Returns { plotted, total } so callers can tell the user
	 * when the view is showing a subset.
	 */
	setPoints(points) {
		if (this.points) {
			this.scene.remove(this.points);
			this.points.geometry.dispose();
			this.points.material.dispose();
			this.points = null;
		}
		this.meta = [];
		this.plottedCount = 0;
		this.totalCount = points.length;
		this._hideTip();

		const total = points.length;
		if (!total) {
			this._requestRender();
			return { plotted: 0, total: 0 };
		}

		const max = this.options.maxPoints;
		const stride = total > max ? total / max : 1;
		const count = stride > 1 ? max : total;

		const positions = new Float32Array(count * 3);
		const colors = new Float32Array(count * 3);
		const meta = new Array(count);

		for (let i = 0; i < count; i++) {
			const source = points[stride > 1 ? Math.floor(i * stride) : i];
			const r = source[0], g = source[1], b = source[2];
			const [h, c, l] = hcl(r, g, b);
			const [x, y, z] = hclToCartesian(h, c, l, 0.5);
			positions[i * 3] = x;
			positions[i * 3 + 1] = y;
			positions[i * 3 + 2] = z;

			colors[i * 3] = srgbToLinear(clamp01(r / 255));
			colors[i * 3 + 1] = srgbToLinear(clamp01(g / 255));
			colors[i * 3 + 2] = srgbToLinear(clamp01(b / 255));

			meta[i] = [r, g, b, h, c, l];
		}

		let size = this.options.pointSize;
		if (!size) {
			if (count < 30) size = 0.11;
			else if (count < 250) size = 0.075;
			else if (count < 2000) size = 0.054;
			else if (count < 8000) size = 0.038;
			else size = 0.027;
		}
		this.currentSize = size;

		const geometry = new THREE.BufferGeometry();
		geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
		geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
		// Soft translucent sprites can't use the depth buffer, so the points are
		// drawn far to near through a re-sorted index buffer (see _sortPoints).
		this._positions = positions;
		this._order = new Uint32Array(count);
		this._depthKeys = new Uint16Array(count);
		for (let i = 0; i < count; i++) this._order[i] = i;
		const order = new THREE.BufferAttribute(this._order, 1);
		order.setUsage(THREE.DynamicDrawUsage);
		geometry.setIndex(order);

		const material = new THREE.PointsMaterial({
			size,
			map: getPointTexture(),
			vertexColors: true,
			transparent: true,
			opacity: 0.94,
			depthWrite: false,
			sizeAttenuation: true,
			alphaTest: 0.02,
		});

		this.points = new THREE.Points(geometry, material);
		this.points.frustumCulled = false;
		this.scene.add(this.points);
		this.meta = meta;
		this.plottedCount = count;

		this._requestRender();
		return { plotted: count, total };
	}

	setActive(active) {
		this.active = active;
		if (active) {
			this.dirty = true;
			this._requestRender();
		} else {
			this._stop();
			this._hideTip();
		}
	}

	resetView() {
		this.theta = this.defaultView.theta;
		this.phi = this.defaultView.phi;
		this._requestRender();
	}

	setAutoRotate(enabled) {
		this.options.autoRotate = enabled;
		this.autoRotate = enabled && !reducedMotion.matches;
		if (this.autoRotate) this._requestRender();
	}

	resize() {
		const width = this.container.clientWidth;
		const height = this.container.clientHeight;
		if (!width || !height) return;
		this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
		this.renderer.setSize(width, height, false);
		this.camera.aspect = width / height;
		this.camera.updateProjectionMatrix();
		this._updateCamera();
		this._draw();
	}

	// ── Drawing ──────────────────────────────────────────────────────────────

	/** Re-sort the points far → near for the current view (counting sort on quantised depth). */
	_sortPoints() {
		if (!this.points || !this._order) return;
		const positions = this._positions;
		const count = this._order.length;
		const BUCKETS = 2048;
		const RANGE = 1.6; // plot coordinates stay within ±1.6 of the target
		const pos = this.camera.position;
		let fx = this.target.x - pos.x;
		let fy = this.target.y - pos.y;
		let fz = this.target.z - pos.z;
		const len = Math.hypot(fx, fy, fz) || 1;
		fx /= len;
		fy /= len;
		fz /= len;
		const tx = this.target.x, ty = this.target.y, tz = this.target.z;
		const scale = (BUCKETS - 1) / (2 * RANGE);
		const keys = this._depthKeys;
		const counts = new Uint32Array(BUCKETS + 1);
		for (let i = 0; i < count; i++) {
			const j = i * 3;
			const d = (positions[j] - tx) * fx + (positions[j + 1] - ty) * fy + (positions[j + 2] - tz) * fz;
			// Far points (large d) get the smallest key so they are drawn first.
			const key = BUCKETS - 1 - Math.max(0, Math.min(BUCKETS - 1, Math.round((d + RANGE) * scale)));
			keys[i] = key;
			counts[key + 1]++;
		}
		for (let b = 0; b < BUCKETS; b++) counts[b + 1] += counts[b];
		const order = this._order;
		for (let i = 0; i < count; i++) order[counts[keys[i]]++] = i;
		this.points.geometry.index.needsUpdate = true;
	}

	_draw() {
		this._sortPoints();
		this.renderer.render(this.scene, this.camera);
	}

	// ── Loop control ─────────────────────────────────────────────────────────

	_stop() {
		if (this._raf) cancelAnimationFrame(this._raf);
		this._raf = 0;
	}

	_schedule() {
		if (this._raf || !this.active || !this.visible) return;
		this._last = performance.now();
		const tick = (now) => {
			this._raf = 0;
			if (!this.active || !this.visible) return;
			const dt = Math.min(0.05, (now - this._last) / 1000);
			this._last = now;
			const rotating = this.autoRotate && !this.dragging;
			if (rotating) {
				this.theta += dt * 0.16;
				this.dirty = true;
			}
			if (this.dirty) {
				this.dirty = false;
				this._updateCamera();
				this._draw();
			}
			if (rotating) this._schedule();
		};
		this._raf = requestAnimationFrame(tick);
	}

	/** Mark the view dirty; renders immediately when inactive, otherwise wakes the loop. */
	_requestRender() {
		this.dirty = true;
		if (this.active) {
			this._schedule();
		} else {
			this._updateCamera();
			this._draw();
		}
	}

	_updateCamera() {
		const aspect = this.camera.aspect || 1;
		const fit = Math.max(1, 0.92 / aspect);
		const d = this.radius * fit;
		const sinPhi = Math.sin(this.phi);
		this.camera.position.set(
			this.target.x + d * sinPhi * Math.sin(this.theta),
			this.target.y + d * Math.cos(this.phi),
			this.target.z + d * sinPhi * Math.cos(this.theta)
		);
		this.camera.lookAt(this.target);
	}

	// ── Pointer interaction ──────────────────────────────────────────────────

	_pointerDown(event) {
		if (event.button !== 0 && event.pointerType === 'mouse') return;
		this.dragging = true;
		this._lastX = event.clientX;
		this._lastY = event.clientY;
		this.canvas.setPointerCapture?.(event.pointerId);
		this.canvas.classList.add('is-dragging');
		this._hideTip();
		event.preventDefault();
	}

	_pointerMove(event) {
		if (this.dragging) {
			const dx = event.clientX - this._lastX;
			const dy = event.clientY - this._lastY;
			this._lastX = event.clientX;
			this._lastY = event.clientY;
			this.theta -= dx * 0.0075;
			this.phi = Math.min(2.55, Math.max(0.22, this.phi - dy * 0.006));
			this._requestRender();
			return;
		}
		this._lastPointer = event;
		if (!this._hoverQueued) {
			this._hoverQueued = true;
			requestAnimationFrame(() => {
				this._hoverQueued = false;
				this._checkHover();
			});
		}
	}

	_pointerUp(event) {
		if (!this.dragging) return;
		this.dragging = false;
		if (this.canvas.hasPointerCapture?.(event.pointerId)) {
			this.canvas.releasePointerCapture(event.pointerId);
		}
		this.canvas.classList.remove('is-dragging');
		// Resume auto-rotation if the loop stopped while dragging.
		if (this.autoRotate) this._requestRender();
	}

	_pointerLeave() {
		this._lastPointer = null;
		this._hideTip();
	}

	_doubleClick() {
		this.resetView();
	}

	_checkHover() {
		if (!this.points || !this._lastPointer || this.dragging || !this.active) return;
		const event = this._lastPointer;
		const rect = this.canvas.getBoundingClientRect();
		if (!rect.width || !rect.height) return;
		this.pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
		this.pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
		this.raycaster.setFromCamera(this.pointer, this.camera);
		this.raycaster.params.Points.threshold = Math.max(0.03, this.currentSize * 1.15);
		const hits = this.raycaster.intersectObject(this.points, false);
		if (!hits.length) {
			this._hideTip();
			return;
		}
		const index = hits[0].index;
		const item = this.meta[index];
		if (!item) {
			this._hideTip();
			return;
		}
		const containerRect = this.container.getBoundingClientRect();
		this.tip.innerHTML = tipHtml(item, [item[3], item[4], item[5]]);
		this.tip.classList.add('is-visible');
		positionTip(this.tip, event.clientX - containerRect.left, event.clientY - containerRect.top, containerRect.width);
	}

	_hideTip() {
		this.tip?.classList.remove('is-visible');
	}
}
