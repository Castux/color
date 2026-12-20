// Automatic palette extraction for the image analyser.
//
// Colors are clustered with k-means (k-means++ seeding, fixed seed so the same
// image always gives the same palette) in OKLab, where distances roughly match
// how different two colors look. The clusters then feed two lists:
//
//   dominant – the most prevalent colors, largest cluster first; clusters that
//              look alike are merged so the list is not six shades of one color
//   accents  – small but vivid clusters that none of the dominant colors cover:
//              the pop of red on a blue photo, picked by chroma and by how far
//              they sit from everything already chosen
//
// Pure math, no DOM, so it runs under Node's test runner.

import { srgbToLinear } from './color.js';

const MAX_SAMPLES = 12000;
const CLUSTERS = 32;
const ITERATIONS = 14;
const VIVID_CLUSTERS = 12;
/** OKLab distance under which two colors count as the same color. */
const MERGE_DISTANCE = 0.075;
/** Minimum OKLab chroma for a color to qualify as an accent. */
const ACCENT_CHROMA = 0.06;
/** An accent must sit at least this far (OKLab) from every color already chosen. */
const ACCENT_DISTANCE = 0.06;
/** Accents must also differ from each other by at least this much, so the row stays varied. */
const ACCENT_SPACING = 0.09;
/** How much more chroma a color needs to count as an accent of a nearby color. */
const ACCENT_VIVIDNESS = 0.035;
/** Minimum share of pixels a cluster needs to be worth showing at all. */
const MIN_SHARE = 0.0008;
/** Below this share a color is an accent candidate rather than a dominant color. */
const DOMINANT_MIN_SHARE = 0.015;

/** sRGB bytes → OKLab [L, a, b]. */
export function rgbToOklab(r, g, b) {
	const lr = srgbToLinear(r / 255);
	const lg = srgbToLinear(g / 255);
	const lb = srgbToLinear(b / 255);
	const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
	const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
	const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);
	return [
		0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
		1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
		0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
	];
}

/** OKLab [L, a, b] → sRGB bytes (clamped, rounded). */
export function oklabToRgb(L, a, b) {
	const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
	const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
	const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
	const lin = [
		4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
		-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
		-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
	];
	return lin.map((v) => {
		const c = Math.min(1, Math.max(0, v));
		const e = c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
		return Math.round(e * 255);
	});
}

