import {expect, it, vi} from "vitest";
import {captureRequests} from "../test/setup";
import {
	applicationIconUrl,
	describeOAuth2Scope,
	fetchOAuth2Prompt,
	formatRedirectTarget,
	oauthAuthorizeQuery,
	promptUserAvatarUrl,
	redirectMatchesTarget,
	safeOAuthRedirect,
	submitOAuth2Decision,
} from "./oauth2Code";

const {I18n} = await import("../i18n");
await I18n.done;

const API = "http://oauth-code.test/api/v9";
const CDN = "http://oauth-code.test/cdn";
const AUTHORIZE = API + "/oauth2/authorize";
const account = {
	uid: "alice@oauth-code.testhttp://oauth-code.test",
	token: "tok-alice",
	serverurls: {api: API},
};

const VALID_PROMPT = {
	guilds: [],
	user: {
		id: "1200000000000000001",
		username: "alice",
		avatar: null,
		avatar_decoration_data: null,
		discriminator: "0",
		public_flags: 0,
	},
	application: {
		id: "900000000000000001",
		name: "Tzurot Web",
		icon: "abc123",
		description: "Sign in to Tzurot",
		summary: "",
		type: null,
		hook: false,
		guild_id: null,
		bot_public: true,
		bot_require_code_grant: false,
		verify_key: "k",
		flags: 0,
	},
	bot: null,
	scopes: ["identify", "email"],
	redirect_uri: "https://app.example/callback?existing=1",
	state: "st-42",
	public_client: true,
	authorized: false,
};

it("oauthAuthorizeQuery strips only Machloket's instance param and preserves repeated OAuth2 params", () => {
	expect(
		oauthAuthorizeQuery(
			"?response_type=code&client_id=1&client_id=2&instance=http%3A%2F%2Finst.test&scope=identify",
		),
	).toBe("response_type=code&client_id=1&client_id=2&scope=identify");
	expect(oauthAuthorizeQuery("?instance=http://inst.test")).toBe("");
});

it("safeOAuthRedirect allows only absolute http(s) URLs and returns the normalized href", () => {
	expect(safeOAuthRedirect("https://app.example/cb?code=1")).toBe("https://app.example/cb?code=1");
	expect(safeOAuthRedirect("  https://app.example/cb  ")).toBe("https://app.example/cb");
	expect(safeOAuthRedirect("http://127.0.0.1:8080/cb")).toBe("http://127.0.0.1:8080/cb");
	for (const bad of [
		"javascript:alert(1)",
		"JAVASCRIPT:alert(1)",
		"data:text/html,<script>alert(1)</script>",
		"vbscript:msgbox(1)",
		"blob:https://app.example/123",
		"file:///etc/passwd",
		"mailto:user@example.com",
		"myapp://callback",
		"//evil.example/cb",
		"/relative/cb",
		"",
		null,
		undefined,
		123,
	]) {
		expect(safeOAuthRedirect(bad), String(bad)).toBeNull();
	}
});

it("redirectMatchesTarget enforces the displayed redirect_uri origin, pathname, and existing query params", () => {
	expect(
		redirectMatchesTarget(
			"https://app.example/callback?code=abc&state=1",
			"https://app.example/callback",
		),
	).toBe(true);
	expect(
		redirectMatchesTarget(
			"https://app.example/callback?tenant=alpha&tag=1&tag=2&code=abc",
			"https://app.example/callback?tenant=alpha&tag=1&tag=2",
		),
	).toBe(true);
	expect(
		redirectMatchesTarget(
			"https://app.example/callback?tenant=beta&code=abc",
			"https://app.example/callback?tenant=alpha",
		),
	).toBe(false);
	expect(
		redirectMatchesTarget(
			"https://app.example/callback?tag=1&code=abc",
			"https://app.example/callback?tag=1&tag=1",
		),
	).toBe(false);
	expect(
		redirectMatchesTarget("https://evil.example/callback?code=abc", "https://app.example/callback"),
	).toBe(false);
	expect(
		redirectMatchesTarget("https://app.example/other?code=abc", "https://app.example/callback"),
	).toBe(false);
	expect(
		redirectMatchesTarget(
			"https://user@app.example/callback?code=abc",
			"https://app.example/callback",
		),
	).toBe(false);
});

it("formatRedirectTarget shows origin and non-root path without query or fragment", () => {
	expect(formatRedirectTarget("https://app.example/callback?existing=1#frag")).toBe(
		"https://app.example/callback",
	);
	expect(formatRedirectTarget("https://app.example/")).toBe("https://app.example");
});

it("applicationIconUrl and promptUserAvatarUrl reject unsafe path segments and handle non-numeric ids", () => {
	expect(applicationIconUrl(CDN, {id: "900", icon: "a_123"})).toBe(
		`${CDN}/app-icons/900/a_123.png`,
	);
	expect(applicationIconUrl(CDN, {id: "900", icon: null})).toBeNull();
	expect(applicationIconUrl(CDN, {id: "900", icon: "../evil"})).toBeNull();
	expect(applicationIconUrl(CDN, {id: "900/bad", icon: "abc"})).toBeNull();

	expect(promptUserAvatarUrl(CDN, {id: "1200000000000000001", avatar: "av1"})).toBe(
		`${CDN}/avatars/1200000000000000001/av1.png`,
	);
	expect(promptUserAvatarUrl(CDN, {id: "not-a-snowflake", avatar: null})).toBe(
		`${CDN}/embed/avatars/0.png`,
	);
});

