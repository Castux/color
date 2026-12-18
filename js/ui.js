import { normalizeHex, clamp255, clamp } from './color.js';

let toastTimer = 0;

/** Tooltip markup shared by the 2D and 3D plots. */
export function tipHtml(rgb, hclValues) {
	const r = Math.round(clamp255(rgb[0]));
	const g = Math.round(clamp255(rgb[1]));
	const b = Math.round(clamp255(rgb[2]));
	let html = `<span class="plot-tip__row"><i class="plot-tip__swatch" style="background:rgb(${r}, ${g}, ${b})"></i><strong>rgb(${r}, ${g}, ${b})</strong></span>`;
	if (hclValues) {
		const [h, c, l] = hclValues;
		html += `<span class="plot-tip__meta">H ${Math.round(h * 360)}° · C ${c.toFixed(2)} · L ${l.toFixed(2)}</span>`;
	}
	return html;
}

/**
 * Position a .plot-tip inside its container, keeping the whole bubble on
 * screen horizontally. `x`/`y` are relative to the positioned container.
 */
export function positionTip(tip, x, y, containerWidth) {
	const half = tip.offsetWidth / 2;
	const min = Math.min(half + 4, containerWidth / 2);
	const max = Math.max(containerWidth - half - 4, containerWidth / 2);
	tip.style.left = `${clamp(x, min, max)}px`;
	tip.style.top = `${y}px`;
	tip.classList.toggle('plot-tip--below', y < 78);
}

/**
 * Make a container of [role="radio"] buttons behave like a native radio group:
 * roving tabindex (only the checked radio is tabbable) plus Arrow / Home / End
 * navigation. Expects each button to carry aria-checked="true|false"; clicking
 * the newly focused button is left to the caller's existing click handler.
 */
export function bindRadiogroup(container) {
	const buttons = () => Array.from(container.querySelectorAll('[role="radio"]'));
	const sync = () => {
		for (const button of buttons()) {
			button.tabIndex = button.getAttribute('aria-checked') === 'true' ? 0 : -1;
		}
	};
	sync();

	const observer = new MutationObserver(sync);
	observer.observe(container, { subtree: true, attributes: true, attributeFilter: ['aria-checked'] });

	container.addEventListener('keydown', (event) => {
		if (!['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
		const list = buttons();
		const current = list.indexOf(document.activeElement);
		if (current === -1) return;
		event.preventDefault();

		let next;
		if (event.key === 'Home') next = 0;
		else if (event.key === 'End') next = list.length - 1;
		else {
			const delta = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : -1;
			next = (current + delta + list.length) % list.length;
		}

		const target = list[next];
		target.focus();
		target.click();
	});
}

export function showToast(message) {
	const toast = document.getElementById('toast');
	if (!toast) return;
	toast.textContent = message;
	toast.classList.add('is-visible');
	clearTimeout(toastTimer);
	toastTimer = setTimeout(() => toast.classList.remove('is-visible'), 1900);
}

export async function copyText(text, okMessage) {
	try {
		if (navigator.clipboard && window.isSecureContext) {
			await navigator.clipboard.writeText(text);
		} else {
			const area = document.createElement('textarea');
			area.value = text;
			area.setAttribute('readonly', '');
			area.style.position = 'fixed';
			area.style.opacity = '0';
			document.body.appendChild(area);
			area.select();
			document.execCommand('copy');
			area.remove();
		}
		if (okMessage) showToast(okMessage);
	} catch (error) {
		showToast('Could not copy to clipboard');
	}
}

/**
 * A swatch + hex text input combo. Returns { el, get(), set(hex), setName(name) }.
 */
export function createColorField({ value = '#000000', name = 'Color', onChange }) {
	const el = document.createElement('div');
	el.className = 'stop';

	const swatch = document.createElement('label');
	swatch.className = 'stop__swatch';
	swatch.style.setProperty('--c', value);

	const picker = document.createElement('input');
	picker.type = 'color';
	picker.value = value;
	picker.setAttribute('aria-label', `${name} color picker`);

	const meta = document.createElement('div');
	meta.className = 'stop__meta';

	const nameEl = document.createElement('span');
	nameEl.className = 'stop__name';
	nameEl.textContent = name;

	const hex = document.createElement('input');
	hex.type = 'text';
	hex.className = 'stop__hex';
	hex.value = value.toUpperCase();
	hex.maxLength = 7;
	hex.spellcheck = false;
	hex.autocomplete = 'off';
	hex.setAttribute('aria-label', `${name} hex value`);

	swatch.appendChild(picker);
	meta.appendChild(nameEl);
	meta.appendChild(hex);
	el.appendChild(swatch);
	el.appendChild(meta);

	function apply(hexValue) {
		picker.value = hexValue;
		swatch.style.setProperty('--c', hexValue);
	}

	picker.addEventListener('input', () => {
		const next = picker.value.toLowerCase();
		hex.value = next.toUpperCase();
		swatch.style.setProperty('--c', next);
		onChange?.(next);
	});

	hex.addEventListener('input', () => {
		let text = hex.value.trim();
		if (text && !text.startsWith('#')) text = `#${text}`;
		const valid = normalizeHex(text);
		if (valid) {
			apply(valid);
			onChange?.(valid);
		}
	});

	const commit = () => {
		const valid = normalizeHex(hex.value);
		if (valid) {
			apply(valid);
			hex.value = valid.toUpperCase();
			onChange?.(valid);
		} else {
			hex.value = picker.value.toUpperCase();
		}
	};

	hex.addEventListener('blur', commit);
	hex.addEventListener('keydown', (event) => {
		if (event.key === 'Enter') {
			event.preventDefault();
			hex.blur();
		}
	});

	return {
		el,
		picker,
		hex,
		get: () => picker.value.toLowerCase(),
		set(next) {
			const valid = normalizeHex(next) || '#000000';
			apply(valid);
			hex.value = valid.toUpperCase();
		},
		setName(nextName) {
			nameEl.textContent = nextName;
			picker.setAttribute('aria-label', `${nextName} color picker`);
			hex.setAttribute('aria-label', `${nextName} hex value`);
		},
	};
}
