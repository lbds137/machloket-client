import type {messageFrom, messageTo} from "./utils/serviceType";

// Registered as /service.js?notifications in the default mode (utils.ts, SW.register): it only
// shows and opens notifications (Android Chrome has no `new Notification`), and leaves fetches
// and caches alone. Without a fetch listener the browser doesn't route requests through it.
const notificationsOnly = new URL(self.location.href).searchParams.has("notifications");

// The worker sits at a stable URL, so its bytes are its identity: this line is what makes a
// new build's service.js differ (and the browser ever reinstall it). Not read by any logic.
console.log("[SW] build", __BUILD_REVISION__);

async function deleteoldcache() {
	await caches.delete("cache");
}
type files = {[key: string]: string | files};
const UPDATE_FETCH_TIMEOUT_MS = 15_000;
// Precache downloads use bounded concurrency (below Chromium's 6-connection HTTP/1.1 per-host
// cap) and a separate body budget after headers arrive (TTFB still fails fast at
// UPDATE_FETCH_TIMEOUT_MS): compressed responses without usable Content-Length get the 60 s
// floor, while larger known-length responses scale up to 180 s on slow links.
const PRECACHE_CONCURRENCY = 4;
const PRECACHE_BODY_TIMEOUT_MIN_MS = 60_000;
const PRECACHE_BODY_TIMEOUT_MAX_MS = 180_000;
const PRECACHE_MIN_BYTES_PER_SEC = 16_000;
async function getAllFiles() {
	const files = await fetch(new URL("/files.json", self.location.origin).href, {
		cache: "no-store",
		signal: AbortSignal.timeout(UPDATE_FETCH_TIMEOUT_MS),
	});
	const json: files = await files.json();
	return json;
}
function collectFilePaths(path: string, json: files, out: string[] = []): string[] {
	for (const [name, thing] of Object.entries(json)) {
		const lpath = path + "/" + name;
		if (typeof thing === "string") {
			if (lpath.endsWith(".map") && !dev) {
				continue;
			}
			out.push(lpath);
		} else if (thing && typeof thing === "object") {
			collectFilePaths(lpath, thing, out);
		}
	}
	return out;
}
async function downloadPrecacheFile(lpath: string, batchSignal: AbortSignal): Promise<void> {
	const targetUrl = new URL(lpath, self.location.origin);
	if (targetUrl.origin !== self.location.origin) return;
	if (batchSignal.aborted) {
		throw batchSignal.reason ?? new DOMException("Precache aborted", "AbortError");
	}
	const ac = new AbortController();
	const onBatchAbort = () => ac.abort(batchSignal.reason);
	batchSignal.addEventListener("abort", onBatchAbort, {once: true});
	let timer = setTimeout(() => ac.abort(), UPDATE_FETCH_TIMEOUT_MS);
	try {
		const res = await fetch(lpath, {signal: ac.signal});
		clearTimeout(timer);
		// Awaited so the marker write cannot outrun the cache writes, and ok-guarded:
		// a 404/500 for a listed file must not be cached as that file's shell.
		if (!res.ok) {
			void res.body?.cancel().catch(() => undefined);
			return;
		}
		const contentLength = parseContentLength(res);
		const scaledMs =
			contentLength !== undefined
				? Math.ceil((contentLength / PRECACHE_MIN_BYTES_PER_SEC) * 1000)
				: PRECACHE_BODY_TIMEOUT_MIN_MS;
		const bodyTimeoutMs = Math.max(
			PRECACHE_BODY_TIMEOUT_MIN_MS,
			Math.min(PRECACHE_BODY_TIMEOUT_MAX_MS, scaledMs),
		);
		timer = setTimeout(() => ac.abort(), bodyTimeoutMs);
		await putInCache(targetUrl, res, false, undefined, true);
		if (ac.signal.aborted) {
			throw ac.signal.reason ?? new DOMException("Precache body timeout", "AbortError");
		}
	} finally {
		clearTimeout(timer);
		batchSignal.removeEventListener("abort", onBatchAbort);
	}
}
async function downloadAllFiles() {
	const json = await getAllFiles();
	const paths = collectFilePaths("", json);
	const batchAc = new AbortController();
	let nextIndex = 0;
	const workerCount = Math.min(PRECACHE_CONCURRENCY, paths.length);
	const results = await Promise.allSettled(
		Array.from({length: workerCount}, async () => {
			while (!batchAc.signal.aborted && nextIndex < paths.length) {
				const lpath = paths[nextIndex++];
				try {
					await downloadPrecacheFile(lpath, batchAc.signal);
				} catch (e) {
					batchAc.abort(e);
					throw e;
				}
			}
		}),
	);
	const failed = results.find((r): r is PromiseRejectedResult => r.status === "rejected");
	if (failed) {
		throw failed.reason;
	}
}
// Navigation requests carry redirect: "manual", so responding with a redirected Response
// (e.g. a clean-URL host 308-redirecting /app.html -> /app during precache) causes a browser
// network error. Re-wrap redirected responses without the flag before caching or returning.
function cleanRedirectedResponse(res: Response): Response {
	if (!res.redirected) return res;
	return new Response(res.body, {
		status: res.status,
		statusText: res.statusText,
		headers: res.headers,
	});
}
const CDN_CACHE_NAME = "cdn";
const APP_CACHE_NAME = "cache";
const STORAGE_CACHE_NAME = "save";
const STORAGE_CACHE_KEY = "/save";
const MODE_CACHE_KEY = "/mode";
const DISABLED_REV_KEY = "/disabled-rev";
const CDN_MAX_BYTES = 100_000_000;
// Chromium pads each opaque Cache Storage entry by ~6–7 MB against origin quota (side-channel
// mitigation), while Chromium Incognito / ephemeral contexts enforce ~500–950 MB despite reporting
// ~10 GB from navigator.storage.estimate(). Most cross-origin <img> loads (avatars, attachments)
// are no-cors -> opaque (switching them to crossOrigin="anonymous" would break CDNs without CORS
// headers). A default cap of 64 (~384–448 MB padded, actual disk a few MB) covers a busy channel
// + sidebar working set while staying inside Incognito limits; smaller reported quotas scale it
// down to 25% of origin quota, and QuotaExceededError shrinks it dynamically.
const CDN_OPAQUE_PADDED_ESTIMATE_BYTES = 7_000_000;
const CDN_OPAQUE_QUOTA_FRACTION = 0.25;
const CDN_MAX_OPAQUE_ENTRIES_DEFAULT = 64;
const SW_STORAGE_SAVE_BATCH_MS = 250;
// Per-port attempt timeout before falling back to another live tab (within the 5 s overall budget).
const REFRESH_PORT_TIMEOUT_MS = 1500;
// Ephemeral attachment signature params stripped from CDN cache keys while keeping byte-changing
// params (size, keep_aspect_ratio, animated, etc.) intact (TASK-219). Query params are sorted so
// equivalent CDN URLs with reordered params share one cache entry.
const CDN_SIGNATURE_PARAMS = ["ex", "is", "hm"];
const UNSAFE_STORAGE_KEYS = new Set(["__proto__", "prototype", "constructor"]);

