import { clamp255, hexToRgb, rgbToHex, interpolate, hslToHex } from './color.js';
import { HclPlot } from './hcl-plot.js';
import { createColorField, copyText, bindRadiogroup } from './ui.js';

const GRID = 12;
const TOTAL_CELLS = GRID * GRID;

const NAMES = {
	2: ['Start', 'End'],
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
	const correctInput = document.getElementById('correct-lightness');
	const randomButton = document.getElementById('grad-random');
	const copyButton = document.getElementById('grad-copy');
	const paletteTitle = document.getElementById('palette-title');
	const paletteSub = document.getElementById('palette-sub');
	const palette = document.getElementById('palette');
	const stripHex = document.getElementById('strip-hex');

	bindRadiogroup(stopCount);

	const plot = new HclPlot(document.getElementById('gradient-hcl'), {
		label: 'HCL scatter plot of the interpolated palette',
		autoRotate: true,
	});

	const state = {
		count: 2,
		colors: ['#000000', '#ffffff', '#563d7c', '#563d7c'],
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
		const total = isStrip ? GRID : TOTAL_CELLS;
		palette.className = `palette ${isStrip ? 'palette--strip' : 'palette--grid'}`;
		for (let i = 0; i < TOTAL_CELLS; i++) {
			cells[i].hidden = i >= total;
			hexLabels[i].hidden = !isStrip || i >= GRID;
		}
		stripHex.hidden = !isStrip;
		paletteTitle.textContent = isStrip ? 'Linear gradient' : 'Bilinear blend';
	}

	function computeResults() {
		const colors = state.colors.map(hexToRgb);
		const correct = correctInput.checked;
		const results = [];

		if (state.count === 2) {
			for (let j = 0; j < GRID; j++) {
				results.push(interpolate(colors[0], colors[1], j / (GRID - 1), correct));
			}
		} else {
			// Bilinear: interpolate the two horizontal pairs first, then blend
			// vertically. With lightness correction the first pass shifts the
			// intermediate RGB values, so the result is order-dependent — the
			// same behaviour as the original interp.js.
			for (let i = 0; i < GRID; i++) {
				for (let j = 0; j < GRID; j++) {
					const c1 = interpolate(colors[0], colors[1], j / (GRID - 1), correct);
					const c2 = interpolate(colors[2], colors[3], j / (GRID - 1), correct);
					results.push(interpolate(c1, c2, i / (GRID - 1), correct));
				}
			}
		}

		return results;
	}

	function draw() {
		const results = computeResults();
		lastResults = results;
		const correct = correctInput.checked;
		const total = state.count === 2 ? GRID : TOTAL_CELLS;

		for (let i = 0; i < total; i++) {
			const hex = rgbToHex(results[i]);
			const cell = cells[i];
			cell.style.backgroundColor = hex;
			cell.dataset.hex = hex;
			cell.title = hex.toUpperCase();
			cell.setAttribute('aria-label', `Copy ${hex.toUpperCase()}`);
			if (hexLabels[i]) hexLabels[i].textContent = hex.slice(1).toUpperCase();
		}

		if (state.count === 2) {
			paletteSub.textContent = correct ? '12 steps · lightness corrected' : '12 steps · RGB lerp';
		} else {
			paletteSub.textContent = correct ? '12 × 12 · lightness corrected' : '12 × 12 · bilinear RGB lerp';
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

	correctInput.addEventListener('change', draw);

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
