export const CSRF_HEADER = "X-Machloket-CSRF";
/** Asks a login, register or second-factor step for a cookie session instead of a body token. */
export const AUTH_OPT_IN_HEADER = "X-Machloket-Auth";

export type AccountAuth = {
	readonly uid: string;
	readonly token?: string;
	readonly authMode?: "cookie";
	/** The account's user id, once a READY stored it: the cookie probe compares against it. */
	readonly id?: string;
	/** The account's own API base (`…/api/v9`). The 401 probe goes only there. */
	readonly serverurls?: {readonly api: string};
};

export type AccountHeaders = {
	"Content-type"?: string;
	Authorization?: string;
	"X-Machloket-CSRF"?: "1";
};

/** Each tagged headers object -> the account object it was built from. The object, not its uid:
 * the 401 probe must read the credential of the very instance that built the headers (READY
 * refreshes that one), never another live copy of the same uid that holds an older token. */
const builtFor = new WeakMap<object, AccountAuth>();

/** API hostnames (matching the cookie slot, port-independent) whose unmarked requests get no
 * credentials: discovery offered cookie sessions there, a cookie account is stored there, or a
 * pending logout's cookie is (utils.ts fills it). */
export const cookieModeHosts = new Set<string>();

export function applyAccountHeaders(target: AccountHeaders, account: AccountAuth): void {
	if (account.authMode === "cookie") {
		delete target.Authorization;
		target[CSRF_HEADER] = "1";
	} else {
		delete target[CSRF_HEADER];
		target.Authorization = account.token;
	}
	builtFor.set(target, account);
}

export function buildAccountHeaders(account: AccountAuth, opts?: {json?: boolean}): AccountHeaders {
	const headers: AccountHeaders = {};
	if (opts?.json ?? true) {
		headers["Content-type"] = "application/json; charset=UTF-8";
	}
	applyAccountHeaders(headers, account);
	return headers;
}

type OmitContentType<T> = {
	[K in keyof T as Lowercase<string & K> extends "content-type" ? never : K]: T[K];
};

type OptionalContentType<T> = OmitContentType<T> & {
	[K in keyof T as Lowercase<string & K> extends "content-type" ? K : never]?: T[K];
};

type DerivedBase<T, J extends boolean> = [false] extends [J]
	? [true] extends [J]
		? OptionalContentType<T>
		: OmitContentType<T>
	: T;

type OptionalMerge<Base, E extends Record<string, string>> = Omit<Base, keyof E> & {
	[K in keyof Base as K extends keyof E ? K : never]: Base[K] | E[K & keyof E];
} & {
	[K in Exclude<keyof E, keyof Base>]?: E[K];
};

/** A copy of `base` carrying its account tag. `json: false` drops every content type, whatever
 * its case (fetch joins a `Content-type` and a `Content-Type`, and the server refuses that) and
 * omits those keys from the return type when `json` is statically `false`; `extra` applies after
 * the drop, so it may set its own. The result's type carries `extra`'s keys (required when `extra`
 * is unconditionally passed, optional when `extra` may be `undefined`, over `T`'s where they
 * collide) and no others. Note: passing a wide `extra` typed as `Record<string, string>` widens
 * `keyof E` to `string`, which turns off unknown-key checks and erases `T`'s literal types. */
export function deriveHeaders<
	T extends Record<string, string | undefined>,
	J extends boolean = true,
>(base: T, opts: {extra?: undefined; json?: J}): DerivedBase<T, J>;
export function deriveHeaders<
	T extends Record<string, string | undefined>,
	E extends Record<string, string>,
	J extends boolean = true,
>(base: T, opts: {extra: E; json?: J}): Omit<DerivedBase<T, J>, keyof E> & E;
export function deriveHeaders<
	T extends Record<string, string | undefined>,
	E extends Record<string, string>,
	J extends boolean = true,
>(
	base: T,
	opts: {extra?: E | undefined; json?: J},
): string extends keyof E
	? Omit<DerivedBase<T, J>, keyof E> & E
	: OptionalMerge<DerivedBase<T, J>, E>;
export function deriveHeaders<
	T extends Record<string, string | undefined>,
	E extends Record<string, string> = Record<never, string>,
	J extends boolean = true,
>(
	base: T,
	opts: {extra?: E | undefined; json?: J},
):
	DerivedBase<T, J> | (Omit<DerivedBase<T, J>, keyof E> & E) | OptionalMerge<DerivedBase<T, J>, E> {
	const copy: Record<string, string | undefined> = {...base};
	if (opts.json === false) {
		for (const name of Object.keys(copy)) {
			if (name.toLowerCase() === "content-type") delete copy[name];
		}
	}
	Object.assign(copy, opts.extra);
	const account = builtFor.get(base);
	if (account !== undefined) builtFor.set(copy, account);
	return copy as DerivedBase<T, J>;
}

