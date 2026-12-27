interface ImportMetaEnv {
	/** Vite sets this: true on the dev server (and in tests), false in a production build. */
	readonly DEV: boolean;
	/** Vite sets this to the mode it runs in: "test" under Vitest, "development" on the dev
	 * server, "production" in a build (vite/client's types are not loaded here, so this file
	 * hand-declares the fields the app reads — DEV above, and MODE for the D3 follower's
	 * production-only registration). */
	readonly MODE: string;
	/** Vitest sets this in node/jsdom runs (undefined in Vitest browser builds; use MODE !== "test"). */
	readonly VITEST?: boolean;
}

interface ImportMeta {
	readonly env: ImportMetaEnv;
}

/** The build revision, injected by vite.config.js (`define`); service.ts logs it so a new
 * build's service.js differs byte-wise and the browser reinstalls the worker. */
declare const __BUILD_REVISION__: string;

/** Where this build's source is published, at the build's revision (vite.config.js, from
 * utils/sourceOffer.ts); Client information links it. */
declare const __SOURCE_URL__: string;

/** True when built for a hosted single-instance deployment (`MACHLOKET_DEFAULT_INSTANCE_URL`). */
declare const __HOSTED_BUILD__: boolean;

/** Vite bundles the module (with its imports) as its own script and returns that file's URL:
 * how a worklet is shipped as code the Content-Security-Policy's script-src 'self' allows. */
declare module "*?worker&url" {
	const url: string;
	export default url;
}
