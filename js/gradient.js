import { clamp255, hexToRgb, rgbToHex, interpolate, interpolateHsl, hslToHex } from './color.js';
import { HclPlot } from './hcl-plot.js';
import { createColorField, copyText, bindRadiogroup } from './ui.js';

const GRID = 12;
const TOTAL_CELLS = GRID * GRID;
const TRI_ROWS = 10;
const TRI_CELLS = (TRI_ROWS * (TRI_ROWS + 1)) / 2;

const NAMES = {
	2: ['Start', 'End'],
	3: ['Top', 'Bottom left', 'Bottom right'],
	4: ['Top left', 'Top right', 'Bottom left', 'Bottom right'],
};

function randomHexColors(count) {
	const h = Math.random() * 360;
	if (count === 2) {
		const h2 = (h + 100 + Math.random() * 140) % 360;
		return [
			hslToHex(h, 0.7 + Math.random() * 0.28, 0.4 + Math.random() * 0.2),
			hslToHex(h2, 0.7 + Math.random() * 0.28, 0.42 + Math.random() * 0.2),
		];
	}
	const hues = [
		h,
		(h + 30 + Math.random() * 45) % 360,
		(h + 120 + Math.random() * 70) % 360,
		(h + 210 + Math.random() * 60) % 360,
	];
	return hues.map((hue) => hslToHex(hue, 0.68 + Math.random() * 0.3, 0.38 + Math.random() * 0.28));
}

