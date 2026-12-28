import {
	type AccountAuth,
	CREDENTIAL_HEADERS,
	accountOf,
	buildAccountHeaders,
	credentialPermitted,
	requestOrigin,
	warnCredentialDrop,
} from "./accountHeaders.js";
import {pageNav} from "./netUtils.js";
import {armRateLimit, readBodyBounded} from "./rateLimitWindows.js";

/** Default budget (30 s) for authorized API calls. `timeoutMs: 0` opts out (large uploads). */
export const API_TIMEOUT_MS = 30_000;

export type ApiRequestInit = RequestInit & {timeoutMs?: number; headersTimeoutMs?: number};

const PRE_AUTH_PATH =
	/(?:^|\/)(?:ping|instances\.json|\.well-known|policies\/instance|auth\/(?:login|register|forgot|reset|mfa|logout))(?:\/|$)/;

/** Whether `input` is a pre-auth endpoint (/ping, instance discovery, instance policies,
 * login/register/reset/2FA, and this token's own /auth/logout) exempt from 401 session
 * invalidation and routing. Logout's 401 means the token is already dead; the logout flow
 * (Specialuser.logout) owns that outcome — its retries end in a dialog whose continue removes
 * the account — and a probe-driven /login navigation here would race it. */
export function isPreAuthEndpoint(input: RequestInfo | URL): boolean {
	const raw = input instanceof Request ? input.url : input instanceof URL ? input.href : input;
	if (!URL.canParse(raw, window.location.href)) return false;
	const url = new URL(raw, window.location.href);
	return PRE_AUTH_PATH.test(url.pathname);
}

/** How a 401 path run ended. "dead": the session was confirmed dead and invalidated (and /login
 * scheduled while its account is the active one). "adopted": the session had moved into the
 * cookie and the account converted (onCookieSessionAdopted tells its holders). "notDead": no
 * verdict of death - the session answered the check alive; the session is left alone.
 * "unanswered": the check itself produced no verdict
 * (a 429 or 5xx answer, a proxy's page or status, a timeout, a network error, or no usable API
 * to check against), a confirmed-dead credential's second look at the cookie layer got no
 * answer, or the death was confirmed but there was nothing to invalidate - no record still
 * holds the credential (a logout or a re-login elsewhere handled it); validity is unconfirmed,
 * the session is left alone here too, and the gateway Retry line names the difference
 * (TASK-172). "stale": a test reset superseded the run. */
export type UnauthorizedVerdict = "dead" | "adopted" | "notDead" | "stale" | "unanswered";
/** The credentials whose 401 probe is out, or whose confirmed death has scheduled the /login
 * navigation, each with its run's verdict (keys: latchKey). Keyed per account: an account switch
 * keeps the page, so the account switched to must not wait behind the old one's probe. And per
 * credential within it: a token READY swaps in while the old one's probe is out is a session of
 * its own, so its 401 is probed rather than handed the old token's verdict (TASK-169). */
const unauthorizedPending = new Map<string, Promise<UnauthorizedVerdict>>();
/** Whether a confirmed death has scheduled this page's /login navigation: one per page, however
 * many of an account's credentials are found dead before it leaves. Never cleared: pageNav.go
 * leaves the page, so the mark dies with it. */
let loginNavScheduled = false;
/** The latch key of the credential a request carried: a cookie account's session is its cookie,
 * a header account's its token. */
function latchKey(account: AccountAuth): string {
	return `${account.uid}\n${account.authMode === "cookie" ? "cookie" : `token:${account.token}`}`;
}
// Bumped only by resetUnauthorizedNavForTests, for test isolation: a probe left over from one
// test sees a new generation and never navigates in the next. Production never changes it.
let unauthorizedNavGen = 0;
/** The account this page runs (a Localuser registers it once its construction succeeds: boot
 * and every switch); undefined on pages that run none (the bot-authorize page, a boot whose
 * Localuser threw). */
