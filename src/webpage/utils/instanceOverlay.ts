// A deployment's own instances, merged into the public instance list at build and dev-serve
// time (vite.config.js). The public `public/instances.json` stays generic; a deployment that
// keeps its own list in the git-ignored `docs/local/instances.json`, or names its server in
// MACHLOKET_DEFAULT_INSTANCE_URL, gets those entries first, so the picker's default (the first
// entry matching the page's scheme, getDefaultInstanceUrl) is its own instance. Build-time
// only: the app never imports this.

export type ListedInstance = {
	name: string;
	url: string;
	icon?: string;
	description?: string;
};

/** One spelling per server: "HTTPS://X.example:443/" and "https://x.example" name the same one. */
function plainUrl(url: URL) {
	return (url.origin + url.pathname).replace(/\/+$/, "");
}

/** The overlay's entries first, then the public ones whose URL the overlay doesn't already
 * list (the overlay's entry wins a shared URL). No overlay: the public list, unchanged. */
export function mergeInstanceLists<T extends ListedInstance>(
	publicList: T[],
	overlay: ListedInstance[] | undefined,
): ListedInstance[] {
	if (overlay === undefined) return publicList;
	if (
		!Array.isArray(overlay) ||
		!overlay.every(
			(entry) =>
				entry && typeof entry.name === "string" && typeof entry.url === "string" && entry.url,
		)
	) {
		throw new Error("The instance overlay must be a list of {name, url} entries");
	}
	const key = (url: string) => (URL.canParse(url) ? plainUrl(new URL(url)) : url);
	const own = new Set(overlay.map((entry) => key(entry.url)));
	return [...overlay, ...publicList.filter((entry) => !own.has(key(entry.url)))];
}

/** Build-time default instance from environment variables (for container/CI builds where
 * git-ignored `docs/local/instances.json` is absent). Unset or blank returns undefined. */
export function envInstanceOverlay(
	env: Record<string, string | undefined>,
): ListedInstance[] | undefined {
	const rawUrl = env.MACHLOKET_DEFAULT_INSTANCE_URL?.trim();
	if (!rawUrl) return undefined;
	if (/\s/.test(rawUrl) || !URL.canParse(rawUrl)) {
		throw new Error(`MACHLOKET_DEFAULT_INSTANCE_URL must be an http(s) URL, got: ${rawUrl}`);
	}
	const parsed = new URL(rawUrl);
	if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
		throw new Error(`MACHLOKET_DEFAULT_INSTANCE_URL must be an http(s) URL, got: ${rawUrl}`);
	}
	if (parsed.username || parsed.password) {
		throw new Error(`MACHLOKET_DEFAULT_INSTANCE_URL must not embed credentials: ${rawUrl}`);
	}
	if (parsed.search || parsed.hash || /[?#]/.test(rawUrl)) {
		throw new Error(`MACHLOKET_DEFAULT_INSTANCE_URL must not carry ? or #: ${rawUrl}`);
	}
	const url = plainUrl(parsed);
	const name = env.MACHLOKET_DEFAULT_INSTANCE_NAME?.trim() || parsed.hostname;
	const description = env.MACHLOKET_DEFAULT_INSTANCE_DESCRIPTION?.trim();
	const entry: ListedInstance = {name, icon: "/logo.svg", url};
	if (description) entry.description = description;
	return [entry];
}

/** What a build serves as `/instances.json`: the environment's default instance, then the
 * `docs/local/instances.json` entries, then the public list. A build that names its own server
 * is a hosted one, where the public `{hostname}` entry would point at the web host itself, so
 * it is left out; `{hostname}` entries the deployment lists in its own file stay. */
export function servedInstanceList(
	publicList: ListedInstance[],
	fileOverlay: ListedInstance[] | undefined,
	env: Record<string, string | undefined>,
): ListedInstance[] {
	const envOverlay = envInstanceOverlay(env);
	const bundled = envOverlay
		? publicList.filter((entry) => !entry.url.includes("{hostname}"))
		: publicList;
	return mergeInstanceLists(mergeInstanceLists(bundled, fileOverlay), envOverlay);
}
