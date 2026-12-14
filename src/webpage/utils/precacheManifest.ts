// Build-time filter for dist/webpage/files.json (vite.config.js).
// Excludes optional large packs (emoji fonts ~39 MB, landing-page screenshots ~0.7 MB),
// host config, crawler files, and service-worker metadata so app updates stay small on
// mobile data while still caching optional assets on demand when requested (TASK-42).
// Build-time only: the app and service worker never import this module.

export type PrecacheTree = {
	[key: string]: string | PrecacheTree;
};

/** Top-level dist entries excluded from the SW precache manifest (`files.json`). */
export const PRECACHE_EXCLUDED_ROOT_ENTRIES: ReadonlySet<string> = new Set([
	// Host config (Cloudflare Pages / static hosts do not serve these as app files).
	"_headers",
	"_redirects",
	// Optional emoji font packs (~39 MB): loaded and cached on demand only if chosen in settings.
	"emoji",
	// Marketing landing-page screenshots (~0.7 MB): cached on demand if `/` is visited.
	"home",
	"features",
	// SW update marker & manifest: getfile always fetches these no-store, and precaching
	// /getupdates inside downloadAllFiles would write the marker before downloads complete.
	"getupdates",
	"files.json",
	// Service worker script itself: managed by the browser's SW registration lifecycle.
	"service.js",
	"service.js.map",
	// Crawler metadata: never needed by the offline app.
	"robots.txt",
	"sitemap.xml",
]);

/** Returns a shallow copy of the root dist file tree without excluded top-level entries. */
export function prunePrecacheTree(tree: PrecacheTree): PrecacheTree {
	const out: PrecacheTree = {};
	for (const [key, value] of Object.entries(tree)) {
		if (!PRECACHE_EXCLUDED_ROOT_ENTRIES.has(key)) {
			out[key] = value;
		}
	}
	return out;
}