export function initGradient() {
	const stopCount = document.getElementById('stop-count');
	const countButtons = Array.from(stopCount.querySelectorAll('[data-count]'));
	const stopsEl = document.getElementById('stops');
	const modeGroup = document.getElementById('interp-mode');
	const modeButtons = Array.from(modeGroup.querySelectorAll('[data-interp]'));
	const randomButton = document.getElementById('grad-random');
	const copyButton = document.getElementById('grad-copy');
	const paletteTitle = document.getElementById('palette-title');
	const paletteSub = document.getElementById('palette-sub');
	const palette = document.getElementById('palette');
	const stripHex = document.getElementById('strip-hex');

	bindRadiogroup(stopCount);
	bindRadiogroup(modeGroup);

	const plot = new HclPlot(document.getElementById('gradient-hcl'), {
		label: 'HCL scatter plot of the interpolated palette',
		autoRotate: true,
	});

	const state = {
		count: 2,
		colors: ['#ff9ec7', '#8fd8ff', '#ffd66e', '#a8e6c3'],
		interp: 'rgb',
	};

	const cells = [];
	const hexLabels = [];
	let lastResults = [];

	const fields = state.colors.map((hex, index) =>
		createColorField({
			value: hex,
			name: '',
			onChange: (value) => {
				state.colors[index] = value;
				draw();
			},
		})
	);
	fields.forEach((field) => stopsEl.appendChild(field.el));

	// The full 12 × 12 set of swatches and hex labels is created once; switching
	// between 2 and 4 colors just hides the unused ones.
	function buildCells() {
		for (let i = 0; i < TOTAL_CELLS; i++) {
			const cell = document.createElement('button');
			cell.type = 'button';
			cell.className = 'swatch';
			cell.addEventListener('click', () => {
				const hex = cell.dataset.hex;
				if (hex) copyText(hex, `Copied ${hex}`);
			});
			palette.appendChild(cell);
			cells.push(cell);

			const label = document.createElement('span');
			label.className = 'strip-hex__item';
			stripHex.appendChild(label);
			hexLabels.push(label);
		}
	}

	function syncCount() {
		const count = state.count;
		const names = NAMES[count];
		fields.forEach((field, index) => {
			const visible = index < count;
			field.el.hidden = !visible;
			if (visible) field.setName(names[index]);
		});
		stopsEl.classList.toggle('stops--four', count === 4);

		const isStrip = count === 2;
		const isTriangle = count === 3;
		const total = cellTotal();
		const kind = isStrip ? 'strip' : isTriangle ? 'tri' : 'grid';
		palette.className = `palette palette--${kind}`;
		layoutTriangle(isTriangle);
		for (let i = 0; i < TOTAL_CELLS; i++) {
			cells[i].hidden = i >= total;
			cells[i].classList.toggle('swatch--hex', isTriangle);
			hexLabels[i].hidden = !isStrip || i >= GRID;
		}
		stripHex.hidden = !isStrip;
		paletteTitle.textContent = isStrip ? 'Linear gradient' : isTriangle ? 'Triangular blend' : 'Bilinear blend';
	}

	function cellTotal() {
		return state.count === 2 ? GRID : state.count === 3 ? TRI_CELLS : TOTAL_CELLS;
	}

	// Pointy-top hexagons packed into a triangle on a half-hexagon grid: each
	// hexagon spans two columns and four rows, and rows are offset by three.
	function layoutTriangle(on) {
		palette.style.aspectRatio = on ? `${2 * TRI_ROWS} / ${(3 * TRI_ROWS + 1) * 0.57735}` : '';
		palette.style.gridTemplateColumns = on ? `repeat(${2 * TRI_ROWS}, 1fr)` : '';
		palette.style.gridTemplateRows = on ? `repeat(${3 * TRI_ROWS + 1}, 1fr)` : '';
		let i = 0;
		for (let r = 0; r < TRI_ROWS; r++) {
			for (let k = 0; k <= r; k++, i++) {
				cells[i].style.gridColumn = on ? `${TRI_ROWS - 1 - r + 2 * k + 1} / span 2` : '';
				cells[i].style.gridRow = on ? `${3 * r + 1} / span 4` : '';
			}
		}
		for (; i < TOTAL_CELLS; i++) {
			cells[i].style.gridColumn = '';
			cells[i].style.gridRow = '';
		}
	}

	function computeResults() {
		const colors = state.colors.map(hexToRgb);
		const lerp = (a, b, x) => (state.interp === 'hsl' ? interpolateHsl(a, b, x) : interpolate(a, b, x, state.interp === 'lightness'));
		const results = [];

		if (state.count === 2) {
			for (let j = 0; j < GRID; j++) {
				results.push(lerp(colors[0], colors[1], j / (GRID - 1)));
			}
		} else if (state.count === 3) {
			// Barycentric: blend the two lower corners along the row, then blend
			// that with the top corner. Every edge is an exact two-color gradient.
			const last = TRI_ROWS - 1;
			for (let r = 0; r < TRI_ROWS; r++) {
				for (let k = 0; k <= r; k++) {
					const bottom = r === 0 ? colors[1] : lerp(colors[1], colors[2], k / r);
					results.push(r === 0 ? colors[0] : lerp(colors[0], bottom, r / last));
				}
			}
		} else {
			// Bilinear: interpolate the two horizontal pairs first, then blend
			// vertically. With lightness correction the first pass shifts the
			// intermediate RGB values, so the result is order-dependent — the
			// same behaviour as the original interp.js.
			for (let i = 0; i < GRID; i++) {
				for (let j = 0; j < GRID; j++) {
					const c1 = lerp(colors[0], colors[1], j / (GRID - 1));
					const c2 = lerp(colors[2], colors[3], j / (GRID - 1));
					results.push(lerp(c1, c2, i / (GRID - 1)));
				}
			}
		}

		return results;
	}

	function draw() {
		const results = computeResults();
		lastResults = results;
		const total = cellTotal();

		for (let i = 0; i < total; i++) {
			const hex = rgbToHex(results[i]);
			const cell = cells[i];
			cell.style.setProperty('--c', hex);
			cell.dataset.hex = hex;
			cell.title = hex.toUpperCase();
			cell.setAttribute('aria-label', `Copy ${hex.toUpperCase()}`);
			if (hexLabels[i]) hexLabels[i].textContent = hex.slice(1).toUpperCase();
		}

		const method = { rgb: 'RGB lerp', lightness: 'lightness corrected', hsl: 'HSL lerp' }[state.interp];
		if (state.count === 2) {
			paletteSub.textContent = `12 steps · ${method}`;
		} else if (state.count === 3) {
			paletteSub.textContent = `${TRI_ROWS} rows · ${state.interp === 'rgb' ? 'barycentric RGB lerp' : method}`;
		} else {
			paletteSub.textContent = `12 × 12 · ${state.interp === 'rgb' ? 'bilinear RGB lerp' : method}`;
		}

		plot.setPoints(results.map((color) => [clamp255(color[0]), clamp255(color[1]), clamp255(color[2])]));
	}

	function setCount(count) {
		if (state.count === count) return;
		state.count = count;
		countButtons.forEach((button) => {
			const active = Number(button.dataset.count) === count;
			button.classList.toggle('is-active', active);
			button.setAttribute('aria-checked', String(active));
		});
		syncCount();
		draw();
	}

	countButtons.forEach((button) => {
		button.addEventListener('click', () => setCount(Number(button.dataset.count)));
	});

	modeButtons.forEach((button) => {
		button.addEventListener('click', () => {
			if (state.interp === button.dataset.interp) return;
			state.interp = button.dataset.interp;
			modeButtons.forEach((other) => {
				const active = other === button;
				other.classList.toggle('is-active', active);
				other.setAttribute('aria-checked', String(active));
			});
			draw();
		});
	});

	randomButton.addEventListener('click', () => {
		const colors = randomHexColors(state.count);
		colors.forEach((hex, index) => {
			state.colors[index] = hex;
			fields[index].set(hex);
		});
		draw();
	});

	copyButton.addEventListener('click', () => {
		const hexes = lastResults.map(rgbToHex);
		let text;
		if (state.count === 2) {
			text = hexes.join(' ');
		} else if (state.count === 3) {
			const rows = [];
			for (let r = 0, start = 0; r < TRI_ROWS; start += ++r) rows.push(hexes.slice(start, start + r + 1).join(' '));
			text = rows.join('\n');
		} else {
			const rows = [];
			for (let i = 0; i < GRID; i++) rows.push(hexes.slice(i * GRID, (i + 1) * GRID).join(' '));
			text = rows.join('\n');
		}
		copyText(text, `Copied ${hexes.length} colors`);
	});

	// ── Boot ─────────────────────────────────────────────────────────────────

	buildCells();
	syncCount();
	draw();

	return {
		setActive(active) {
			plot.setActive(active);
		},
	};
}