let activeAccountUid: string | undefined;
/** The live Specialuser behind `activeAccountUid` when the caller registered one (Localuser's
 * boot and switch). Replaced on every noteActiveAccount and cleared on test reset. */
let activeAccountOwner: object | undefined;
/** Changes whenever the registration does: a new session (even of the same account), a move to
 * another key, the test reset. A route claimed under one registration never fires under the
 * next. */
let activeAccountGen = 0;
/** Invoked when a post-auth 403 refusal for the active account says email verification is
 * required (code 40002 or required_action = REQUIRE_VERIFIED_EMAIL). Cleared on account switch,
 * unload, and test reset. */
let verifyEmailRequiredHandler: (() => void) | undefined;

/** Registers the account the page now runs: a dead session routes to /login only while its
 * account is the active one. Passing `owner` pins the registration to that live instance so
 * another instance sharing its `uid` (e.g. a refused-window collision) cannot claim its route
 * or move its registration. */
export function noteActiveAccount(uid: string, owner?: object): void {
	activeAccountUid = uid;
	activeAccountOwner = owner;
	verifyEmailRequiredHandler = undefined;
	activeAccountGen++;
}

/** Registers the callback that opens the confirm-email gate on a 403 verification refusal for
 * the active account. Ignored if another account already became active. */
export function setVerifyEmailRequiredHandler(
	uid: string,
	owner: object,
	handler: () => void,
): void {
	if (activeAccountUid !== uid) return;
	if (activeAccountOwner !== undefined && activeAccountOwner !== owner) return;
	verifyEmailRequiredHandler = handler;
}

/** Clears the verification-refusal callback when its owning session unloads. */
export function clearVerifyEmailRequiredHandler(owner?: object): void {
	if (owner && activeAccountOwner !== undefined && activeAccountOwner !== owner) return;
	verifyEmailRequiredHandler = undefined;
}

/** Moves the registration when it names the account that moved: a recovery on a
 * swapped-out account must not steal the new account's registration. */
export function moveActiveAccount(oldUid: string, newUid: string, owner?: object): void {
	if (activeAccountUid !== oldUid || oldUid === newUid) return;
	if (activeAccountOwner !== undefined && owner !== undefined && activeAccountOwner !== owner) {
		return;
	}
	activeAccountUid = newUid;
	activeAccountGen++;
}

/** Claims the /login route for an account another tab logged out (design doc D8 item 5): a
 * ticket only while that account is the one this page runs, strictly — a page that runs none
 * (the bot-authorize page) or another one has nothing of the ended account's to leave. Claim
 * before any await; the ticket names the session that ended. Returning undefined on an owner
 * mismatch is load-bearing: an ended refused-window instance sharing `uid` must not route away
 * a live active instance (`Localuser` always registers its own live `Specialuser`, which is in
 * `liveInstances()` and grouped by `runEndedOutcome` when it itself is ended). */
export function claimEndedAccountRoute(uid: string, owner?: object): number | undefined {
	if (activeAccountUid !== uid) return undefined;
	if (activeAccountOwner !== undefined && owner !== undefined && activeAccountOwner !== owner) {
		return undefined;
	}
	return activeAccountGen;
}

export type LoginRoute = "scheduled" | "already" | "on-login";

const RETURNABLE_LOGIN_PATH = /^\/(?:channels|invite|template|oauth2|audio)(?:\/|$)/;

/** The `/login` target for the current page: preserves returnable app routes (with query and
 * fragment) in `?goback=` so signing back in lands where the user was (TASK-2(a)), while omitting
 * `?goback=` on bare `/channels` or `/channels/@me` (already `postLoginRedirect`'s default) and on
 * non-app, auth, or error routes (`/`, `/register`, `/reset`, `/404`). */
function loginTargetUrl(): string {
	const {pathname, search, hash} = window.location;
	if (!RETURNABLE_LOGIN_PATH.test(pathname)) return "/login";
	const trimmed = pathname.replace(/\/+$/, "");
	if ((trimmed === "/channels" || trimmed === "/channels/@me") && !search && !hash) {
		return "/login";
	}
	return "/login?" + new URLSearchParams({goback: pathname + search + hash}).toString();
}