function cdnCacheKey(url: URL): URL {
	const key = new URL(url.href);
	for (const param of CDN_SIGNATURE_PARAMS) {
		key.searchParams.delete(param);
	}
	key.searchParams.sort();
	key.hash = "";
	return key;
}

// Opaque (no-cors cross-origin) responses expose status 0 so 4xx/5xx cannot be distinguished
// from 200 here; EU-3 non-ok filtering applies only to readable (same-origin / CORS) responses.
function isCacheableCdnResponse(res: Response): boolean {
	return res.type === "opaque" || (res.ok && res.status !== 206);
}

function parseContentLength(res: Response): number | undefined {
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

function shouldCacheCdnResponse(res: Response): boolean {
	if (!isCacheableCdnResponse(res)) return false;
	if (res.type === "opaque") return true;
	const knownSize = parseContentLength(res);
	return knownSize === undefined || knownSize <= CDN_MAX_BYTES;
}

function isQuotaExceededError(error: unknown): boolean {
	return (
		error instanceof DOMException && (error.name === "QuotaExceededError" || error.code === 22)
	);
}

let swStorage: Record<string, number> = Object.create(null);
// In-memory LRU indices populated once at startup (rebuildCdnIndexNow) and maintained in sync
// inside cdnOpChain. Set/Map iteration order is oldest-first (delete + add/set moves a key to
// the end), so eviction is O(1) per entry without full-cache rescans.
const cdnOpaqueKeys = new Set<string>();
const cdnSizedBytes = new Map<string, number>();
let cdnTotalBytes = 0;
let cdnIndexInitialized = false;
let cdnMaxOpaqueEntries = CDN_MAX_OPAQUE_ENTRIES_DEFAULT;
let cdnStorageGen = 0;
let swStorageSaveTimer: ReturnType<typeof setTimeout> | undefined;
let swStorageSavePending: Promise<void> | undefined;
let resolveSwStorageSavePending: (() => void) | undefined;
let cdnOpChain: Promise<void> = Promise.resolve();
let pendingCdnClear: Promise<void> = Promise.resolve();

function resetCdnIndex(initialized: boolean): void {
	cdnOpaqueKeys.clear();
	cdnSizedBytes.clear();
	cdnTotalBytes = 0;
	cdnIndexInitialized = initialized;
}

function removeFromCdnIndex(key: string): void {
	cdnOpaqueKeys.delete(key);
	const prevBytes = cdnSizedBytes.get(key);
	if (prevBytes !== undefined) {
		cdnSizedBytes.delete(key);
		cdnTotalBytes = Math.max(0, cdnTotalBytes - prevBytes);
	}
}

function recordInCdnIndex(key: string, opaque: boolean, size: number): void {
	removeFromCdnIndex(key);
	if (opaque) {
		cdnOpaqueKeys.add(key);
	} else {
		cdnSizedBytes.set(key, size);
		cdnTotalBytes += size;
	}
}

function touchInCdnIndex(key: string): boolean {
	if (cdnOpaqueKeys.has(key)) {
		cdnOpaqueKeys.delete(key);
		cdnOpaqueKeys.add(key);
		return true;
	}
	const bytes = cdnSizedBytes.get(key);
	if (bytes !== undefined) {
		cdnSizedBytes.delete(key);
		cdnSizedBytes.set(key, bytes);
		return true;
	}
	return false;
}

async function resolveOpaqueEntryCap(): Promise<number> {
	try {
		if (typeof navigator !== "undefined" && typeof navigator.storage?.estimate === "function") {
			const {quota} = await navigator.storage.estimate();
			if (typeof quota === "number" && Number.isFinite(quota) && quota > 0) {
				const budgetBased = Math.floor(
					(quota * CDN_OPAQUE_QUOTA_FRACTION) / CDN_OPAQUE_PADDED_ESTIMATE_BYTES,
				);
				return Math.max(0, Math.min(CDN_MAX_OPAQUE_ENTRIES_DEFAULT, budgetBased));
			}
		}
	} catch {
		// Fall back to the default cap when StorageManager.estimate() is unavailable or throws.
	}
	return CDN_MAX_OPAQUE_ENTRIES_DEFAULT;
}

function enqueueCdnOp<T>(op: () => Promise<T>): Promise<T> {
	const run = cdnOpChain.then(op, op);
	cdnOpChain = run.then(
		() => undefined,
		() => undefined,
	);
	return run;
}

function settleScheduledSave(): void {
	if (swStorageSaveTimer !== undefined) {
		clearTimeout(swStorageSaveTimer);
		swStorageSaveTimer = undefined;
	}
	const done = resolveSwStorageSavePending;
	swStorageSavePending = undefined;
	resolveSwStorageSavePending = undefined;
	done?.();
}

async function swStorageGet(): Promise<Record<string, number>> {
	const out: Record<string, number> = Object.create(null);
	try {
		const cache = await caches.open(STORAGE_CACHE_NAME);
		const res = await cache.match(STORAGE_CACHE_KEY);
		if (!res) return out;
		const parsed: unknown = await res.json();
		if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
			for (const [key, val] of Object.entries(parsed as Record<string, unknown>)) {
				if (
					!UNSAFE_STORAGE_KEYS.has(key) &&
					typeof val === "number" &&
					Number.isFinite(val) &&
					val >= 0
				) {
					out[key] = val;
				}
			}
		}
	} catch {
		// Corrupted /save entry: start clean rather than breaking worker startup.
	}
	return out;
}

async function persistSwStorageNow(gen: number): Promise<void> {
	if (gen !== cdnStorageGen) return;
	const done = resolveSwStorageSavePending;
	if (swStorageSaveTimer !== undefined) {
		clearTimeout(swStorageSaveTimer);
		swStorageSaveTimer = undefined;
	}
	swStorageSavePending = undefined;
	resolveSwStorageSavePending = undefined;
	try {
		const snapshot = JSON.stringify(swStorage);
		const cache = await caches.open(STORAGE_CACHE_NAME);
		if (gen !== cdnStorageGen) return;
		await cache.put(STORAGE_CACHE_KEY, new Response(snapshot));
	} catch (e) {
		console.error(e);
	} finally {
		done?.();
	}
}