it("describeOAuth2Scope returns translated copy for known scopes and a safe fallback for unknown scopes", () => {
	expect(describeOAuth2Scope("identify")).toEqual({
		title: I18n.oauth2.scopes.identify.title(),
		description: I18n.oauth2.scopes.identify.desc(),
	});
	expect(describeOAuth2Scope("custom.scope")).toEqual({
		title: "custom.scope",
		description: I18n.oauth2.scopeUnknown("custom.scope"),
	});
});

it("fetchOAuth2Prompt strips instance, sends account auth without Content-type, and returns the prompt", async () => {
	const fetchSpy = vi.spyOn(globalThis, "fetch");
	captureRequests(AUTHORIZE, () => Response.json(VALID_PROMPT));

	const prompt = await fetchOAuth2Prompt(
		API,
		account,
		"?response_type=code&client_id=900000000000000001&redirect_uri=https%3A%2F%2Fapp.example%2Fcallback&scope=identify%20email&instance=http%3A%2F%2Foauth-code.test",
	);

	expect(typeof prompt).toBe("object");
	if (typeof prompt !== "string") {
		expect(prompt.application.name).toBe("Tzurot Web");
		expect(prompt.scopes).toEqual(["identify", "email"]);
		expect(prompt.redirect_uri).toBe("https://app.example/callback?existing=1");
	}
	const [calledUrl, init] = fetchSpy.mock.calls.at(-1) ?? [];
	expect(String(calledUrl)).not.toContain("instance=");
	expect(String(calledUrl)).toContain("response_type=code");
	expect(init?.headers).toEqual({Authorization: "tok-alice"});
	fetchSpy.mockRestore();
});

it("fetchOAuth2Prompt surfaces 50035 FieldErrors and rejects malformed or unsafe redirect_uri payloads", async () => {
	captureRequests(AUTHORIZE, () =>
		Response.json(
			{
				code: 50035,
				message: "Invalid Form Body",
				errors: {
					redirect_uri: {
						_errors: [
							{
								code: "OAUTH2_INVALID_REDIRECT_URI",
								message: "redirect_uri is not registered for this application",
							},
						],
					},
				},
			},
			{status: 400},
		),
	);
	expect(await fetchOAuth2Prompt(API, account, "?response_type=code&client_id=9")).toBe(
		I18n.requestFailed("redirect_uri is not registered for this application"),
	);

	captureRequests(AUTHORIZE, () =>
		Response.json({...VALID_PROMPT, redirect_uri: "javascript:alert(1)"}),
	);
	expect(await fetchOAuth2Prompt(API, account, "?response_type=code&client_id=9")).toBe(
		I18n.oauth2.invalidResponse(),
	);

	captureRequests(AUTHORIZE, () => Response.json({...VALID_PROMPT, scopes: []}));
	expect(await fetchOAuth2Prompt(API, account, "?response_type=code&client_id=9")).toBe(
		I18n.oauth2.invalidResponse(),
	);
});

it("submitOAuth2Decision handles approve redirect, deny redirect, captcha challenge, and refuses unsafe locations", async () => {
	const sent = captureRequests(AUTHORIZE, () =>
		Response.json({location: "https://app.example/callback?code=c1&state=st-42"}),
	);
	const approved = await submitOAuth2Decision(
		API,
		account,
		"?response_type=code&client_id=9&instance=http://oauth-code.test",
		true,
	);
	expect(approved).toEqual({
		kind: "redirect",
		location: "https://app.example/callback?code=c1&state=st-42",
	});
	expect(sent).toEqual([{authorize: true}]);

	const denySent = captureRequests(AUTHORIZE, () =>
		Response.json({location: "https://app.example/callback?error=access_denied&state=st-42"}),
	);
	const denied = await submitOAuth2Decision(API, account, "?response_type=code&client_id=9", false);
	expect(denied).toEqual({
		kind: "redirect",
		location: "https://app.example/callback?error=access_denied&state=st-42",
	});
	expect(denySent).toEqual([{authorize: false}]);

	captureRequests(AUTHORIZE, () =>
		Response.json({captcha_sitekey: "site-key-1", captcha_service: "hcaptcha"}, {status: 400}),
	);
	expect(await submitOAuth2Decision(API, account, "?response_type=code&client_id=9", true)).toEqual(
		{
			kind: "captcha",
			captcha_sitekey: "site-key-1",
			captcha_service: "hcaptcha",
		},
	);

	captureRequests(AUTHORIZE, () => Response.json({location: "javascript:alert(1)"}));
	expect(await submitOAuth2Decision(API, account, "?response_type=code&client_id=9", true)).toEqual(
		{
			kind: "error",
			message: I18n.oauth2.invalidResponse(),
		},
	);
});
