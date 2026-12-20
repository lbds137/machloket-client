// Pure CDN quota-recovery helpers shared only between service.ts and its unit tests.
// Never import this module from page entrypoints: Vite enforces that the built service.js
// stays self-contained (zero runtime chunk imports).

export function isQuotaExceededError(error: unknown): boolean {
	return (
		error instanceof DOMException && (error.name === "QuotaExceededError" || error.code === 22)
	);
}

export type CdnPutResult =
	{stored: true} | {stored: false; nextOpaqueCap: number; evictNow: boolean; scheduleSave: boolean};

export async function putCdnResponseWithQuotaFallback(
	cache: Pick<Cache, "put">,
	key: URL | string,
	response: Response,
	opts: {isOpaque: boolean; opaqueCount: number; preEvicted: boolean},
): Promise<CdnPutResult> {
	try {
		await cache.put(key, response);
		return {stored: true};
	} catch (error) {
		void response.body?.cancel().catch(() => undefined);
		if (isQuotaExceededError(error)) {
			// Halving (or zeroing) cdnMaxOpaqueEntries persists for the rest of this worker
			// lifetime until clearCdnCache() or a worker restart recomputes the cap.
			if (opts.opaqueCount > 0) {
				return {
					stored: false,
					nextOpaqueCap: Math.floor(opts.opaqueCount / 2),
					evictNow: true,
					scheduleSave: true,
				};
			}
			if (opts.isOpaque) {
				return {
					stored: false,
					nextOpaqueCap: 0,
					evictNow: false,
					scheduleSave: opts.preEvicted,
				};
			}
		}
		throw error;
	}
}