function flushSwStorageSave(): Promise<void> {
	const gen = cdnStorageGen;
	return enqueueCdnOp(() => persistSwStorageNow(gen));
}

function scheduleSwStorageSave(): Promise<void> {
	if (!swStorageSavePending) {
		swStorageSavePending = new Promise<void>((resolve) => {
			resolveSwStorageSavePending = resolve;
		});
	}
	if (swStorageSaveTimer === undefined) {
		swStorageSaveTimer = setTimeout(() => {
			swStorageSaveTimer = undefined;
			void flushSwStorageSave();
		}, SW_STORAGE_SAVE_BATCH_MS);
	}
	return swStorageSavePending;
}

async function measureDecodedBytes(res: Response, maxBytes: number): Promise<number | undefined> {
	if (!res.body) {
		try {
			const size = (await res.blob()).size;
			return size <= maxBytes ? size : undefined;
		} catch {
			return undefined;
		}
	}
	const reader = res.body.getReader();
	let total = 0;
	try {
		for (;;) {
			const {done, value} = await reader.read();
			if (done) return total;
			total += value.byteLength;
			if (total > maxBytes) {
				await reader.cancel().catch(() => undefined);
				return undefined;
			}
		}
	} catch {
		await reader.cancel().catch(() => undefined);
		return undefined;
	}
}

function clearCdnCache(): Promise<void> {
	const clearGen = ++cdnStorageGen;
	settleScheduledSave();
	swStorage = Object.create(null);
	resetCdnIndex(true);
	const op = enqueueCdnOp(async () => {
		try {
			// Delete individual entries before caches.delete so Chromium reclaims padded opaque
			// Cache Storage quota immediately instead of holding it until GC collects Cache handles.
			if (await caches.has(CDN_CACHE_NAME)) {
				const cdn = await caches.open(CDN_CACHE_NAME);
				await Promise.all((await cdn.keys()).map((k) => cdn.delete(k)));
			}
			await Promise.all([
				caches.delete(CDN_CACHE_NAME),
				caches.open(STORAGE_CACHE_NAME).then((c) => c.delete(STORAGE_CACHE_KEY)),
			]);
			if (clearGen === cdnStorageGen) {
				cdnMaxOpaqueEntries = await resolveOpaqueEntryCap();
			}
		} catch (e) {
			console.error(e);
		}
	});
	pendingCdnClear = op.then(
		() => undefined,
		() => undefined,
	);
	return op;
}

async function responseByteSize(res: Response): Promise<number> {
	if (res.type === "opaque") return 0;
	const contentLength = parseContentLength(res);
	if (contentLength !== undefined) return contentLength;
	try {
		return (await res.blob()).size;
	} catch {
		return 0;
	}
}

interface CdnCacheEntry {
	req: Request;
	key: string;
	size: number;
	opaque: boolean;
}

async function cdnCacheEntries(c: Cache, gen: number): Promise<CdnCacheEntry[]> {
	const keys = await c.keys();
	const entries: CdnCacheEntry[] = [];
	for (const req of keys) {
		if (gen !== cdnStorageGen) return [];
		const res = await c.match(req);
		if (!res) continue;
		entries.push({
			req,
			key: req.url,
			size: await responseByteSize(res),
			opaque: res.type === "opaque",
		});
	}
	return entries;
}

async function evictCdnToLimitsNow(
	c: Cache,
	gen: number,
	maxOpaque: number,
	maxBytes: number,
	preserveKey?: string,
): Promise<boolean> {
	let dirty = false;
	while (cdnOpaqueKeys.size > maxOpaque) {
		if (gen !== cdnStorageGen) return false;
		let oldest: string | undefined;
		for (const k of cdnOpaqueKeys) {
			if (k !== preserveKey) {
				oldest = k;
				break;
			}
		}
		if (oldest === undefined) break;
		await c.delete(oldest);
		if (gen !== cdnStorageGen) return false;
		cdnOpaqueKeys.delete(oldest);
		if (oldest in swStorage) {
			delete swStorage[oldest];
			dirty = true;
		}
	}
	while (cdnTotalBytes > maxBytes && cdnSizedBytes.size > 0) {
		if (gen !== cdnStorageGen) return false;
		let oldest: string | undefined;
		let size = 0;
		for (const [k, sz] of cdnSizedBytes) {
			if (k !== preserveKey) {
				oldest = k;
				size = sz;
				break;
			}
		}
		if (oldest === undefined) break;
		await c.delete(oldest);
		if (gen !== cdnStorageGen) return false;
		cdnSizedBytes.delete(oldest);
		cdnTotalBytes = Math.max(0, cdnTotalBytes - size);
		if (oldest in swStorage) {
			delete swStorage[oldest];
			dirty = true;
		}
	}
	return dirty;
}

async function evictCdnOverBudgetNow(c: Cache, gen: number): Promise<boolean> {
	return evictCdnToLimitsNow(c, gen, cdnMaxOpaqueEntries, CDN_MAX_BYTES);
}

// Runs once per worker startup (Chromium may stop idle workers after ~30 s, so each wake
// scans cdn entries once to rebuild the O(1) in-memory LRU index; persisting per-key sizes
// in /save would avoid the per-wake match/blob scan if wake latency ever becomes noticeable).
async function rebuildCdnIndexNow(gen: number): Promise<void> {
	if (gen !== cdnStorageGen) return;
	try {
		const cap = await resolveOpaqueEntryCap();
		if (gen !== cdnStorageGen) return;
		cdnMaxOpaqueEntries = cap;

		const c = await caches.open(CDN_CACHE_NAME);
		const entries = await cdnCacheEntries(c, gen);
		if (gen !== cdnStorageGen) return;

		resetCdnIndex(true);
		const liveKeys = new Set(entries.map((entry) => entry.key));
		let dirty = false;
		for (const key of Object.keys(swStorage)) {
			if (!liveKeys.has(key)) {
				delete swStorage[key];
				dirty = true;
			}
		}

		const pathToTime = (key: string): number => swStorage[key] ?? 0;
		// Insert oldest-first so Set/Map iteration order matches LRU eviction order.
		const opaqueEntries = entries
			.filter((entry) => entry.opaque)
			.sort((a, b) => pathToTime(a.key) - pathToTime(b.key));
		for (const entry of opaqueEntries) {
			recordInCdnIndex(entry.key, true, 0);
		}

		const sizedEntries = entries
			.filter((entry) => !entry.opaque)
			.sort((a, b) => pathToTime(a.key) - pathToTime(b.key));
		for (const entry of sizedEntries) {
			recordInCdnIndex(entry.key, false, entry.size);
		}

		if (await evictCdnOverBudgetNow(c, gen)) {
			dirty = true;
		}

		if (dirty && gen === cdnStorageGen) {
			await persistSwStorageNow(gen);
		}
	} catch (e) {
		console.error(e);
	}
}