/** Schedules this page's single `/login` navigation (shared across the 401 path, ended-account
 * routing, `/channels` boot refusal, and the switcher's late refusal), preserving returnable app
 * paths in `?goback=`. Skips when already on `/login` (or `/login.html`) so a 401 there never
 * reloads the sign-in screen in a loop, and rolls back `loginNavScheduled` if `pageNav.go` throws. */
export function routeToLoginOnce(): LoginRoute {
	if (loginNavScheduled) return "already";
	if (/^\/login(?:\.html)?(?:\/|$)/.test(window.location.pathname)) return "on-login";
	loginNavScheduled = true;
	try {
		pageNav.go(loginTargetUrl());
	} catch (error) {
		loginNavScheduled = false;
		throw error;
	}
	return "scheduled";
}

/** Routes to /login on a claimed ticket, unless the registration changed since the claim (a
 * switch, a fresh login of the same account, a move onto the key): that session did not end.
 * Shares the page's one /login navigation with the 401 path. */
export function routeEndedAccountToLogin(ticket: number | undefined): void {
	if (ticket === undefined || ticket !== activeAccountGen) return;
	routeToLoginOnce();
}

/** Test-only read of the registered active account (pattern: resetCredentialWarnOnceForTests,
 * accountHeaders.ts). */
export function activeAccountUidForTests(): string | undefined {
	return activeAccountUid;
}

/** Test-only reset: clears every credential's latch (released when the session proves alive, when
 * invalidation fails or the account is no longer the active one, and held once a confirmed dead
 * session schedules the /login navigation), the page's navigation mark and the registered active
 * account. */
export function resetUnauthorizedNavForTests(): void {
	unauthorizedPending.clear();
	loginNavScheduled = false;
	activeAccountUid = undefined;
	activeAccountOwner = undefined;
	verifyEmailRequiredHandler = undefined;
	activeAccountGen++;
	unauthorizedNavGen++;
}

/** True when a 403 JSON body says the account must verify its email before acting. */
export function isEmailVerificationRefusal(body: unknown): boolean {
	if (!body || typeof body !== "object") return false;
	const obj = body as {code?: unknown; required_action?: unknown};
	return obj.code === 40002 || obj.required_action === "REQUIRE_VERIFIED_EMAIL";
}

function isUnderAccountApi(requestUrl: string, account: AccountAuth): boolean {
	try {
		const api = account.serverurls?.api;
		if (!api) return false;
		const apiUrl = new URL(api);
		const apiPath = apiUrl.pathname.replace(/\/+$/, "");
		const parsed = new URL(requestUrl, window.location.href);
		return parsed.origin === apiUrl.origin && parsed.pathname.startsWith(apiPath + "/");
	} catch {
		return false;
	}
}

function handleVerifyRequired(input: RequestInfo | URL, res: Response, init?: RequestInit): void {
	const handler = verifyEmailRequiredHandler;
	if (!handler || isPreAuthEndpoint(input)) return;
	const account = accountOf(init);
	if (!account || account.uid !== activeAccountUid) return;
	const url = input instanceof Request ? input.url : String(input);
	if (!isUnderAccountApi(url, account)) return;
	const gen = activeAccountGen;
	let clone: Response;
	try {
		clone = res.clone();
	} catch {
		return;
	}
	void readBodyBounded(clone, 4096)
		.then((text) => {
			if (!text || gen !== activeAccountGen || verifyEmailRequiredHandler !== handler) return;
			let parsed: unknown;
			try {
				parsed = JSON.parse(text);
			} catch {
				return;
			}
			if (isEmailVerificationRefusal(parsed)) handler();
		})
		.catch(() => {});
}

