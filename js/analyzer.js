import { HclPlot } from './hcl-plot.js';
import { HcPlot } from './hc-plot.js';
import { processPixels, analyzePixels, dominantHue } from './image-processing.js';
import { SAMPLES, SAMPLE_W, SAMPLE_H, renderSample } from './samples.js';
import { extractPalette } from './palette.js';
import { rgbToHex } from './color.js';
import { showToast, copyText } from './ui.js';

/** Longest side, in pixels, that an uploaded image is resized to. */
const MAX_DIM = 640;

const formatCount = (value) => value.toLocaleString();

function setNote(el, message) {
	el.textContent = message;
	el.hidden = !message;
}

export function initAnalyzer() {
	const fileInput = document.getElementById('file-input');
	const dropzone = document.getElementById('dropzone');
	const compareButtons = Array.from(document.querySelectorAll('#image-compare [data-compare]'));
	const chHue = document.getElementById('ch-hue');
	const chSaturation = document.getElementById('ch-saturation');
	const chLightness = document.getElementById('ch-lightness');
	const samplesEl = document.getElementById('samples');
	const imageName = document.getElementById('image-name');
	const imageCanvas = document.getElementById('image-canvas');
	const imageCtx = imageCanvas.getContext('2d');
	const statUnique = document.getElementById('stat-unique');
	const statHc = document.getElementById('stat-hc');
	const hcNote = document.getElementById('hc-note');
	const hclNote = document.getElementById('hcl-note');
	const paletteDominant = document.getElementById('palette-dominant');
	const paletteAccents = document.getElementById('palette-accents');
	const paletteCopy = document.getElementById('palette-copy');
	const hueField = document.getElementById('replace-hue-field');
	const hueSlider = document.getElementById('replace-hue');
	const hueOutput = document.getElementById('replace-hue-value');
	hueSlider.style.setProperty(
		'--track',
		`linear-gradient(90deg, ${Array.from({ length: 13 }, (_, i) => `hsl(${i * 30} 100% 55%)`).join(', ')})`
	);

	const plot = new HclPlot(document.getElementById('image-hcl'), {
		label: 'HCL scatter plot of the unique colors in the analysed image',
		autoRotate: true,
	});
	const hcPlot = new HcPlot(
		document.getElementById('hc-wrap'),
		document.getElementById('hc-canvas'),
		document.getElementById('hc-tip')
	);

	const state = {
		original: null,
		processed: null,
		compare: 'processed',
		activeSample: 'sunset',
		replaceHue: 0,
	};

	// ── Sample images ────────────────────────────────────────────────────────

	function buildSampleThumb(sample) {
		const canvas = document.createElement('canvas');
		canvas.width = SAMPLE_W;
		canvas.height = SAMPLE_H;
		sample.draw(canvas.getContext('2d'), SAMPLE_W, SAMPLE_H);
		return canvas.toDataURL('image/jpeg', 0.82);
	}

	function sampleThumb(sample) {
		return sample.src || buildSampleThumb(sample);
	}

	SAMPLES.forEach((sample) => {
		const button = document.createElement('button');
		button.type = 'button';
		button.className = 'sample';
		button.dataset.sample = sample.id;
		button.setAttribute('aria-pressed', 'true');

		const img = document.createElement('img');
		img.alt = '';
		img.src = sampleThumb(sample);
		const label = document.createElement('span');
		label.textContent = sample.name;

		button.appendChild(img);
		button.appendChild(label);
		button.addEventListener('click', () => loadSample(sample.id));
		samplesEl.appendChild(button);
	});

	function syncSampleButtons() {
		samplesEl.querySelectorAll('.sample').forEach((button) => {
			const active = button.dataset.sample === state.activeSample;
			button.classList.toggle('is-active', active);
			button.setAttribute('aria-pressed', String(active));
		});
	}

	// ── Preview ──────────────────────────────────────────────────────────────

	function setCompare(mode) {
		state.compare = mode;
		compareButtons.forEach((button) => {
			const active = button.dataset.compare === mode;
			button.classList.toggle('is-active', active);
			button.setAttribute('aria-pressed', String(active));
		});
		paintPreview();
	}

	function paintPreview() {
		if (!state.original || !state.processed) return;
		imageCtx.putImageData(state.compare === 'original' ? state.original : state.processed, 0, 0);
	}

	/**
	 * Read the pixels of a source canvas and make it the active image.
	 * Returns false (after toasting) when the pixels cannot be read, e.g. for
	 * an SVG that taints the canvas with external references.
	 */
	function setSource(canvas, name, fullName = name) {
		let original;
		try {
			original = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
		} catch (error) {
			console.error('Could not read image pixels', error);
			showToast('Could not read that image');
			return false;
		}
		const width = canvas.width;
		const height = canvas.height;
		state.original = original;
		// A new image starts with its own dominant hue as the replacement.
		state.replaceHue = dominantHue(original.data);
		syncHueSlider();
		imageCanvas.width = width;
		imageCanvas.height = height;
		imageName.textContent = name;
		imageName.title = fullName;
		setCompare('processed');
		render();
		return true;
	}

	function paletteSwatch(entry, className) {
		const hex = rgbToHex(entry.rgb);
		const button = document.createElement('button');
		button.type = 'button';
		button.className = className;
		button.style.background = hex;
		button.title = `${hex.toUpperCase()} · ${(entry.share * 100).toFixed(entry.share < 0.1 ? 1 : 0)}%`;
		button.setAttribute('aria-label', `Copy ${hex.toUpperCase()}`);
		button.addEventListener('click', () => copyText(hex, `Copied ${hex}`));
		return button;
	}

	let paletteHexes = [];

	function renderPalette(palette) {
		paletteHexes = [...palette.dominant, ...palette.accents].map((entry) => rgbToHex(entry.rgb));
		paletteCopy.disabled = !paletteHexes.length;
		paletteDominant.replaceChildren(
...palette.dominant.map((entry) => paletteSwatch(entry, 'palette-bar__swatch'))
		);
		paletteAccents.replaceChildren(...palette.accents.map((entry) => paletteSwatch(entry, 'palette-chips__swatch')));
		paletteAccents.hidden = !palette.accents.length;
	}

	function render() {
		if (!state.original) return;
		const original = state.original;
		const processed = processPixels(original.data, original.width, original.height, {
			hue: chHue.checked,
			replaceHue: state.replaceHue,
			saturation: chSaturation.checked,
			lightness: chLightness.checked,
		});
		state.processed = new ImageData(processed.data, processed.width, processed.height);
		paintPreview();

		const analysis = analyzePixels(processed.data);
		statUnique.textContent = formatCount(analysis.uniqueCount);
		statHc.textContent = formatCount(analysis.hcTotal);

		renderPalette(extractPalette(processed.data));

		const plotted = plot.setPoints(analysis.pixels);
		hcPlot.setPoints(analysis.hcPoints);

		const shownHc = analysis.hcPoints.length;
		setNote(
			hcNote,
			shownHc < analysis.hcTotal
				? `Showing ${formatCount(shownHc)} of ${formatCount(analysis.hcTotal)} hue–chroma pairs`
				: ''
		);
		setNote(
			hclNote,
			plotted.plotted < plotted.total
				? `Showing ${formatCount(plotted.plotted)} of ${formatCount(plotted.total)} unique colors`
				: ''
		);
	}

	// ── Loading images ───────────────────────────────────────────────────────

	async function loadSample(id) {
		const sample = SAMPLES.find((item) => item.id === id) || SAMPLES[0];
		const canvas = await renderSample(sample);
		if (!canvas) {
			showToast('Could not load that sample');
			return;
		}
		if (!setSource(canvas, `Sample · ${sample.name}`, sample.credit || sample.name)) return;
		state.activeSample = sample.id;
		syncSampleButtons();
	}

	function loadFile(file) {
		if (!file) return;
		if (file.type && !file.type.startsWith('image/')) {
			showToast('That file is not an image');
			return;
		}
		const url = URL.createObjectURL(file);
		const img = new Image();
		img.onload = () => {
			try {
				const naturalW = img.naturalWidth || 0;
				const naturalH = img.naturalHeight || 0;
				if (!naturalW || !naturalH) {
					showToast('Could not read that image');
					return;
				}
				const scale = Math.min(1, MAX_DIM / Math.max(naturalW, naturalH));
				const width = Math.max(1, Math.round(naturalW * scale));
				const height = Math.max(1, Math.round(naturalH * scale));
				const canvas = document.createElement('canvas');
				canvas.width = width;
				canvas.height = height;
				const ctx = canvas.getContext('2d');
				ctx.imageSmoothingEnabled = true;
				ctx.imageSmoothingQuality = 'high';
				ctx.drawImage(img, 0, 0, width, height);
				if (!setSource(canvas, truncateName(file.name), file.name)) return;
				state.activeSample = null;
				syncSampleButtons();
			} catch (error) {
				console.error('Could not draw uploaded image', error);
				showToast('Could not read that image');
			} finally {
				URL.revokeObjectURL(url);
			}
		};
		img.onerror = () => {
			URL.revokeObjectURL(url);
			showToast('Could not read that image');
		};
		img.src = url;
	}

	function truncateName(name) {
		return name.length > 34 ? `${name.slice(0, 31)}…` : name;
	}

	// ── Events ───────────────────────────────────────────────────────────────

	fileInput.addEventListener('change', () => {
		const file = fileInput.files && fileInput.files[0];
		loadFile(file);
		fileInput.value = '';
	});

	let dragDepth = 0;
	dropzone.addEventListener('dragenter', (event) => {
		event.preventDefault();
		dragDepth++;
		dropzone.classList.add('is-dragging');
	});
	dropzone.addEventListener('dragover', (event) => {
		event.preventDefault();
		if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
	});
	dropzone.addEventListener('dragleave', () => {
		dragDepth = Math.max(0, dragDepth - 1);
		if (!dragDepth) dropzone.classList.remove('is-dragging');
	});
	dropzone.addEventListener('drop', (event) => {
		event.preventDefault();
		dragDepth = 0;
		dropzone.classList.remove('is-dragging');
		const file = event.dataTransfer && event.dataTransfer.files && event.dataTransfer.files[0];
		loadFile(file);
	});

	compareButtons.forEach((button) => {
		button.addEventListener('click', () => setCompare(button.dataset.compare));
	});

	paletteCopy.addEventListener('click', () => {
		if (paletteHexes.length) copyText(paletteHexes.join(' '), `Copied ${paletteHexes.length} colors`);
	});

	function syncHueSlider() {
		hueSlider.value = String(Math.round(state.replaceHue));
		hueOutput.textContent = `${Math.round(state.replaceHue)}°`;
		hueField.classList.toggle('is-replacing', !chHue.checked);
	}

	hueSlider.addEventListener('input', () => {
		state.replaceHue = Number(hueSlider.value);
		hueOutput.textContent = `${Math.round(state.replaceHue)}°`;
		render();
	});

	chHue.addEventListener('change', () => {
		syncHueSlider();
		render();
	});
	[chSaturation, chLightness].forEach((input) => input.addEventListener('change', render));

	// ── Boot ─────────────────────────────────────────────────────────────────

	syncSampleButtons();
	loadSample('sunset');

	return {
		setActive(active) {
			plot.setActive(active);
			hcPlot.setActive(active);
		},
	};
}