async function initCdnStorage(): Promise<void> {
	const gen = cdnStorageGen;
	const loaded = await swStorageGet();
	if (gen !== cdnStorageGen) return;
	for (const key of Object.keys(loaded)) {
		if (!(key in swStorage)) {
			swStorage[key] = loaded[key];
		}
	}
	await rebuildCdnIndexNow(gen);
}

if (!notificationsOnly) {
	void enqueueCdnOp(initCdnStorage);
}

interface CdnCacheMatch {
	response: Response | undefined;
	touch?: Promise<void>;
}

async function getFromCache(request: URL, cdn = false): Promise<CdnCacheMatch> {
	if (cdn) {
		await pendingCdnClear;
	}
	const gen = cdnStorageGen;
	let url = new URL(request, self.location.href);
	if (cdn) {
		url = cdnCacheKey(url);
	}
	const cache = await caches.open(cdn ? CDN_CACHE_NAME : APP_CACHE_NAME);
	const match = await cache.match(url);
	if (cdn) {
		if (gen !== cdnStorageGen) return {response: undefined};
		if (match) {
			const keyHref = url.href;
			// Serialize timestamp + LRU updates inside cdnOpChain so a concurrent eviction
			// cannot leave an orphan swStorage timestamp, without delaying the response return.
			const touch = enqueueCdnOp(async () => {
				if (gen !== cdnStorageGen) return;
				if (!touchInCdnIndex(keyHref)) return;
				swStorage[keyHref] = Date.now();
				scheduleSwStorageSave();
			}).then(() => swStorageSavePending);
			return {response: match, touch};
		}
	}
	return {response: match};
}

async function putInCache(
	request: URL | string,
	response: Response,
	cdn = false,
	expectedGen?: number,
	rethrow = false,
): Promise<void> {
	const url = new URL(request, self.location.href);
	if (!cdn) {
		try {
			const cache = await caches.open(APP_CACHE_NAME);
			// Only precached /*.html shells need redirected stripped (for clean-URL hosts like
			// /app.html -> /app); non-HTML redirects keep their final response URL intact.
			const storable = url.pathname.endsWith(".html")
				? cleanRedirectedResponse(response)
				: response;
			await cache.put(url, storable);
		} catch (error) {
			console.error(error);
			if (rethrow) throw error;
		}
		return;
	}
	if (!shouldCacheCdnResponse(response)) {
		void response.body?.cancel().catch(() => undefined);
		return;
	}
	const isOpaque = response.type === "opaque";
	let entrySize = 0;
	if (!isOpaque) {
		const knownSize = parseContentLength(response);
		if (knownSize !== undefined) {
			if (knownSize > CDN_MAX_BYTES) {
				void response.body?.cancel().catch(() => undefined);
				return;
			}
			entrySize = knownSize;
		} else {
			// Missing or encoded Content-Length: stream-count decoded bytes before locking cdnOpChain,
			// aborting early if the payload exceeds CDN_MAX_BYTES or errors while reading.
			const measured = await measureDecodedBytes(response.clone(), CDN_MAX_BYTES);
			if (measured === undefined) {
				void response.body?.cancel().catch(() => undefined);
				return;
			}
			entrySize = measured;
		}
	}
	const key = cdnCacheKey(url);
	const gen = expectedGen ?? cdnStorageGen;
	if (gen !== cdnStorageGen) {
		void response.body?.cancel().catch(() => undefined);
		return;
	}

	await enqueueCdnOp(async () => {
		if (gen !== cdnStorageGen) {
			void response.body?.cancel().catch(() => undefined);
			return;
		}
		if (!cdnIndexInitialized) {
			await rebuildCdnIndexNow(gen);
			if (gen !== cdnStorageGen) {
				void response.body?.cancel().catch(() => undefined);
				return;
			}
		}
		if (isOpaque && cdnMaxOpaqueEntries <= 0) {
			void response.body?.cancel().catch(() => undefined);
			return;
		}
		try {
			const cache = await caches.open(CDN_CACHE_NAME);
			if (gen !== cdnStorageGen) {
				void response.body?.cancel().catch(() => undefined);
				return;
			}
			// Pre-evict before cache.put so writes at cap never transiently spike over quota/budget.
			const targetOpaque =
				isOpaque && !cdnOpaqueKeys.has(key.href)
					? Math.max(0, cdnMaxOpaqueEntries - 1)
					: cdnMaxOpaqueEntries;
			const prevSized = cdnSizedBytes.get(key.href) ?? 0;
			const addedBytes = isOpaque ? 0 : Math.max(0, entrySize - prevSized);
			const targetBytes = Math.max(0, CDN_MAX_BYTES - addedBytes);
			const preEvicted = await evictCdnToLimitsNow(cache, gen, targetOpaque, targetBytes, key.href);
			if (gen !== cdnStorageGen) {
				void response.body?.cancel().catch(() => undefined);
				return;
			}
			try {
				await cache.put(key, response);
			} catch (error) {
				void response.body?.cancel().catch(() => undefined);
				if (isQuotaExceededError(error)) {
					// Halving (or zeroing) cdnMaxOpaqueEntries persists for the rest of this worker
					// lifetime until clearCdnCache() or a worker restart recomputes the cap.
					if (cdnOpaqueKeys.size > 0) {
						cdnMaxOpaqueEntries = Math.floor(cdnOpaqueKeys.size / 2);
						await evictCdnOverBudgetNow(cache, gen);
						if (gen === cdnStorageGen) {
							scheduleSwStorageSave();
						}
						return;
					}
					if (isOpaque) {
						cdnMaxOpaqueEntries = 0;
						if (preEvicted && gen === cdnStorageGen) {
							scheduleSwStorageSave();
						}
						return;
					}
				}
				if (preEvicted && gen === cdnStorageGen) {
					scheduleSwStorageSave();
				}
				throw error;
			}
			if (gen !== cdnStorageGen) return;
			recordInCdnIndex(key.href, isOpaque, entrySize);
			swStorage[key.href] = Date.now();
			await evictCdnOverBudgetNow(cache, gen);
			if (gen !== cdnStorageGen) return;
			scheduleSwStorageSave();
		} catch (error) {
			void response.body?.cancel().catch(() => undefined);
			if (gen === cdnStorageGen) {
				console.error(error);
			}
		}
	});
}