/** What the instance says about the session behind a 401'd request: its auth middleware
 * rejects any request carrying a bad credential before routing, so a GET to the account's own
 * `<api>/users/@me` answers 401 for a dead session and 200 with a user-naming JSON body for a
 * live one. Endpoints can answer their own bare 401s for reasons that are not a dead session —
 * a wrong password on the delete/disable forms, a rejected TOTP verify — and those must never
 * log a valid account out. The probe goes only to the account's own API, never to the 401'd
 * request's host: it carries the account's current credential, which READY may have refreshed
 * since the request left. A 401 from outside that API (another host, or a path off its `/vN`
 * base), or an account with no known API, fails closed ("unanswered": no verdict about the
 * session came out of the check; the session is left alone, and such a 401 never auto-routes
 * to /login). Any other non-401 answer is "unanswered" too - a 429 rate-limited the check, a
 * 5xx never reached the middleware, a 403/404 is a proxy or a missing route - and so is a 200
 * whose body does not name a user: a verdict of life is the app's own answer, at
 * cookieSessionUserId's bar (TASK-172). Raw fetch (no apiFetch recursion), briefly timed. */
async function tokenIsDead(
	requestUrl: string,
	account: AccountAuth,
): Promise<"dead" | "alive" | "unanswered"> {
	try {
		const api = account.serverurls?.api;
		if (!api) return "unanswered";
		const apiUrl = new URL(api);
		const apiPath = apiUrl.pathname.replace(/\/+$/, "");
		const parsed = new URL(requestUrl, window.location.href);
		if (parsed.origin !== apiUrl.origin || !parsed.pathname.startsWith(apiPath + "/")) {
			return "unanswered";
		}
		const probe = await fetch(apiUrl.origin + apiPath + "/users/@me", {
			headers: buildAccountHeaders(account, {json: false}),
			signal: AbortSignal.timeout(10_000),
		});
		if (probe.status === 401) return "dead";
		// Any other status is no verdict about the session: a 429 rate-limited the check, a 5xx
		// never reached the middleware, a 403/404 is a proxy or a missing route - fetch answers
		// them all. The Retry line reports them as an unanswered check (TASK-172).
		if (probe.status !== 200) return "unanswered";
		// A verdict of life is the app's own answer, at cookieSessionUserId's bar: a JSON body
		// naming the user. A proxy's HTML maintenance page parses as neither.
		let id: unknown;
		try {
			id = (await probe.json())?.id;
		} catch {
			return "unanswered";
		}
		return typeof id === "string" && id ? "alive" : "unanswered";
	} catch {
		return "unanswered"; // The probe could not answer (or the URL never parsed); a bare 401 alone is not proof.
	}
}

/** Marks the account behind a VERIFIED dead session invalid and schedules one navigation to
 * /login. Only engages on a post-auth endpoint whose request was built for an account (bots,
 * pre-auth, and raw untagged requests never log anyone out), and invalidates only after the
 * probe confirms the account's current credential is dead. One probe per credential is in flight
 * at a time; its latch releases when the session proves alive so a later real death can still
 * route. A probe that outlives an account switch still invalidates its own account but routes
 * nowhere: /login would take the page from the account switched to. Returns whether the path
 * was engaged (the probe decides whether it will invalidate). */
export function handleUnauthorized(input: RequestInfo | URL, init?: RequestInit): boolean {
	return probeUnauthorized(input, init) !== undefined;
}

/** handleUnauthorized for a caller that acts on the outcome: the run's verdict, or undefined
 * when the path does not engage. While the credential's latch is held, the verdict is that run's -
 * a confirmed death stays "dead" until the /login navigation it scheduled. Never rejects. */
