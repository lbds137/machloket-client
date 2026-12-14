import {I18n} from "../i18n.js";
import {type AccountAuth, buildAccountHeaders} from "../utils/accountHeaders.js";
import {apiFetch} from "../utils/apiFetch.js";
import {trimTrailingSlashes} from "../utils/netUtils.js";
import {refusalText} from "../utils/refusalText.js";

export type OAuth2PromptApplication = {
	id: string;
	name: string;
	icon: string | null;
	description: string | null;
	summary: string | null;
	type: unknown;
	hook: boolean;
	guild_id: string | null;
	bot_public: boolean;
	bot_require_code_grant: boolean;
	verify_key: string;
	flags: number;
};

export type OAuth2PromptUser = {
	id: string;
	username: string;
	avatar: string | null;
	avatar_decoration_data?: unknown;
	discriminator: string;
	public_flags: number;
};

export type OAuth2AuthorizePrompt = {
	application: OAuth2PromptApplication;
	user: OAuth2PromptUser;
	scopes: string[];
	redirect_uri: string;
	state?: string;
	public_client: boolean;
	authorized: boolean;
};

export type OAuth2CaptchaChallenge = {
	captcha_sitekey: string;
	captcha_service: "hcaptcha";
};

export type OAuth2DecisionResult =
	| {kind: "redirect"; location: string}
	| ({kind: "captcha"} & OAuth2CaptchaChallenge)
	| {kind: "error"; message: string};

const SAFE_CDN_SEGMENT = /^[A-Za-z0-9_-]+$/;
// Browser consent redirects are restricted to web http(s) schemes (custom/native URI schemes
// are refused so an attacker cannot bounce the browser into an arbitrary protocol handler).
const SAFE_REDIRECT_PROTOCOLS = new Set(["http:", "https:"]);

/** Strips Machloket's own `?instance=` selector while forwarding the OAuth2 query parameters
 * (including any duplicates so the server can reject malformed repeated parameters). */
export function oauthAuthorizeQuery(search: string): string {
	const params = new URLSearchParams(search);
	params.delete("instance");
	return params.toString();
}

/** Accepts only an absolute http(s) URL suitable for a browser OAuth2 redirect, returning the
 * parsed normalized href. Refuses javascript:, data:, blob:, mailto:, relative paths and
 * scheme-relative URLs. */
export function safeOAuthRedirect(url: unknown): string | null {
	if (typeof url !== "string" || !URL.canParse(url)) return null;
	const parsed = new URL(url);
	return SAFE_REDIRECT_PROTOCOLS.has(parsed.protocol) ? parsed.href : null;
}

/** Returns true when the server's POST redirect target stays on the same origin and path as
 * the `redirect_uri` displayed to the user on the consent screen (RFC 6749 §4.1.2 only appends
 * query parameters such as `code`, `error`, and `state`). */
export function redirectMatchesTarget(location: string, displayedRedirectUri: string): boolean {
	const safeLocation = safeOAuthRedirect(location);
	const safeTarget = safeOAuthRedirect(displayedRedirectUri);
	if (!safeLocation || !safeTarget) return false;
	const actual = new URL(safeLocation);
	const expected = new URL(safeTarget);
	return actual.origin === expected.origin && actual.pathname === expected.pathname;
}

/** Human-readable origin + path for the consent screen's redirect notice (without query/hash). */
export function formatRedirectTarget(redirectUri: string): string {
	const parsed = new URL(redirectUri);
	return parsed.origin + (parsed.pathname === "/" ? "" : parsed.pathname);
}

/** CDN icon URL for an OAuth2 application, or null when it has no valid icon hash. */
export function applicationIconUrl(
	cdn: string,
	app: Pick<OAuth2PromptApplication, "id" | "icon">,
): string | null {
	if (
		typeof app.icon !== "string" ||
		!SAFE_CDN_SEGMENT.test(app.icon) ||
		!SAFE_CDN_SEGMENT.test(app.id)
	) {
		return null;
	}
	return `${trimTrailingSlashes(cdn)}/app-icons/${app.id}/${app.icon}.png`;
}

/** CDN avatar URL for the prompt's user (used when a freshly logged-in account has not yet run
 * gateway READY to populate `Specialuser.pfpsrc`). */
export function promptUserAvatarUrl(
	cdn: string,
	user: Pick<OAuth2PromptUser, "id" | "avatar">,
): string {
	const base = trimTrailingSlashes(cdn);
	if (
		typeof user.avatar === "string" &&
		SAFE_CDN_SEGMENT.test(user.avatar) &&
		SAFE_CDN_SEGMENT.test(user.id)
	) {
		return `${base}/avatars/${user.id}/${user.avatar}.png`;
	}
	const index = /^\d+$/.test(user.id) ? Number((BigInt(user.id) >> 22n) % 6n) : 0;
	return `${base}/embed/avatars/${index}.png`;
}

/** Translated title + description for a server-validated OAuth2 scope, with a safe fallback for
 * any future scope the server grants. */