let lastcache: string;
// Tracks the last /getupdates revision seen in Disabled mode separately from the precache
// marker in "cache", so Disabled mode detects deploys without downloading files.json or
// falsely marking an uncached build as precached if the user later enables caching.
let lastDisabledRev: string | undefined;
if (!notificationsOnly) {
	self.addEventListener("activate", async () => {
		console.log("Service Worker activated");
		checkCache();
	});
}
async function tryToClose() {
	const portArr = [...ports];
	// An update can land with no client connected (activate-time check): closing nobody is
	// fine — throwing would be an unhandled rejection.
	if (!portArr.length) {
		return;
	}
	for (let i = 1; i < portArr.length; i++) {
		portArr[i].postMessage({code: "closing"});
	}
	portArr[0].postMessage({code: "close"});
}
function sendAll(message: messageFrom) {
	for (const port of ports) {
		port.postMessage(message);
	}
}
let inFlightCheck: Promise<boolean> | undefined;
async function checkCache(): Promise<boolean> {
	if (!modeLoaded) {
		await ensureModeLoaded();
	}
	// Share one in-flight check so a manual CheckUpdate during a getfile-driven download
	// joins it instead of starting a second concurrent deleteoldcache + downloadAllFiles pass.
	if (inFlightCheck) {
		return inFlightCheck;
	}
	// Set before any await: getfile calls checkCache unawaited, so without an entry guard
	// every request of a burst fired its own /getupdates fetch. Reset 30 minutes later, or
	// right away if this check fails.
	if (checkedrecently) {
		return false;
	}
	checkedrecently = true;
	if (guardTimer !== undefined) {
		clearTimeout(guardTimer);
	}
	guardTimer = setTimeout(
		(_: any) => {
			checkedrecently = false;
		},
		1000 * 60 * 30,
	);
	const run = (async (): Promise<boolean> => {
		try {
			const cache = await caches.open("cache");
			const promise = await cache.match("/getupdates");
			if (promise) {
				lastcache = await promise.text();
			}
			const data = await fetch("/getupdates", {
				cache: "no-store",
				signal: AbortSignal.timeout(UPDATE_FETCH_TIMEOUT_MS),
			});
			if (!data.ok) return false;
			const text = await data.clone().text();
			// The SPA fallback answering /getupdates with index.html is not an update: treating it
			// as one would pin that HTML as the app shell in every cache. Mark updates
			// unavailable for this session so getfile stops trusting the cache instead.
			if (
				data.headers.get("content-type")?.includes("text/html") ||
				text.trimStart().startsWith("<")
			) {
				updatesUnavailable = true;
				return false;
			}
			if (enabled === "disabled") {
				// Disabled mode keeps update notifications and worker takeover working without
				// precaching app files or writing the precache marker in "cache". The baseline
				// is persisted in "save" so worker restarts neither miss deploys nor repeat old ones.
				const persisted = await readDisabledRev();
				const baseline = lastDisabledRev ?? persisted ?? lastcache;
				if (baseline === undefined) {
					lastDisabledRev = text;
					await persistDisabledRev(text);
					return false;
				}
				if (baseline !== text) {
					lastDisabledRev = text;
					await persistDisabledRev(text);
					tryToClose();
					sendAll({
						code: "updates",
						updates: true,
					});
					return true;
				}
				lastDisabledRev = text;
				if (persisted === undefined) {
					await persistDisabledRev(text);
				}
				return false;
			}
			if (lastcache !== text) {
				// Order matters: the marker ("/getupdates" in the cache) is the "an update is
				// ready" signal for clients, so it is stored only once the new build is actually
				// cached — otherwise a crash between them loses the marker (and the update).
				await deleteoldcache();
				try {
					await downloadAllFiles();
				} catch (e) {
					// A failed download writes no marker and broadcasts nothing: the marker is the
					// "an update is ready" signal, and clients acting on it would find a cache the
					// failed pass already emptied. checkedrecently deliberately stays set — a reset
					// would re-run delete+download on every request of a burst against a permanently
					// broken server; the retry happens at the next 30-minute window or a manual
					// CheckUpdate (which resets the guard itself).
					console.error("could not pre-warm the cache", e);
					return false;
				}
				await putInCache("/getupdates", data);
				lastcache = text;
				lastDisabledRev = text;
				await persistDisabledRev(text);
				tryToClose();
				sendAll({
					code: "updates",
					updates: true,
				});
				return true;
			}
			return false;
		} catch (e) {
			// A transient failure must not block update checks for the next 30 minutes.
			console.error("update check failed", e);
			checkedrecently = false;
			if (guardTimer !== undefined) {
				clearTimeout(guardTimer);
			}
			return false;
		}
	})().finally(() => {
		if (inFlightCheck === run) {
			inFlightCheck = undefined;
		}
	});
	inFlightCheck = run;
	return run;
}
var checkedrecently = false;
// Handle for the 30-minute guard reset scheduled in checkCache: a new check cancels the
// previous timer, and so does a failed check — a stale timer must not reopen the guard
// early after a later successful one scheduled its own reset.
var guardTimer: ReturnType<typeof setTimeout> | undefined;
// Set when /getupdates stopped answering with a real payload (e.g. everything comes back as
// the SPA's index.html): the cache may then hold shells nobody intended, so getfile serves
// network instead of trusting it. Session-scoped; the next worker start probes again.
let updatesUnavailable = false;

function samedomain(url: string | URL) {
	return new URL(url).origin === self.origin;
}