/** The account a request's headers were built from, or undefined (bots, pre-auth, raw requests). */
export function accountOf(init?: RequestInit): AccountAuth | undefined {
	const headers = init?.headers;
	if (!headers || typeof headers !== "object") return undefined;
	return builtFor.get(headers);
}

export function accountUidOf(init?: RequestInit): string | undefined {
	return accountOf(init)?.uid;
}

export function readHeader(headers: HeadersInit | undefined, name: string): string | null {
	if (!headers) return null;
	if (headers instanceof Headers) return headers.get(name);
	const target = name.toLowerCase();
	if (Array.isArray(headers)) {
		const found = headers.find(([k]) => k.toLowerCase() === target);
		return found ? found[1] : null;
	}
	for (const [k, v] of Object.entries(headers)) {
		if (k.toLowerCase() === target && typeof v === "string") return v;
	}
	return null;
}

/** The headers (lower-cased) that carry an account credential: the token, the cookie-session
 * CSRF marker, and a second-factor proof. */
export const CREDENTIAL_HEADERS = new Set([
	"authorization",
	CSRF_HEADER.toLowerCase(),
	"x-discord-mfa-authorization",
]);

/** The origin `input` goes to, or undefined when it never parses. Relative URLs resolve against
 * document.baseURI, as fetch resolves them. */
export function requestOrigin(input: RequestInfo | URL): string | undefined {
	const raw = input instanceof Request ? input.url : input instanceof URL ? input.href : input;
	if (!URL.canParse(raw, document.baseURI)) return undefined;
	return new URL(raw, document.baseURI).origin;
}

/** Parsed API origins, keyed by the `serverurls.api` STRING, each computed once: on the live
 * account object serverurls is an accessor over json.serverurls and can move after a
 * bad-domain recovery, and a moved api is a new string that computes fresh. Real account
 * counts never grow the map meaningfully. */
const apiOrigins = new Map<string, string | undefined>();

/** The origin of `account`'s own API, or undefined when it has none or it never parses. */
export function accountApiOrigin(account: AccountAuth): string | undefined {
	const api = account.serverurls?.api;
	if (!api) return undefined;
	if (!apiOrigins.has(api)) {
		apiOrigins.set(api, URL.canParse(api) ? new URL(api).origin : undefined);
	}
	return apiOrigins.get(api);
}

/** Targets a credential-strip warning already fired for (keys: the target origin, or the
 * unparseable fallback): the same target warns once, not once per stripped request. */
const warnedTargets = new Set<string>();
const UNPARSEABLE_TARGET = "an unparseable URL";

export function warnCredentialDrop(target: string | undefined): void {
	const key = target ?? UNPARSEABLE_TARGET;
	if (warnedTargets.has(key)) return;
	warnedTargets.add(key);
	console.warn("machloket: dropped the account credential from a request to", key);
}

/** Clears the warn-once state between tests. */
export function resetCredentialWarnOnceForTests(): void {
	warnedTargets.clear();
}

/** Whether a request built from `account` may carry its credential to `target`'s origin: only
 * to the account's own API origin, and only when both origins are known — an unparseable URL
 * or an account with no known API fails closed. */
export function credentialPermitted(account: AccountAuth, target: string | undefined): boolean {
	return target !== undefined && target === accountApiOrigin(account);
}

/** Sets `headers` on an XHR for the request going to `url`. Account-tagged headers keep their
 * credential only on a request to that account's own API origin (guardCredential's rule): on
 * any other target no credential header goes on and `withCredentials` is set false (a reused
 * XHR — resend() re-opens — must not keep it from a permitted send), while the non-credential
 * headers still go out — Content-type stays the caller's to set, as before. Untagged headers
 * pass unchanged. */
export function setXhrAccountHeaders(
	xhr: XMLHttpRequest,
	headers: AccountHeaders,
	url: string,
): void {
	const account = builtFor.get(headers);
	const target = requestOrigin(url);
	const strip = account !== undefined && !credentialPermitted(account, target);
	if (strip) warnCredentialDrop(target);
	for (const [k, v] of Object.entries(headers)) {
		if (k.toLowerCase() === "content-type" || typeof v !== "string") continue;
		if (strip && CREDENTIAL_HEADERS.has(k.toLowerCase())) continue;
		xhr.setRequestHeader(k, v);
	}
	if (strip) {
		xhr.withCredentials = false;
	} else if (headers[CSRF_HEADER] === "1") {
		xhr.withCredentials = true;
	}
}

export function credentialsFor(
	url: URL,
	init: RequestInit | undefined,
	apiHosts: ReadonlySet<string>,
	cookieModeHosts: ReadonlySet<string>,
): RequestCredentials | undefined {
	if (init?.credentials !== undefined) return init.credentials;
	if (readHeader(init?.headers, CSRF_HEADER) === "1") return "include";
	if (cookieModeHosts.has(url.hostname)) return undefined;
	if (apiHosts.has(url.host)) return "include";
	return undefined;
}
