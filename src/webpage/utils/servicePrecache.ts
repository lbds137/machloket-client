// Pure precache/sizing helpers shared only between service.ts and its unit tests.
// Never import this module from page entrypoints: Vite enforces that the built service.js
// stays self-contained (zero runtime chunk imports).

export const PRECACHE_BODY_TIMEOUT_MIN_MS = 60_000;
export const PRECACHE_BODY_TIMEOUT_MAX_MS = 180_000;
export const PRECACHE_MIN_BYTES_PER_SEC = 16_000;

export function parseContentLength(res: Response): number | undefined {
	// Content-Length measures wire-encoded bytes, whereas Cache Storage / blob() measure the
	// decoded payload; ignore Content-Length on compressed responses so we measure blob().size.
	const encoding = res.headers.get("content-encoding")?.trim().toLowerCase();
	if (encoding && encoding !== "identity") return undefined;
	const header = res.headers.get("content-length");
	if (header !== null && /^\d+$/.test(header.trim())) {
		const parsed = Number(header.trim());
		if (Number.isSafeInteger(parsed) && parsed >= 0) return parsed;
	}
	return undefined;
}

export function precacheBodyTimeoutMs(contentLength: number | undefined): number {
	const scaledMs =
		contentLength !== undefined
			? Math.ceil((contentLength / PRECACHE_MIN_BYTES_PER_SEC) * 1000)
			: PRECACHE_BODY_TIMEOUT_MIN_MS;
	return Math.max(PRECACHE_BODY_TIMEOUT_MIN_MS, Math.min(PRECACHE_BODY_TIMEOUT_MAX_MS, scaledMs));
}