type SwCacheMode = "disabled" | "offlineOnly" | "enabled";
function normalizeSwMode(raw: unknown): SwCacheMode {
	if (raw === "enabled" || raw === "offlineOnly") return raw;
	// Fail-safe: "disabled", "unregistered", legacy "false", or any unknown value passes through.
	return "disabled";
}
let enabled: SwCacheMode = "disabled";
let modeLoaded = false;
let modeGen = 0;
let modeLoadPromise: Promise<void> | undefined;
async function ensureModeLoaded(): Promise<void> {
	if (modeLoaded) return;
	if (!modeLoadPromise) {
		const gen = modeGen;
		modeLoadPromise = (async () => {
			try {
				const cache = await caches.open(STORAGE_CACHE_NAME);
				const res = await cache.match(MODE_CACHE_KEY);
				const text = res ? await res.text() : undefined;
				if (gen === modeGen && text !== undefined) {
					enabled = normalizeSwMode(text.trim());
				}
			} catch {
				// Start with the fail-safe default if Cache Storage read fails.
			} finally {
				if (gen === modeGen) {
					modeLoaded = true;
				}
				modeLoadPromise = undefined;
			}
		})();
	}
	await modeLoadPromise;
}
async function persistSwMode(mode: SwCacheMode, gen: number): Promise<void> {
	try {
		const cache = await caches.open(STORAGE_CACHE_NAME);
		if (gen !== modeGen) return;
		await cache.put(MODE_CACHE_KEY, new Response(mode));
	} catch (e) {
		console.error(e);
	}
}
async function readDisabledRev(): Promise<string | undefined> {
	try {
		const cache = await caches.open(STORAGE_CACHE_NAME);
		const res = await cache.match(DISABLED_REV_KEY);
		return res ? await res.text() : undefined;
	} catch {
		return undefined;
	}
}
async function persistDisabledRev(rev: string): Promise<void> {
	try {
		const cache = await caches.open(STORAGE_CACHE_NAME);
		await cache.put(DISABLED_REV_KEY, new Response(rev));
	} catch (e) {
		console.error(e);
	}
}
let offline = false;
function toPathNoDefault(url: string) {
	const Url = new URL(url);
	let html: string | undefined = undefined;
	const path = Url.pathname;
	if (path.startsWith("/channels")) {
		html = "/app.html";
	} else if (path.startsWith("/invite/") || path === "/invite") {
		html = "/invite.html";
	} else if (path.startsWith("/template/") || path === "/template") {
		html = "/template.html";
	} else if (path === "/") {
		html = "/index.html";
	}
	return html;
}
function toPath(url: string): string {
	const Url = new URL(url);
	return toPathNoDefault(url) || Url.pathname;
}
function cacheLookupKey(req: Request): string {
	const url = new URL(req.url);
	const path = toPath(req.url);
	if (path.endsWith(".css") || path.endsWith(".woff2")) {
		return url.pathname + url.search;
	}
	return path;
}
let fails = 0;
// After enough failed origin fetches the client counts as offline; 30 s later the flag clears
// lazily, so the next request probes the network again instead of staying offline forever.
const OFFLINE_PROBE_MS = 30_000;
let offlineSince = 0;
function isOffline() {
	if (offline && Date.now() - offlineSince > OFFLINE_PROBE_MS) {
		offline = false;
		offlineSince = 0;
	}
	return offline;
}
function markOffline() {
	offline = true;
	offlineSince = Date.now();
}
function registerFailure() {
	fails++;
	if (fails > 5) {
		markOffline();
	}
}
function registerSuccess() {
	fails = 0;
	offline = false;
	offlineSince = 0;
}
async function getfile(req: Request): Promise<Response> {
	await ensureModeLoaded();
	checkCache();
	if (
		!samedomain(req.url) ||
		enabled === "disabled" ||
		(enabled === "offlineOnly" && !isOffline())
	) {
		let response: Response;
		try {
			response = await fetch(req.clone());
		} catch (e) {
			// Only origin failures count toward offline: a flaky third-party host must not
			// flip the worker into cache-serving for the origin it knows nothing about.
			if (samedomain(req.url)) {
				registerFailure();
			}
			// An "online" offlineOnly client dying without its cached shell serves nobody:
			// last resort is the very cache the flag says not to trust.
			if (samedomain(req.url) && enabled === "offlineOnly") {
				const offlineKey = cacheLookupKey(req);
				const cached = await caches.match(offlineKey);
				if (cached) {
					return req.mode === "navigate" || offlineKey.endsWith(".html")
						? cleanRedirectedResponse(cached)
						: cached;
				}
			}
			throw e;
		}
		if (samedomain(req.url)) {
			if (response.ok) {
				registerSuccess();
			} else {
				registerFailure();
			}
			const reqPath = toPath(req.url);
			if (
				enabled === "offlineOnly" &&
				response.ok &&
				reqPath !== "/getupdates" &&
				reqPath !== "/files.json"
			) {
				putInCache(cacheLookupKey(req), response.clone());
			}
		}
		return response;
	}

	const path = toPath(req.url);
	if (path === "/getupdates" || path === "/files.json") {
		const response = await fetch(new Request(req, {cache: "no-store"}));
		return response;
	}
	const cacheKey = cacheLookupKey(req);
	// Narrow redirected-flag cleanup to navigations and /*.html keys so non-HTML redirects
	// (e.g. a directory or asset redirect) keep their final response URL intact.
	const needsCleanRedirect = req.mode === "navigate" || cacheKey.endsWith(".html");
	if (!updatesUnavailable) {
		const responseFromCache = await caches.match(cacheKey);
		if (responseFromCache) {
			return needsCleanRedirect ? cleanRedirectedResponse(responseFromCache) : responseFromCache;
		}
	}
	try {
		const fetched = await fetch(req.url);
		const responseFromNetwork = needsCleanRedirect ? cleanRedirectedResponse(fetched) : fetched;
		if (responseFromNetwork.ok) {
			await putInCache(cacheKey, responseFromNetwork.clone());
		}
		return responseFromNetwork;
	} catch (e) {
		console.error(e);
		// The cache is tried first even here, as a last resort — updatesUnavailable only
		// stops the normal cache-first path above. Only when that fails too: a 503 naming
		// the failure (an empty 200 would be an empty module served offline).
		const cached = await caches.match(cacheKey).catch(() => undefined);
		if (cached) return needsCleanRedirect ? cleanRedirectedResponse(cached) : cached;
		return new Response("service worker: origin fetch failed", {status: 503});
	}
}
interface PendingRefresh {
	port: MessagePort;
	host: string;
	onPortClosed: () => void;
	resolve: (url: string | undefined) => void;
}
const promURLMap = new Map<string, Set<PendingRefresh>>();
const inFlightRefreshes = new Map<string, Promise<string | undefined>>();

function addPendingRefresh(urlStr: string, waiter: PendingRefresh) {
	let waiters = promURLMap.get(urlStr);
	if (!waiters) {
		waiters = new Set();
		promURLMap.set(urlStr, waiters);
	}
	waiters.add(waiter);
}

function removePendingRefresh(urlStr: string, waiter: PendingRefresh) {
	const waiters = promURLMap.get(urlStr);
	if (!waiters) return;
	waiters.delete(waiter);
	if (waiters.size === 0) {
		promURLMap.delete(urlStr);
	}
}

