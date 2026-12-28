/**
 * Direct browser integration with KLIPY's GIF API (https://docs.klipy.com).
 *
 * Privacy and integration requirements:
 * - Requests go directly from the browser to `api.klipy.com` using the server-provided key.
 * - Never send `customer_id`, user/guild/channel identifiers, `Authorization` headers, cookies,
 *   or a Referer header (`credentials: "omit"`, `redirect: "error"`, `referrerPolicy: "no-referrer"`).
 * - Never call KLIPY's `/share` endpoint.
 * - Preserve KLIPY's exact result order and media URLs unchanged.
 */

export const KLIPY_API_ORIGIN = "https://api.klipy.com";

/** Documented KLIPY media hosts (https://docs.klipy.com/network-requirements). */
export const KLIPY_MEDIA_HOSTS = new Set([
	"static.klipy.com",
	"static1.klipy.com",
	"static2.klipy.com",
]);

const KLIPY_FETCH_TIMEOUT_MS = 10_000;
const UNSAFE_URL_CHARS = /[\s\u0000-\u001f\u007f]/;
const UNSAFE_KEY_CHARS = /[\s\u0000-\u001f\u007f/]/;

/** True when a single GIF provider name identifies KLIPY (case-insensitive). */
export function isKlipyProvider(provider: string | undefined): boolean {
	return typeof provider === "string" && provider.toLowerCase() === "klipy";
}

/** True when `providers` lists KLIPY (case-insensitive). */
export function hasKlipyProvider(providers: readonly string[] | undefined): boolean {
	return Array.isArray(providers) && providers.some(isKlipyProvider);
}

/** True when `url` is an HTTPS URL (default port, no credentials) on one of KLIPY's documented
 * media hosts (`static.klipy.com`, `static1.klipy.com`, `static2.klipy.com`). */
export function isKlipyMediaUrl(url: string | undefined): boolean {
	if (!url || UNSAFE_URL_CHARS.test(url)) return false;
	let parsed: URL;
	try {
		parsed = new URL(url);
	} catch {
		return false;
	}
	if (parsed.protocol !== "https:") return false;
	if (parsed.port !== "" || parsed.username !== "" || parsed.password !== "") return false;
	return KLIPY_MEDIA_HOSTS.has(parsed.hostname);
}

/** Validates an absolute HTTPS URL (default port, no credentials, no whitespace or control chars)
 * and returns the original string unchanged. */
function safeHttpsUrl(raw: unknown): string | undefined {
	if (typeof raw !== "string" || !raw || UNSAFE_URL_CHARS.test(raw)) return undefined;
	try {
		const parsed = new URL(raw);
		if (parsed.protocol !== "https:") return undefined;
		if (parsed.port !== "" || parsed.username !== "" || parsed.password !== "") return undefined;
		return raw;
	} catch {
		return undefined;
	}
}

function isValidKlipyKey(apiKey: string): boolean {
	return apiKey.length > 0 && apiKey !== "." && apiKey !== ".." && !UNSAFE_KEY_CHARS.test(apiKey);
}

/** Single raw-fetch leaf for direct KLIPY API calls: omits credentials and Referer, and refuses
 * redirects so third-party responses never receive Spacebar auth, instance origin, or trigger
 * apiFetch's 401/403/429 handlers. The timeout covers both headers and JSON body parsing. */
async function klipyFetchJson(
	url: URL,
	signal?: AbortSignal,
	onAuthError?: () => void,
	timeoutMs = KLIPY_FETCH_TIMEOUT_MS,
): Promise<unknown | null> {
	if (url.origin !== KLIPY_API_ORIGIN) {
		throw new Error(`Refusing non-KLIPY API origin: ${url.origin}`);
	}
	if (signal?.aborted) return null;
	const controller = new AbortController();
	const onAbort = () => controller.abort();
	signal?.addEventListener("abort", onAbort, {once: true});
	const timer = setTimeout(() => controller.abort(), timeoutMs);
	try {
		const res = await fetch(url.href, {
			credentials: "omit",
			redirect: "error",
			referrerPolicy: "no-referrer",
			signal: controller.signal,
		});
		if (res.status === 401 || res.status === 403) {
			onAuthError?.();
			return null;
		}
		if (!res.ok) return null;
		return await res.json();
	} catch {
		return null;
	} finally {
		clearTimeout(timer);
		signal?.removeEventListener("abort", onAbort);
	}
}

export interface KlipyCategory {
	name: string;
	query: string;
	src: string;
}

export interface KlipyGif {
	title: string;
	/** URL sent to chat (`hd.gif ?? md.gif ?? sm.gif ?? xs.gif`), unchanged from KLIPY. */
	src: string;
	/** URL shown in the picker grid (`md.gif ?? sm.gif ?? hd.gif ?? xs.gif`), unchanged from KLIPY. */
	preview: string;
	width: number;
	height: number;
}