const dist2 = (p, q) => (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2 + (p[2] - q[2]) ** 2;
const chromaOf = (p) => Math.hypot(p[1], p[2]);

function mulberry32(seed) {
	let t = seed >>> 0;
	return () => {
		t = (t + 0x6d2b79f5) >>> 0;
		let x = Math.imul(t ^ (t >>> 15), 1 | t);
		x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
		return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
	};
}

/** Deterministic k-means in OKLab. Returns [{ lab, count }] for the non-empty clusters. */
function kMeans(points, k) {
	const n = points.length;
	const random = mulberry32(0x9e3779b9);
	const centers = [points[Math.floor(random() * n)].slice()];
	const nearest = new Float64Array(n).fill(Infinity);

	while (centers.length < k) {
		const last = centers[centers.length - 1];
		let total = 0;
		for (let i = 0; i < n; i++) {
			nearest[i] = Math.min(nearest[i], dist2(points[i], last));
			total += nearest[i];
		}
		if (total <= 1e-12) break;
		let pick = random() * total;
		let chosen = n - 1;
		for (let i = 0; i < n; i++) {
			pick -= nearest[i];
			if (pick <= 0) {
				chosen = i;
				break;
			}
		}
		centers.push(points[chosen].slice());
	}

	const assign = new Int32Array(n);
	for (let iteration = 0; iteration < ITERATIONS; iteration++) {
		const sums = centers.map(() => [0, 0, 0, 0]);
		let moved = false;
		for (let i = 0; i < n; i++) {
			let best = 0;
			let bestD = Infinity;
			for (let c = 0; c < centers.length; c++) {
				const d = dist2(points[i], centers[c]);
				if (d < bestD) {
					bestD = d;
					best = c;
				}
			}
			if (assign[i] !== best) moved = true;
			assign[i] = best;
			const s = sums[best];
			s[0] += points[i][0];
			s[1] += points[i][1];
			s[2] += points[i][2];
			s[3]++;
		}
		for (let c = 0; c < centers.length; c++) {
			const s = sums[c];
			if (s[3]) centers[c] = [s[0] / s[3], s[1] / s[3], s[2] / s[3]];
		}
		if (!moved && iteration > 0) break;
	}

	const counts = new Array(centers.length).fill(0);
	for (let i = 0; i < n; i++) counts[assign[i]]++;
	return centers.map((lab, c) => ({ lab, count: counts[c] })).filter((c) => c.count > 0);
}

/**
 * Extract a palette from RGBA bytes.
 *
 * @param {Uint8ClampedArray|Uint8Array} data
 * @param {{ dominant?: number, accents?: number }} [options]
 * @returns {{ dominant: {rgb: number[], share: number}[], accents: {rgb: number[], share: number}[] }}
 */
export function extractPalette(data, options = {}) {
	const wantDominant = options.dominant ?? 8;
	const wantAccents = options.accents ?? 6;

	const pixelCount = data.length / 4;
	const stride = Math.max(1, Math.floor(pixelCount / MAX_SAMPLES));
	const points = [];
	for (let p = 0; p < pixelCount; p += stride) {
		const i = p * 4;
		if (data[i + 3] < 128) continue;
		points.push(rgbToOklab(data[i], data[i + 1], data[i + 2]));
	}
	if (!points.length) return { dominant: [], accents: [] };

	const total = points.length;
	const clusters = kMeans(points, Math.min(CLUSTERS, total))
		.map((c) => ({ lab: c.lab, share: c.count / total }))
		.sort((x, y) => y.share - x.share);

	// Dominant: walk from the largest cluster, folding look-alikes into the
	// color they resemble (weighted centroid), and keep the biggest few.
	const merged = [];
	for (const cluster of clusters) {
		const twin = merged.find((m) => dist2(m.lab, cluster.lab) < MERGE_DISTANCE ** 2);
		if (twin) {
			const sum = twin.share + cluster.share;
			twin.lab = twin.lab.map((v, k) => (v * twin.share + cluster.lab[k] * cluster.share) / sum);
			twin.share = sum;
		} else {
			merged.push({ lab: cluster.lab.slice(), share: cluster.share });
		}
	}
	merged.sort((x, y) => y.share - x.share);
	const dominant = merged.filter((c, i) => i === 0 || c.share >= DOMINANT_MIN_SHARE).slice(0, wantDominant);

	// Accents: vivid colors the dominant list does not already cover. A color
	// qualifies if it is far from every color chosen so far, or close to one but
	// clearly more vivid than it (the saturated yellow next to a muddy ochre).
	// Each pick maximises chroma plus its distance to what is already chosen.
	const chosen = dominant.map((c) => c.lab);
	// Cluster the vivid pixels on their own, so a small patch of color is not
	// averaged away inside a big muted cluster.
	const vividPoints = points.filter((p) => chromaOf(p) >= ACCENT_CHROMA && p[0] > 0.2);
	const pool = vividPoints.length
		? kMeans(vividPoints, Math.min(VIVID_CLUSTERS, vividPoints.length))
				.map((c) => ({ lab: c.lab, share: c.count / total }))
				.filter((c) => c.share >= MIN_SHARE)
		: [];
	const accents = [];
	while (accents.length < wantAccents && pool.length) {
		let best = -1;
		let bestScore = -Infinity;
		pool.forEach((c, index) => {
			let away = Infinity;
			let nearest = null;
			for (const q of chosen) {
				const d = Math.sqrt(dist2(q, c.lab));
				if (d < away) {
					away = d;
					nearest = q;
				}
			}
			const vivid = nearest ? chromaOf(c.lab) - chromaOf(nearest) : Infinity;
			const distinct = away >= ACCENT_DISTANCE || (away >= ACCENT_DISTANCE / 2 && vivid >= ACCENT_VIVIDNESS);
			const awayFromAccents = accents.length
				? Math.sqrt(Math.min(...accents.map((q) => dist2(q.lab, c.lab))))
				: Infinity;
			const score = chromaOf(c.lab) + away;
			if (distinct && awayFromAccents >= ACCENT_SPACING && score > bestScore) {
				bestScore = score;
				best = index;
			}
		});
		if (best < 0) break;
		const [pick] = pool.splice(best, 1);
		accents.push(pick);
		chosen.push(pick.lab);
	}

	const toEntry = (c) => ({ rgb: oklabToRgb(c.lab[0], c.lab[1], c.lab[2]), share: c.share });
	return { dominant: dominant.map(toEntry), accents: accents.map(toEntry) };
}