function getRefreshPort(host: string, exclude?: ReadonlySet<MessagePort>): MessagePort | undefined {
	const hostPorts = rMap.get(host);
	if (!hostPorts || hostPorts.size === 0) return undefined;
	// Prefer the most recently registered live tab for this host.
	const list = [...hostPorts];
	for (let i = list.length - 1; i >= 0; i--) {
		if (!exclude?.has(list[i])) return list[i];
	}
	return undefined;
}

function refreshUrl(
	url: URL,
	host: string,
	initialPort: MessagePort,
	timeoutMs = 5000,
): Promise<string | undefined> {
	const urlStr = url.toString();
	const coalesceKey = `${host}\0${urlStr}`;
	const existing = inFlightRefreshes.get(coalesceKey);
	if (existing) return existing;

	let settled = false;
	const promise = new Promise<string | undefined>((resolve) => {
		const tried = new Set<MessagePort>();
		const pendingWaiters = new Set<PendingRefresh>();
		let activeWaiter: PendingRefresh | undefined;
		let timer: ReturnType<typeof setTimeout> | undefined;
		let attemptTimer: ReturnType<typeof setTimeout> | undefined;

		const clearAttemptTimer = () => {
			if (attemptTimer !== undefined) {
				clearTimeout(attemptTimer);
				attemptTimer = undefined;
			}
		};

		const finish = (result: string | undefined) => {
			if (settled) return;
			settled = true;
			inFlightRefreshes.delete(coalesceKey);
			clearAttemptTimer();
			if (timer !== undefined) {
				clearTimeout(timer);
				timer = undefined;
			}
			for (const waiter of pendingWaiters) {
				removePendingRefresh(urlStr, waiter);
			}
			pendingWaiters.clear();
			activeWaiter = undefined;
			resolve(result);
		};

		const dispatchTo = (candidate: MessagePort | undefined) => {
			if (settled) return;
			clearAttemptTimer();
			while (candidate) {
				tried.add(candidate);
				const waiter: PendingRefresh = {
					port: candidate,
					host,
					onPortClosed: () => {
						pendingWaiters.delete(waiter);
						if (activeWaiter === waiter) {
							clearAttemptTimer();
							activeWaiter = undefined;
							const next = getRefreshPort(host, tried);
							if (next) {
								dispatchTo(next);
							} else if (pendingWaiters.size === 0) {
								finish(undefined);
							}
						} else if (!activeWaiter && pendingWaiters.size === 0) {
							finish(undefined);
						}
					},
					resolve: (freshUrl) => finish(freshUrl),
				};
				activeWaiter = waiter;
				pendingWaiters.add(waiter);
				addPendingRefresh(urlStr, waiter);
				try {
					candidate.postMessage({
						code: "refreshURL",
						url: urlStr,
					});
					attemptTimer = setTimeout(() => {
						attemptTimer = undefined;
						if (settled || activeWaiter !== waiter) return;
						const next = getRefreshPort(host, tried);
						if (!next) return;
						// Keep the timed-out waiter registered in promURLMap until finish() settles
						// so a late refreshedUrl from this tab is still accepted.
						activeWaiter = undefined;
						dispatchTo(next);
					}, REFRESH_PORT_TIMEOUT_MS);
					return;
				} catch {
					pendingWaiters.delete(waiter);
					removePendingRefresh(urlStr, waiter);
					activeWaiter = undefined;
					removePort(candidate);
					candidate = getRefreshPort(host, tried);
				}
			}
			if (pendingWaiters.size === 0) {
				finish(undefined);
			}
		};

		timer = setTimeout(() => finish(undefined), timeoutMs);
		dispatchTo(initialPort);
	});
	if (!settled) {
		inFlightRefreshes.set(coalesceKey, promise);
	}
	return promise;
}
// Synchronous on purpose: event.respondWith() must be called before the fetch listener yields,
// otherwise the browser ignores it and re-sends the request (EU-2).
function onFetch(e: Event) {
	const event = e as FetchEvent;
	const host = URL.canParse(event.request.url) && new URL(event.request.url).host;
	let req = event.request;

	const port = getRefreshPort(host || "");
	if (port) {
		const url = new URL(event.request.url);
		const ignore = ["/api", "/_spacebar"].find((_) => url.pathname.startsWith(_));
		if (!ignore) {
			if (req.method !== "GET") {
				return;
			}
			const isRange = req.headers.has("range");
			const expired =
				url.searchParams.get("ex") &&
				Number.parseInt(url.searchParams.get("ex") || "", 16) < Date.now() - 5000;
			const requestGen = cdnStorageGen;
			let finishBg!: () => void;
			const bgDone = new Promise<void>((resolve) => {
				finishBg = resolve;
			});
			event.waitUntil(bgDone);
			event.respondWith(
				new Promise<Response>(async (res) => {
					let bgWork: Promise<void> | undefined;
					try {
						if (!isRange) {
							const cached = await getFromCache(url, true);
							if (cached.response) {
								bgWork = cached.touch;
								res(cached.response);
								return;
							}
						}
						if (expired) {
							const refreshed = await refreshUrl(url, host || "", port);
							if (refreshed) {
								try {
									req = new Request(refreshed, req);
								} catch {
									// Malformed refreshed URL: fall back to the original request.
								}
							}
						}
						const f = await fetch(req);
						if (!isRange && shouldCacheCdnResponse(f)) {
							const clone = f.clone();
							res(f);
							bgWork = putInCache(url, clone, true, requestGen).then(() => swStorageSavePending);
						} else {
							res(f);
						}
					} catch (e) {
						// An unsettled respondWith promise leaves the page's fetch hanging forever
						// (offline CDN images): settle it as a network error instead.
						console.error(e);
						res(Response.error());
					} finally {
						if (bgWork) {
							bgWork.catch(() => undefined).finally(finishBg);
						} else {
							finishBg();
						}
					}
				}),
			);
			return;
		}
	}

	if (apiHosts?.has(host || "")) {
		let finishTrace!: () => void;
		const traceDone = new Promise<void>((resolve) => {
			finishTrace = resolve;
		});
		event.waitUntil(traceDone);
		event.respondWith(
			fetch(req).then(
				(response) => {
					const ct = response.headers.get("content-type");
					if (
						response.type !== "opaque" &&
						response.status !== 204 &&
						response.status !== 304 &&
						(!ct || ct.includes("json"))
					) {
						const clone = response.clone();
						clone
							.json()
							.then((json) => {
								if (json && typeof json === "object" && Array.isArray(json._trace)) {
									sendAll({
										code: "trace",
										trace: json._trace,
									});
								}
							})
							.catch(() => undefined)
							.finally(finishTrace);
					} else {
						finishTrace();
					}
					return response;
				},
				() => {
					finishTrace();
					return Response.error();
				},
			),
		);
		return;
	}

	if (req.method === "POST") {
		return;
	}
	if (new URL(req.url).pathname.startsWith("/api/")) {
		return;
	}
	try {
		event.respondWith(getfile(req));
	} catch (e) {
		console.error(e);
	}
}
if (!notificationsOnly) self.addEventListener("fetch", onFetch);
// A notifications-only worker (it holds no caches), and a caching one leaving the default mode,
// take over at once instead of waiting until every window the old worker controls has closed.
self.addEventListener("install", () => {
	const sw = self as unknown as ServiceWorkerGlobalScope;
	const active = sw.registration.active;
	if (
		notificationsOnly ||
		(active && new URL(active.scriptURL).searchParams.has("notifications"))
	) {
		sw.skipWaiting();
	}
});
// A tap goes to the app's window, which runs the handler it kept under the tag
// (notificationHandler.ts), or opens the channel itself; with no window left, the
// notification's channel opens in a new one.
self.addEventListener("notificationclick", (e) => {
	const event = e as NotificationEvent;
	const sw = self as unknown as ServiceWorkerGlobalScope;
	event.notification.close();
	const {tag} = event.notification;
	const url: unknown = event.notification.data?.url;
	const channelId: unknown = event.notification.data?.channelId;
	event.waitUntil(
		(async () => {
			const windows = await sw.clients.matchAll({type: "window", includeUncontrolled: true});
			const app =
				windows.find((w) => new URL(w.url).pathname.startsWith("/channels")) ?? windows[0];
			if (app) {
				app.postMessage({code: "notificationClick", tag, channelId});
				await app.focus();
			} else if (typeof url === "string") {
				await sw.clients.openWindow(url);
			}
		})(),
	);
});
const ports = new Set<MessagePort>();
let dev = false;
let apiHosts: Set<string> | void;
const rMap = new Map<string, Set<MessagePort>>();

