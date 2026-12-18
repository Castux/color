import { BLEND_MODES, applyBlend, getBlendMode, hexToRgb, rgbToHex, rgbToCss } from './color.js';
import { HclPlot } from './hcl-plot.js';
import { createColorField, copyText, tipHtml, positionTip } from './ui.js';

const LEVELS = [0, 0.2, 0.4, 0.6, 0.8, 1];
const BLOCKS = LEVELS.length;
const CELLS_PER_BLOCK = BLOCKS * BLOCKS;

export function initBlend() {
	const modeSelect = document.getElementById('blend-mode');
	const blendDesc = document.getElementById('blend-desc');
	const colorRow = document.getElementById('blend-color-row');
	const lattice = document.getElementById('lattice');
	const latticeTip = document.getElementById('lattice-tip');
	const statMode = document.getElementById('blend-stat-mode');

	// The mode list is generated from BLEND_MODES so there is a single source
	// of truth for names and order.
	for (const mode of BLEND_MODES) {
		const option = document.createElement('option');
		option.value = mode.name;
		option.textContent = mode.name;
		modeSelect.appendChild(option);
	}

	const plot = new HclPlot(document.getElementById('blend-hcl'), {
		label: 'HCL scatter plot of the blended RGB lattice',
		autoRotate: true,
	});

	const state = { color: '#ffffff' };

	// Build the 6×6×6 swatch lattice once, grouped into six 6×6 blocks by red.
	// Cells are buttons with roving tabindex: one tab stop for the whole grid,
	// arrow keys move between swatches, Enter/Space copies the hex color.
	const cells = new Array(BLOCKS * CELLS_PER_BLOCK);
	let tipCell = null;

	LEVELS.forEach((level, ri) => {
		const block = document.createElement('div');
		block.className = 'lattice__block';

		const label = document.createElement('div');
		label.className = 'lattice__label';
		const badge = document.createElement('span');
		badge.textContent = 'R';
		label.append(badge, ` ${level.toFixed(1)}`);
		block.appendChild(label);

		const grid = document.createElement('div');
		grid.className = 'lattice__grid';
		grid.setAttribute('role', 'group');
		grid.setAttribute('aria-label', `Red ${level.toFixed(1)}`);
		for (let gi = 0; gi < BLOCKS; gi++) {
			for (let bi = 0; bi < BLOCKS; bi++) {
				const index = (ri * BLOCKS + gi) * BLOCKS + bi;
				const cell = document.createElement('button');
				cell.type = 'button';
				cell.className = 'lattice__cell';
				cell.dataset.index = String(index);
				cell.tabIndex = index === 0 ? 0 : -1;
				grid.appendChild(cell);
				cells[index] = cell;
			}
		}

		block.appendChild(grid);
		lattice.appendChild(block);
	});

	const colorField = createColorField({
		value: state.color,
		name: 'Hex',
		onChange: (value) => {
			state.color = value;
			draw();
		},
	});
	colorRow.appendChild(colorField.el);

	let currentColors = [];

	function hideTip() {
		tipCell = null;
		latticeTip.classList.remove('is-visible');
	}

	function showTip(cell) {
		const color = currentColors[Number(cell.dataset.index)];
		if (!color) return;
		tipCell = cell;
		latticeTip.innerHTML = tipHtml(color);
		const rect = cell.getBoundingClientRect();
		const base = lattice.getBoundingClientRect();
		latticeTip.classList.add('is-visible');
		positionTip(latticeTip, rect.left - base.left + rect.width / 2, rect.top - base.top, base.width);
	}

	function setRovingTabindex(cell) {
		for (const item of cells) item.tabIndex = item === cell ? 0 : -1;
	}

	function describeCell(index, color, hex) {
		const ri = Math.floor(index / CELLS_PER_BLOCK);
		const gi = Math.floor((index % CELLS_PER_BLOCK) / BLOCKS);
		const bi = index % BLOCKS;
		return `Red ${LEVELS[ri]}, green ${LEVELS[gi]}, blue ${LEVELS[bi]}: ${hex.toUpperCase()} ${rgbToCss(color)}`;
	}

	function draw() {
		const mode = getBlendMode(modeSelect.value);
		const blendColor = hexToRgb(state.color).map((channel) => channel / 255);

		const results = new Array(BLOCKS * CELLS_PER_BLOCK);
		const out = [0, 0, 0];
		for (let ri = 0; ri < BLOCKS; ri++) {
			for (let gi = 0; gi < BLOCKS; gi++) {
				for (let bi = 0; bi < BLOCKS; bi++) {
					const index = (ri * BLOCKS + gi) * BLOCKS + bi;
					applyBlend(mode, [LEVELS[ri], LEVELS[gi], LEVELS[bi]], blendColor, out);
					const color = [out[0] * 255, out[1] * 255, out[2] * 255];
					results[index] = color;

					const cell = cells[index];
					const hex = rgbToHex(color);
					cell.style.backgroundColor = hex;
					cell.dataset.hex = hex;
					cell.setAttribute('aria-label', describeCell(index, color, hex));
				}
			}
		}
		currentColors = results;

		blendDesc.textContent = mode.desc;
		statMode.textContent = mode.name;
		plot.setPoints(results);
		if (tipCell) showTip(tipCell);
	}

	modeSelect.addEventListener('change', draw);

	lattice.addEventListener('click', (event) => {
		const cell = event.target.closest('.lattice__cell');
		if (!cell) return;
		const hex = cell.dataset.hex;
		if (hex) copyText(hex.toUpperCase(), `Copied ${hex.toUpperCase()}`);
	});

	lattice.addEventListener('pointerover', (event) => {
		const cell = event.target.closest('.lattice__cell');
		if (cell && cell !== tipCell) showTip(cell);
	});
	lattice.addEventListener('pointerleave', hideTip);

	lattice.addEventListener('focusin', (event) => {
		const cell = event.target.closest('.lattice__cell');
		if (!cell) return;
		setRovingTabindex(cell);
		showTip(cell);
	});
	lattice.addEventListener('focusout', hideTip);

	lattice.addEventListener('keydown', (event) => {
		const cell = event.target.closest('.lattice__cell');
		if (!cell) return;
		const last = cells.length - 1;
		const index = Number(cell.dataset.index);
		let next;
		switch (event.key) {
			case 'ArrowRight':
				next = index + 1;
				break;
			case 'ArrowLeft':
				next = index - 1;
				break;
			case 'ArrowDown':
				next = index + BLOCKS;
				break;
			case 'ArrowUp':
				next = index - BLOCKS;
				break;
			case 'PageDown':
				next = index + CELLS_PER_BLOCK;
				break;
			case 'PageUp':
				next = index - CELLS_PER_BLOCK;
				break;
			case 'Home':
				next = 0;
				break;
			case 'End':
				next = last;
				break;
			default:
				return;
		}
		event.preventDefault();
		cells[Math.min(last, Math.max(0, next))].focus();
	});

	draw();

	return {
		setActive(active) {
			plot.setActive(active);
			if (!active) hideTip();
		},
	};
}