type KlipyVariant = {url?: unknown; width?: unknown; height?: unknown};
type KlipySizeBucket = {gif?: KlipyVariant};
type KlipyItem = {
	title?: unknown;
	file?: {hd?: KlipySizeBucket; md?: KlipySizeBucket; sm?: KlipySizeBucket; xs?: KlipySizeBucket};
};

function validDim(n: unknown): number | undefined {
	return typeof n === "number" && Number.isFinite(n) && n > 0 ? n : undefined;
}

function pickGifVariant(
	file: KlipyItem["file"],
	order: readonly ("hd" | "md" | "sm" | "xs")[],
): {url: string; width?: number; height?: number} | undefined {
	if (!file || typeof file !== "object") return undefined;
	for (const size of order) {
		const gif = file[size]?.gif;
		if (!gif || typeof gif !== "object") continue;
		const url = safeHttpsUrl(gif.url);
		if (url) {
			return {url, width: validDim(gif.width), height: validDim(gif.height)};
		}
	}
	return undefined;
}

function parseKlipyItems(body: unknown): KlipyGif[] | null {
	if (!body || typeof body !== "object") return null;
	const obj = body as {result?: unknown; data?: {data?: unknown}};
	if (obj.result === false) return null;
	const rawList = obj.data?.data;
	if (!Array.isArray(rawList)) return null;
	const out: KlipyGif[] = [];
	for (const entry of rawList) {
		if (!entry || typeof entry !== "object") continue;
		const item = entry as KlipyItem;
		const send = pickGifVariant(item.file, ["hd", "md", "sm", "xs"]);
		if (!send) continue;
		const preview = pickGifVariant(item.file, ["md", "sm", "hd", "xs"]) ?? send;
		out.push({
			title: typeof item.title === "string" ? item.title : "",
			src: send.url,
			preview: preview.url,
			width: preview.width ?? send.width ?? 196,
			height: preview.height ?? send.height ?? 196,
		});
	}
	return out;
}

function parseKlipyCategories(body: unknown): KlipyCategory[] | null {
	if (!body || typeof body !== "object") return null;
	const obj = body as {result?: unknown; data?: {categories?: unknown}};
	if (obj.result === false) return null;
	const rawList = obj.data?.categories;
	if (!Array.isArray(rawList)) return null;
	const out: KlipyCategory[] = [];
	for (const entry of rawList) {
		if (!entry || typeof entry !== "object") continue;
		const cat = entry as {category?: unknown; query?: unknown; preview_url?: unknown};
		const name = typeof cat.category === "string" ? cat.category : "";
		const query = typeof cat.query === "string" && cat.query ? cat.query : name;
		const src = safeHttpsUrl(cat.preview_url);
		if (!name || !src) continue;
		out.push({name, query, src});
	}
	return out;
}

function klipyUrl(apiKey: string, endpoint: "categories" | "trending" | "search"): URL | null {
	if (!isValidKlipyKey(apiKey)) return null;
	return new URL(`/api/v1/${encodeURIComponent(apiKey)}/gifs/${endpoint}`, KLIPY_API_ORIGIN);
}

export async function fetchKlipyCategories(
	apiKey: string,
	locale?: string,
	signal?: AbortSignal,
	onAuthError?: () => void,
): Promise<KlipyCategory[] | null> {
	const url = klipyUrl(apiKey, "categories");
	if (!url) return null;
	if (locale) url.searchParams.set("locale", locale);
	return parseKlipyCategories(await klipyFetchJson(url, signal, onAuthError));
}

export async function fetchKlipyTrending(
	apiKey: string,
	locale?: string,
	perPage = 24,
	signal?: AbortSignal,
	onAuthError?: () => void,
): Promise<KlipyGif[] | null> {
	const url = klipyUrl(apiKey, "trending");
	if (!url) return null;
	url.searchParams.set("per_page", String(perPage));
	if (locale) url.searchParams.set("locale", locale);
	return parseKlipyItems(await klipyFetchJson(url, signal, onAuthError));
}

export async function fetchKlipySearch(
	apiKey: string,
	query: string,
	locale?: string,
	perPage = 50,
	signal?: AbortSignal,
	onAuthError?: () => void,
): Promise<KlipyGif[] | null> {
	const url = klipyUrl(apiKey, "search");
	if (!url) return null;
	url.searchParams.set("q", query);
	url.searchParams.set("per_page", String(perPage));
	if (locale) url.searchParams.set("locale", locale);
	return parseKlipyItems(await klipyFetchJson(url, signal, onAuthError));
}
