// Small WebGL capability helpers shared by the cube explorer and HclPlot.

let cachedSupport = null;

/** True when the browser can create a WebGL context (probed once and cached). */
export function supportsWebGL() {
	if (cachedSupport !== null) return cachedSupport;
	try {
		const probe = document.createElement('canvas');
		const gl = probe.getContext('webgl2') || probe.getContext('webgl');
		if (!gl) {
			cachedSupport = false;
		} else {
			gl.getExtension('WEBGL_lose_context')?.loseContext();
			cachedSupport = true;
		}
	} catch {
		cachedSupport = false;
	}
	return cachedSupport;
}