function removePortForHost(port: MessagePort, host: string) {
	const hostPorts = rMap.get(host);
	if (hostPorts) {
		hostPorts.delete(port);
		if (hostPorts.size === 0) {
			rMap.delete(host);
		}
	}
	const affected: PendingRefresh[] = [];
	for (const [urlStr, waiters] of promURLMap) {
		for (const waiter of waiters) {
			if (waiter.port === port && waiter.host === host) {
				waiters.delete(waiter);
				affected.push(waiter);
			}
		}
		if (waiters.size === 0) {
			promURLMap.delete(urlStr);
		}
	}
	for (const waiter of affected) {
		waiter.onPortClosed();
	}
}

function removePort(port: MessagePort) {
	ports.delete(port);
	for (const [host, hostPorts] of rMap) {
		hostPorts.delete(port);
		if (hostPorts.size === 0) {
			rMap.delete(host);
		}
	}
	const affected: PendingRefresh[] = [];
	for (const [urlStr, waiters] of promURLMap) {
		for (const waiter of waiters) {
			if (waiter.port === port) {
				waiters.delete(waiter);
				affected.push(waiter);
			}
		}
		if (waiters.size === 0) {
			promURLMap.delete(urlStr);
		}
	}
	for (const waiter of affected) {
		waiter.onPortClosed();
	}
}

function listenToPort(port: MessagePort) {
	function sendMessage(message: messageFrom) {
		port.postMessage(message);
	}
	port.onmessage = async (e) => {
		const data = e.data as messageTo;
		switch (data.code) {
			case "ping": {
				sendMessage({
					code: "pong",
					count: ports.size,
				});
				break;
			}
			case "close": {
				removePort(port);
				break;
			}
			case "replace": {
				//@ts-ignore-error Just the type or wrong or something
				self.skipWaiting();
				break;
			}
			case "CheckUpdate": {
				if (!inFlightCheck) {
					checkedrecently = false;
				}
				if (!(await checkCache())) {
					sendMessage({
						code: "updates",
						updates: false,
					});
				}

				break;
			}
			case "clearCdnCache": {
				await clearCdnCache();
				break;
			}
			case "isValid": {
				sendMessage({code: "isValid", url: data.url, valid: !!toPathNoDefault(data.url)});
				break;
			}
			case "isDev": {
				const refetch = !dev && data.dev;
				dev = data.dev;
				if (refetch) {
					getAllFiles();
				}
				break;
			}
			case "apiUrls": {
				if (data.hosts) {
					apiHosts = new Set(data.hosts);
				} else {
					apiHosts = undefined;
				}
				break;
			}
			case "canRefresh": {
				let hostPorts = rMap.get(data.host);
				if (!hostPorts) {
					hostPorts = new Set();
					rMap.set(data.host, hostPorts);
				}
				// Re-insert so the most recently registered live tab sits at the end.
				hostPorts.delete(port);
				hostPorts.add(port);
				break;
			}
			case "cantRefresh": {
				removePortForHost(port, data.host);
				break;
			}
			case "refreshedUrl": {
				// Match per answering port so replies from tabs that weren't asked are ignored.
				const waiters = promURLMap.get(data.oldurl);
				if (waiters) {
					for (const waiter of [...waiters]) {
						if (waiter.port === port) {
							waiter.resolve(data.url);
						}
					}
				}
				break;
			}
		}
	};
	port.addEventListener("close", () => {
		removePort(port);
	});
}
self.addEventListener("message", (message) => {
	const data = message.data;
	switch (data.code) {
		case "setMode": {
			const gen = ++modeGen;
			const prev = enabled;
			enabled = normalizeSwMode(data.data);
			modeLoaded = true;
			// Leaving Disabled mode allows the next fetch to precache immediately instead of
			// waiting out a 30-minute guard armed by a Disabled-mode update check.
			if (prev === "disabled" && enabled !== "disabled") {
				checkedrecently = false;
				if (guardTimer !== undefined) {
					clearTimeout(guardTimer);
					guardTimer = undefined;
				}
			}
			const saved = persistSwMode(enabled, gen);
			const ext = message as unknown as ExtendableMessageEvent;
			if (typeof ext.waitUntil === "function") {
				ext.waitUntil(saved);
			}
			break;
		}
		case "ForceClear":
			deleteoldcache();
			break;
		case "clearCdnCache": {
			const ext = message as unknown as ExtendableMessageEvent;
			const cleared = clearCdnCache();
			if (typeof ext.waitUntil === "function") {
				ext.waitUntil(cleared);
			}
			break;
		}
		case "port": {
			const port = data.port as MessagePort;
			ports.add(port);
			listenToPort(port);
		}
	}
});
