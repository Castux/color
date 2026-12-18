import { initCube } from './cube.js';
import { initAnalyzer } from './analyzer.js';
import { initGradient } from './gradient.js';
import { initBlend } from './blend.js';
import { showToast } from './ui.js';
import { supportsWebGL } from './webgl.js';

const VIEWS = {
	cube: { init: initCube, title: 'Cube explorer' },
	image: { init: initAnalyzer, title: 'Image palette analyser' },
	gradient: { init: initGradient, title: 'Color interpolation' },
	blend: { init: initBlend, title: 'Blend modes' },
};

const instances = {};
// Views that failed to initialise: we don't retry, because a partial init may
// already have appended DOM nodes, and WebGL support rarely appears mid-session.
const failures = new Set();
const views = Array.from(document.querySelectorAll('.view'));
const tabs = Array.from(document.querySelectorAll('.tab'));

function showViewFallback(viewEl, title, message) {
	if (!viewEl || viewEl.querySelector('.view-fallback')) return;
	const box = document.createElement('div');
	box.className = 'view-fallback';
	box.setAttribute('role', 'alert');
	const heading = document.createElement('strong');
	heading.textContent = title;
	const text = document.createElement('span');
	text.textContent = message;
	box.append(heading, text);
	viewEl.querySelector('.view-head')?.after(box);
}

function currentViewName() {
	const name = window.location.hash.replace(/^#/, '');
	return Object.prototype.hasOwnProperty.call(VIEWS, name) ? name : 'cube';
}

function activate(name, { initial = false } = {}) {
	if (!Object.prototype.hasOwnProperty.call(VIEWS, name)) name = 'cube';
	const viewEl = views.find((view) => view.dataset.view === name);

	views.forEach((view) => {
		const active = view.dataset.view === name;
		view.classList.toggle('is-active', active);
		view.setAttribute('aria-hidden', String(!active));
	});

	tabs.forEach((tab) => {
		const active = tab.dataset.view === name;
		tab.classList.toggle('is-active', active);
		if (active) tab.setAttribute('aria-current', 'page');
		else tab.removeAttribute('aria-current');
	});

	document.title = `${VIEWS[name].title} · Color Lab`;

	// Initialise the view lazily so its canvases are measured while visible.
	if (!instances[name] && !failures.has(name)) {
		if (!supportsWebGL()) {
			failures.add(name);
			showViewFallback(
				viewEl,
				'WebGL is needed for this tool',
				'Your browser could not create a WebGL context. Enable hardware acceleration (or WebGL) in your browser settings, then reload the page.'
			);
		} else {
			try {
				instances[name] = VIEWS[name].init();
			} catch (error) {
				console.error(`Failed to initialise the ${name} view`, error);
				failures.add(name);
				showViewFallback(viewEl, 'This tool could not start', 'Something went wrong while setting it up. Reload the page to try again.');
				showToast('Something went wrong while loading this tool');
			}
		}
	}

	Object.entries(instances).forEach(([key, instance]) => {
		instance?.setActive?.(key === name);
	});

	if (!initial) window.scrollTo(0, 0);
}

tabs.forEach((tab) => {
	tab.addEventListener('click', () => {
		if (tab.dataset.view === currentViewName()) window.scrollTo({ top: 0, behavior: 'smooth' });
	});
});

window.addEventListener('hashchange', () => activate(currentViewName()));

activate(currentViewName(), { initial: true });