export function probeUnauthorized(
	input: RequestInfo | URL,
	init?: RequestInit,
): Promise<UnauthorizedVerdict> | undefined {
	if (isPreAuthEndpoint(input)) return undefined;
	// The account object the headers were built from: its fields are read when the 401 is
	// handled, so a token READY replaced since the request was sent is the one probed.
	const account = accountOf(init);
	if (!account) return undefined;
	const uid = account.uid;
	// The credential as the probe sends it, taken now so the latch key and the probe agree:
	// invalidation compares against that very one, and a token READY swaps in while the probe is
	// out belongs to a session of its own (its own latch, its own probe).
	const probed: AccountAuth = {
		uid,
		token: account.token,
		authMode: account.authMode,
		id: account.id,
		serverurls: account.serverurls,
	};
	const key = latchKey(probed);
	const held = unauthorizedPending.get(key);
	if (held) return held;
	const gen = unauthorizedNavGen;
	const url = input instanceof Request ? input.url : String(input);
	// Every exit settles with a verdict: a caller waiting on it must never be left hanging.
	const run = (async (): Promise<UnauthorizedVerdict> => {
		// The latch is set below, once this first await hands control back: every release
		// inside comes after it, even a throw before the probe.
		await Promise.resolve();
		try {
			const checked = await tokenIsDead(url, probed);
			if (gen !== unauthorizedNavGen) return "stale";
			// No verdict of death releases the latch at once: a later 401 must not find it held.
			// "alive" keeps the "notDead" verdict; an unanswered check reports its own
			// "unanswered", which leaves the session alone too (TASK-172).
			if (checked !== "dead") {
				unauthorizedPending.delete(key);
				return checked === "alive" ? "notDead" : "unanswered";
			}
			// Loaded lazily so apiFetch stays a leaf module: utils.ts pulls in the whole app
			// graph, and a static import made any module that imports apiFetch before
			// localuser hit "Cannot access 'Guild' before initialization" (direct.ts).
			const utils = await import("./utils.js");
			if (gen !== unauthorizedNavGen) return "stale";
			// A header token that died because its session moved into the cookie (another
			// tab's migration, or a refused save of this one's) converts instead.
			const verdict = await utils.cookieVerdictFor401(probed);
			if (gen !== unauthorizedNavGen) return "stale";
			if (verdict === "adopted") {
				unauthorizedPending.delete(key);
				return "adopted";
			}
			if (verdict === "unanswered") {
				// The token probe confirmed death, but the cookie layer's second look got no
				// answer: validity unconfirmed, not proven - the Retry line says so (TASK-172).
				unauthorizedPending.delete(key);
				return "unanswered";
			}
			if (verdict !== "dead" || !utils.invalidateAccount(probed)) {
				// Not "notDead": nothing here says the session this page runs still holds. Either
				// the death was confirmed but no record holds the credential any more - a logout
				// or a re-login elsewhere already handled it, so there is nothing to invalidate
				// and /login could yank a page whose account re-logged-in - or a future verdict
				// of the cookie layer landed here unhandled, and the fail-closed answer is no
				// verdict (#232 review low).
				unauthorizedPending.delete(key);
				return "unanswered";
			}
			queueMicrotask(() => {
				if (gen !== unauthorizedNavGen) return;
				// The page switched to another account while the probe was out (checked here, at
				// the last moment: the switcher resumes in a microtask too): that account's
				// session is not the dead one. Released, so a fresh sign-in of this account that
				// later dies still routes.
				if (activeAccountUid !== undefined && activeAccountUid !== uid) {
					unauthorizedPending.delete(key);
					return;
				}
				try {
					if (routeToLoginOnce() === "on-login") {
						// Release so a /login page that stays loaded does not pin the entry; bounded
						// because invalidateAccount already flipped loggedin=false above, so any later
						// re-probe on this credential returns false there and stops.
						unauthorizedPending.delete(key);
					}
				} catch (error) {
					unauthorizedPending.delete(key);
					console.warn("machloket: 401 navigation failed:", error);
				}
			});
			return "dead";
		} catch (error) {
			if (gen !== unauthorizedNavGen) return "stale";
			unauthorizedPending.delete(key);
			console.warn("machloket: 401 handling failed:", error);
			// The check could not run to a verdict: validity is unconfirmed, not proven.
			return "unanswered";
		}
	})();
	unauthorizedPending.set(key, run);
	return run;
}

/** Arms the window a 429 names (rateLimitWindows) from a clone of its body, so the body stays
 * unread for the caller. The read is capped at 1 s and 16 KiB (cached per Response); an
 * unreadable body arms the default wait. Never throws. */
