// Build-time configuration helpers (vite.config.js). Node-safe: touches no DOM.

/** Resolves the build revision embedded in `/getupdates`, `service.js`, and the AGPL source link.
 * Explicit `VER` wins; otherwise Railway's auto-injected `RAILWAY_GIT_COMMIT_SHA`, then git HEAD,
 * then `"dev"`. */
export function resolveBuildVersion(
	env: Record<string, string | undefined>,
	gitHead: () => string | undefined,
): string {
	const ver = env.VER?.trim();
	if (ver) return ver;
	const railwaySha = env.RAILWAY_GIT_COMMIT_SHA?.trim();
	if (railwaySha) return railwaySha;
	return gitHead()?.trim() || "dev";
}

/** Validates and normalizes `MACHLOKET_PUBLIC_ORIGIN` (e.g. `https://machloket.chat`).
 * Returns undefined when unset/blank; throws on non-http(s), paths, queries, fragments, or auth. */
export function normalizePublicOrigin(raw: string | undefined): string | undefined {
	const trimmed = raw?.trim();
	if (!trimmed) return undefined;
	if (/\s/.test(trimmed) || !URL.canParse(trimmed)) {
		throw new Error(`MACHLOKET_PUBLIC_ORIGIN must be an http(s) origin, got: ${trimmed}`);
	}
	const parsed = new URL(trimmed);
	if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
		throw new Error(`MACHLOKET_PUBLIC_ORIGIN must be an http(s) origin, got: ${trimmed}`);
	}
	if (parsed.username || parsed.password) {
		throw new Error(`MACHLOKET_PUBLIC_ORIGIN must not embed credentials: ${trimmed}`);
	}
	if (parsed.pathname !== "/" || parsed.search || parsed.hash || /[?#]/.test(trimmed)) {
		throw new Error(
			`MACHLOKET_PUBLIC_ORIGIN must be a bare origin with no path, ? or #: ${trimmed}`,
		);
	}
	return parsed.origin;
}

/** Rewrites root-relative `og:image` meta tags (`/path`) to absolute URLs against `publicOrigin`
 * so link unfurlers can fetch social preview cards on hosted builds (TASK-50). */
export function resolveOgImageUrls(html: string, publicOrigin: string | undefined): string {
	const origin = normalizePublicOrigin(publicOrigin);
	if (!origin) return html;
	return html.replace(/<meta\b[^>]*>/gi, (tag) => {
		if (!/\bproperty\s*=\s*(?:"og:image"|'og:image')/i.test(tag)) return tag;
		return tag.replace(
			/(\bcontent\s*=\s*)(["'])(\/(?!\/)[^"']*)\2/i,
			(_match, prefix: string, quote: string, path: string) =>
				`${prefix}${quote}${origin}${path}${quote}`,
		);
	});
}