export function describeOAuth2Scope(scope: string): {title: string; description: string} {
	switch (scope) {
		case "identify":
			return {
				title: I18n.oauth2.scopes.identify.title(),
				description: I18n.oauth2.scopes.identify.desc(),
			};
		case "email":
			return {
				title: I18n.oauth2.scopes.email.title(),
				description: I18n.oauth2.scopes.email.desc(),
			};
		case "openid":
			return {
				title: I18n.oauth2.scopes.openid.title(),
				description: I18n.oauth2.scopes.openid.desc(),
			};
		case "guilds":
			return {
				title: I18n.oauth2.scopes.guilds.title(),
				description: I18n.oauth2.scopes.guilds.desc(),
			};
		default:
			return {
				title: scope,
				description: I18n.oauth2.scopeUnknown(scope),
			};
	}
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
	return value !== null && typeof value === "object" && !Array.isArray(value);
}

/** Fetches the server-validated consent prompt for a `response_type=code` request, returning the
 * validated prompt payload or a translated error string to render inline. */
export async function fetchOAuth2Prompt(
	api: string,
	account: AccountAuth,
	search: string,
): Promise<OAuth2AuthorizePrompt | string> {
	const query = oauthAuthorizeQuery(search);
	const url = query ? `${api}/oauth2/authorize?${query}` : `${api}/oauth2/authorize`;
	const res = await apiFetch(url, {
		headers: buildAccountHeaders(account, {json: false}),
	}).catch(() => undefined);
	if (!res?.ok) return refusalText(res);

	const body: unknown = await res
		.clone()
		.json()
		.catch(() => null);
	if (!isPlainObject(body)) return I18n.oauth2.invalidResponse();

	const app = body.application;
	const user = body.user;
	const scopes = body.scopes;
	const redirectUri = safeOAuthRedirect(body.redirect_uri);
	if (
		!isPlainObject(app) ||
		typeof app.id !== "string" ||
		!app.id ||
		typeof app.name !== "string" ||
		!app.name ||
		!isPlainObject(user) ||
		typeof user.id !== "string" ||
		!user.id ||
		typeof user.username !== "string" ||
		!Array.isArray(scopes) ||
		scopes.length === 0 ||
		!scopes.every((s): s is string => typeof s === "string" && s.length > 0) ||
		!redirectUri
	) {
		return I18n.oauth2.invalidResponse();
	}

	return {
		application: {
			id: app.id,
			name: app.name,
			icon: typeof app.icon === "string" ? app.icon : null,
			description: typeof app.description === "string" ? app.description : null,
			summary: typeof app.summary === "string" ? app.summary : null,
			type: app.type ?? null,
			hook: Boolean(app.hook),
			guild_id: typeof app.guild_id === "string" ? app.guild_id : null,
			bot_public: Boolean(app.bot_public),
			bot_require_code_grant: Boolean(app.bot_require_code_grant),
			verify_key: typeof app.verify_key === "string" ? app.verify_key : "",
			flags: typeof app.flags === "number" ? app.flags : 0,
		},
		user: {
			id: user.id,
			username: user.username,
			avatar: typeof user.avatar === "string" ? user.avatar : null,
			avatar_decoration_data: user.avatar_decoration_data,
			discriminator: typeof user.discriminator === "string" ? user.discriminator : "0",
			public_flags: typeof user.public_flags === "number" ? user.public_flags : 0,
		},
		scopes,
		redirect_uri: redirectUri,
		state: typeof body.state === "string" ? body.state : undefined,
		public_client: Boolean(body.public_client),
		authorized: Boolean(body.authorized),
	};
}

/** Submits the user's Approve (`authorize: true`) or Deny (`authorize: false`) choice to
 * `POST /oauth2/authorize`, returning a validated redirect target, a captcha challenge, or an
 * inline error message. */
export async function submitOAuth2Decision(
	api: string,
	account: AccountAuth,
	search: string,
	authorize: boolean,
	captchaKey?: string,
): Promise<OAuth2DecisionResult> {
	const query = oauthAuthorizeQuery(search);
	const url = query ? `${api}/oauth2/authorize?${query}` : `${api}/oauth2/authorize`;
	const payload = captchaKey ? {authorize, captcha_key: captchaKey} : {authorize};
	const res = await apiFetch(url, {
		method: "POST",
		body: JSON.stringify(payload),
		headers: buildAccountHeaders(account),
	}).catch(() => undefined);

	if (!res) return {kind: "error", message: await refusalText(undefined)};

	if (res.ok) {
		const body: unknown = await res
			.clone()
			.json()
			.catch(() => null);
		const redirectTarget = isPlainObject(body) ? safeOAuthRedirect(body.location) : null;
		if (!redirectTarget) return {kind: "error", message: I18n.oauth2.invalidResponse()};
		return {kind: "redirect", location: redirectTarget};
	}

	if (authorize && res.status === 400) {
		const body: unknown = await res
			.clone()
			.json()
			.catch(() => null);
		if (
			isPlainObject(body) &&
			typeof body.captcha_sitekey === "string" &&
			body.captcha_service === "hcaptcha"
		) {
			return {
				kind: "captcha",
				captcha_sitekey: body.captcha_sitekey,
				captcha_service: "hcaptcha",
			};
		}
	}

	return {kind: "error", message: await refusalText(res)};
}