async function armRateLimitFrom429(
	input: RequestInfo | URL,
	res: Response,
	method: string | undefined,
): Promise<void> {
	try {
		const text = await readBodyBounded(res);
		let parsed: unknown;
		try {
			parsed = JSON.parse(text ?? "");
		} catch {
			// An unreadable body arms the default window.
		}
		armRateLimit(input, parsed, method, res.headers);
	} catch {
		// Arming is best-effort: the caller's own handling of the 429 stands.
	}
}

/** `init` as it may leave for `input`: account-built headers keep their credential only on a
 * request to that account's own API origin. Anywhere else (another host, port or scheme, an
 * unparseable URL, or an account with no known API) the request goes out without the token,
 * the cookie-session CSRF marker or a second-factor proof (CREDENTIAL_HEADERS), and with
 * `credentials: "omit"` (the page's own origin may hold another account's cookie session, and
 * a caller's own "include" yields too), on a copy: the caller's headers object
 * (Localuser.headers) is shared and stays as it was. Untagged headers (bots, the
 * session-cookie exchange) are the caller's own and pass unchanged — and a re-wrapped copy of
 * tagged headers (`new Headers(tagged)`) reads as untagged, so a raw-fetch caller must pass
 * the tagged object itself. The warn fires once per
 * target origin, and the API origin is parsed once per serverurls.api string — both live in
 * accountHeaders.ts, shared with the XHR setter. */
export function guardCredential(input: RequestInfo | URL, init: RequestInit): RequestInit {
	const account = accountOf(init);
	if (!account) return init;
	const target = requestOrigin(input);
	if (credentialPermitted(account, target)) return init;
	warnCredentialDrop(target);
	const headers: Record<string, string> = {};
	for (const [name, value] of Object.entries(init.headers as Record<string, string | undefined>)) {
		const lower = name.toLowerCase();
		if (CREDENTIAL_HEADERS.has(lower)) continue;
		if (typeof value === "string") headers[name] = value;
	}
	return {...init, headers, credentials: "omit"};
}

/** Combines `signals` into one `AbortSignal`, using `AbortSignal.any` when present and a
 * forwarding controller otherwise (pre-Safari 17.4 / Firefox 124 / Chrome 116). On the fallback
 * path, `detach(sig)` drops a temporary signal's listener once it can no longer fire (e.g., a
 * headers-only timer cleared on settle) while keeping other listeners active for body reads
 * (when `timeoutMs: 0`, a long-lived caller `initSignal` keeps its listener until abort or GC so
 * streaming body reads stay cancellable); under `AbortSignal.any` `detach` is a no-op because the
 * cleared timer never fires. */
function combineSignals(signals: AbortSignal[]): {
	signal: AbortSignal;
	detach: (sig: AbortSignal) => void;
} {
	if (signals.length === 1) {
		return {signal: signals[0], detach: () => {}};
	}
	// Browser floor is Chrome 120 / Firefox 115 / Safari 17.0, while AbortSignal.any landed in
	// Firefox 124 / Safari 17.4 — keep the manual AbortController fallback below.
	if (AbortSignal.any) {
		return {signal: AbortSignal.any(signals), detach: () => {}};
	}
	const controller = new AbortController();
	const listeners = new Map<AbortSignal, () => void>();
	const removeAll = () => {
		for (const [sig, fn] of listeners) sig.removeEventListener("abort", fn);
		listeners.clear();
	};
	for (const sig of signals) {
		if (sig.aborted) {
			removeAll();
			controller.abort(sig.reason);
			return {signal: controller.signal, detach: () => {}};
		}
		const onAbort = () => {
			removeAll();
			controller.abort(sig.reason);
		};
		listeners.set(sig, onAbort);
		sig.addEventListener("abort", onAbort, {once: true});
	}
	return {
		signal: controller.signal,
		detach: (sig: AbortSignal) => {
			const fn = listeners.get(sig);
			if (fn) {
				sig.removeEventListener("abort", fn);
				listeners.delete(sig);
			}
		},
	};
}

/** `fetch` with `redirect: "error"`, a 30 s timeout covering headers and body reads
 * (`timeoutMs: 0` opts out for large uploads or streaming downloads), an optional headers-only
 * timeout (`headersTimeoutMs`, cleared as soon as `fetch` settles so large responses still
 * stream), the account credential only on the account's own API origin (guardCredential), and
 * 401 invalidation + debounced /login routing for post-auth token-bearing endpoints. */
export async function apiFetch(
	input: RequestInfo | URL,
	init?: ApiRequestInit,
	options?: {timeoutMs?: number; headersTimeoutMs?: number},
): Promise<Response> {
	const {
		timeoutMs: initTimeoutMs,
		headersTimeoutMs: initHeadersTimeoutMs,
		signal: initSignal,
		...restInit
	} = init ?? {};
	const timeoutMs = options?.timeoutMs ?? initTimeoutMs ?? API_TIMEOUT_MS;
	const headersTimeoutMs = options?.headersTimeoutMs ?? initHeadersTimeoutMs ?? 0;
	// What goes out. The 401 path below reads the caller's own restInit: the account tag lives
	// on its headers object, and a stripped copy is untagged.
	const sendInit = guardCredential(input, restInit);
	if (timeoutMs <= 0 && headersTimeoutMs <= 0) {
		// Untimed (an upload): the caller's own signal, if any, is fetch's own problem.
		const res = await fetch(input, {...sendInit, redirect: "error", signal: initSignal});
		if (res.status === 401) handleUnauthorized(input, restInit);
		if (res.status === 403) handleVerifyRequired(input, res, restInit);
		if (res.status === 429) await armRateLimitFrom429(input, res, restInit.method);
		return res;
	}

	const signals: AbortSignal[] = [];
	if (initSignal) signals.push(initSignal);
	const timeoutSignal = timeoutMs > 0 ? AbortSignal.timeout(timeoutMs) : undefined;
	if (timeoutSignal) signals.push(timeoutSignal);

	let headersController: AbortController | undefined;
	let headersTimer: ReturnType<typeof setTimeout> | undefined;
	if (headersTimeoutMs > 0 && (timeoutMs <= 0 || headersTimeoutMs < timeoutMs)) {
		const ctrl = new AbortController();
		headersController = ctrl;
		signals.push(ctrl.signal);
		headersTimer = setTimeout(() => {
			ctrl.abort(new DOMException("offline", "TimeoutError"));
		}, headersTimeoutMs);
	}

	const {signal, detach} = combineSignals(signals);

	let res: Response;
	try {
		res = await fetch(input, {...sendInit, redirect: "error", signal});
	} catch (error) {
		if (!initSignal?.aborted && (timeoutSignal?.aborted || headersController?.signal.aborted)) {
			throw new DOMException("offline", "TimeoutError");
		}
		throw error;
	} finally {
		if (headersTimer !== undefined) clearTimeout(headersTimer);
		if (headersController) detach(headersController.signal);
	}

	if (res.status === 401) {
		handleUnauthorized(input, restInit);
	}
	if (res.status === 403) {
		handleVerifyRequired(input, res, restInit);
	}
	if (res.status === 429) await armRateLimitFrom429(input, res, restInit.method);
	return res;
}

/** Wires the failure handler and (unless `timeoutMs: 0` opts out — the attachment upload
 * path) the 30 s timeout onto an authorized XHR send. `ontimeout` is wired either way: if a
 * stale path ever sets a timeout on an untimed request, the send must fail, not hang. */
export function configureApiXhr(
	xhr: XMLHttpRequest,
	onFail: () => void,
	timeoutMs = API_TIMEOUT_MS,
): void {
	xhr.onerror = onFail;
	xhr.ontimeout = onFail;
	if (timeoutMs > 0) {
		xhr.timeout = timeoutMs;
	}
}
