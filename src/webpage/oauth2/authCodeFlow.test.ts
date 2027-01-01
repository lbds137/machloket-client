import {afterEach, describe, expect, it, vi} from "vitest";
import {mountServedPage} from "../test/servedPage";
// @ts-expect-error Vite's ?raw import; its vite/client types aren't loaded here
import pageHtml from "./authorize.html?raw";

// Load entry cycle in app order before importing auth.ts (no /oauth2 pathname yet, so auth.ts
// exports initAuthorizePage without firing its top-level auto-run).
await import("../localuser");
const {I18n} = await import("../i18n");
await I18n.done;
const {addInstance, drain, recordRequests} = await import("../test/setup");
const {pageNav} = await import("../utils/netUtils");
const {initAuthorizePage} = await import("./auth");
const {UserPreferences} = await import("../utils/storage/userPreferences");

// Load real stylesheets once for contrast and layout checks.
// @ts-expect-error Vite's ?inline import returns the stylesheet text.
const {default: style} = await import("../public/style.css?inline");
// @ts-expect-error Vite's ?inline import returns the stylesheet text.
const {default: themes} = await import("../themes.css?inline");
document.head.insertAdjacentHTML("beforeend", `<style>${style}</style><style>${themes}</style>`);

const WELLKNOWN = "http://codeflow.test";
const API = WELLKNOWN + "/api/v9";
const CDN = WELLKNOWN + "/cdn";
const AUTHORIZE = API + "/oauth2/authorize";
const UID_ALICE = "alice@codeflow.test" + WELLKNOWN;
const UID_BOB = "bob@codeflow.test" + WELLKNOWN;
const UID_DEAD = "dead@codeflow.test" + WELLKNOWN;
const startPath = location.pathname + location.search;

function seedUsers(
	users: Record<string, Record<string, unknown>>,
	currentuser: string | null = null,
) {
	localStorage.setItem("userinfos", JSON.stringify({users, currentuser}));
	sessionStorage.removeItem("currentuser");
}

function makeStoredUser(
	email: string,
	token: string,
	extra: Record<string, unknown> = {},
): Record<string, unknown> {
	return {
		email,
		token,
		serverurls: {
			wellknown: WELLKNOWN,
			api: API,
			cdn: CDN,
			gateway: "ws://codeflow.test/gateway",
		},
		...extra,
	};
}

function makePrompt(overrides: Record<string, unknown> = {}) {
	return {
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
			icon: null,
			description: "Sign in with Machloket",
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
		redirect_uri: "https://app.example/callback",
		state: "nonce-1",
		public_client: true,
		authorized: false,
		...overrides,
	};
}

afterEach(() => {
	history.replaceState(null, "", startPath);
	document.body.className = "";
	document.body.replaceChildren();
	document.documentElement.style.removeProperty("--accent-color");
	localStorage.removeItem("userinfos");
	sessionStorage.removeItem("currentuser");
	vi.restoreAllMocks();
});

describe("OAuth2 response_type=code consent screen", () => {
	it("prompts signed-out users to log in with goback and instance preserved", async () => {
		addInstance(WELLKNOWN);
		seedUsers({
			// Logged-out account must be ignored (TASK-2(f)).
			[UID_DEAD]: makeStoredUser("dead@codeflow.test", "dead-tok", {loggedin: false}),
		});
		const goSpy = vi.spyOn(pageNav, "go").mockImplementation(() => {});
		const loadSpy = vi.spyOn(pageNav, "load").mockImplementation(() => {});
		const url = `/oauth2/authorize?response_type=code&client_id=9&redirect_uri=${encodeURIComponent("https://app.example/callback")}&scope=identify&instance=${encodeURIComponent(WELLKNOWN)}`;
		history.replaceState(null, "", url);
		mountServedPage(pageHtml);

		await initAuthorizePage();

		expect(document.getElementById("invitename")?.textContent).toBe(I18n.oauth2.heading());
		expect(document.getElementById("invitedescription")?.textContent).toBe(
			I18n.oauth2.signInPrompt(),
		);
		const btn = document.getElementById("AcceptInvite") as HTMLButtonElement;
		expect(btn.textContent).toBe(I18n.oauth2.signInButton());
		expect(getComputedStyle(btn).visibility).toBe("visible");

		btn.click();
		expect(goSpy).toHaveBeenCalledTimes(1);
		const loginTarget = new URL(goSpy.mock.calls[0][0], location.origin);
		expect(loginTarget.pathname).toBe("/login");
		expect(loginTarget.searchParams.get("goback")).toBe(location.origin + url);
		expect(loginTarget.searchParams.get("instance")).toBe(WELLKNOWN);
		expect(loadSpy).not.toHaveBeenCalled();
	});

	it("renders an inline error and never redirects on an unsupported response_type", async () => {
		addInstance(WELLKNOWN);
		seedUsers({[UID_ALICE]: makeStoredUser("alice@codeflow.test", "tok-a", {username: "alice"})});
		const goSpy = vi.spyOn(pageNav, "go").mockImplementation(() => {});
		const loadSpy = vi.spyOn(pageNav, "load").mockImplementation(() => {});
		history.replaceState(
			null,
			"",
			`/oauth2/authorize?response_type=token&client_id=9&redirect_uri=${encodeURIComponent("https://evil.example/cb")}&instance=${encodeURIComponent(WELLKNOWN)}`,
		);
		mountServedPage(pageHtml);

		await initAuthorizePage();

		expect(document.getElementById("invitename")?.textContent).toBe(I18n.oauth2.heading());
		expect(document.getElementById("invitedescription")?.textContent).toBe(
			I18n.oauth2.unsupportedResponseType(),
		);
		expect(getComputedStyle(document.getElementById("AcceptInvite")!).visibility).toBe("hidden");
		expect(document.getElementById("DenyOAuth")).toBeNull();
		expect(goSpy).not.toHaveBeenCalled();
		expect(loadSpy).not.toHaveBeenCalled();
	});

	it("displays the server-validated app, scopes, redirect target, and navigates on Approve", async () => {
		seedUsers(
			{[UID_ALICE]: makeStoredUser("alice@codeflow.test", "tok-a", {username: "alice"})},
			UID_ALICE,
		);
		const goSpy = vi.spyOn(pageNav, "go").mockImplementation(() => {});
		const loadSpy = vi.spyOn(pageNav, "load").mockImplementation(() => {});
		const postBodies: unknown[] = [];
		const reqs = recordRequests(AUTHORIZE, () => {
			const latest = reqs.at(-1)!;
			if (latest.body !== undefined) {
				postBodies.push(latest.body);
				return Response.json({
					location: "https://app.example/callback?code=fresh-code&state=nonce-1",
				});
			}
			return Response.json(makePrompt());
		});

		history.replaceState(
			null,
			"",
			`/oauth2/authorize?response_type=code&client_id=900000000000000001&redirect_uri=${encodeURIComponent("https://app.example/callback")}&scope=identify%20email&state=nonce-1&instance=${encodeURIComponent(WELLKNOWN)}`,
		);
		mountServedPage(pageHtml);

		await initAuthorizePage();

		expect(document.getElementById("invitename")?.textContent).toBe(
			I18n.oauth2.authorizeTitle("Tzurot Web"),
		);
		expect(document.getElementById("invitedescription")?.textContent).toBe(
			"Sign in with Machloket",
		);
		expect(document.querySelector(".oauthAccountName")?.textContent).toBe("alice");
		expect(document.querySelectorAll(".oauthScopeItem")).toHaveLength(2);
		expect(document.querySelector(".oauthRedirectInfo")?.textContent).toBe(
			I18n.oauth2.redirectNotice("https://app.example/callback"),
		);

		const approve = document.getElementById("AcceptInvite") as HTMLButtonElement;
		const deny = document.getElementById("DenyOAuth") as HTMLButtonElement;
		expect(approve.textContent).toBe(I18n.oauth2.authorize());
		expect(deny.textContent).toBe(I18n.oauth2.cancel());

		approve.click();
		await vi.waitFor(() => expect(loadSpy).toHaveBeenCalledTimes(1));
		expect(loadSpy).toHaveBeenCalledWith(
			"https://app.example/callback?code=fresh-code&state=nonce-1",
		);
		expect(goSpy).not.toHaveBeenCalled();
		expect(postBodies).toEqual([{authorize: true}]);
	});

	it("sends authorize:false on Cancel and follows the server-validated error redirect", async () => {
		seedUsers({[UID_ALICE]: makeStoredUser("alice@codeflow.test", "tok-a")}, UID_ALICE);
		const loadSpy = vi.spyOn(pageNav, "load").mockImplementation(() => {});
		const postBodies: unknown[] = [];
		const reqs = recordRequests(AUTHORIZE, () => {
			const latest = reqs.at(-1)!;
			if (latest.body !== undefined) {
				postBodies.push(latest.body);
				return Response.json({
					location: "https://app.example/callback?error=access_denied&state=nonce-1",
				});
			}
			return Response.json(makePrompt());
		});

		history.replaceState(
			null,
			"",
			`/oauth2/authorize?response_type=code&client_id=900000000000000001&redirect_uri=${encodeURIComponent("https://app.example/callback")}&scope=identify&state=nonce-1&instance=${encodeURIComponent(WELLKNOWN)}`,
		);
		mountServedPage(pageHtml);

		await initAuthorizePage();
		(document.getElementById("DenyOAuth") as HTMLButtonElement).click();

		await vi.waitFor(() => expect(loadSpy).toHaveBeenCalledTimes(1));
		expect(loadSpy).toHaveBeenCalledWith(
			"https://app.example/callback?error=access_denied&state=nonce-1",
		);
		expect(postBodies).toEqual([{authorize: false}]);
	});

	it("renders GET 400 validation errors inline and never redirects to unvalidated query redirect_uri", async () => {
		seedUsers({[UID_ALICE]: makeStoredUser("alice@codeflow.test", "tok-a")}, UID_ALICE);
		const goSpy = vi.spyOn(pageNav, "go").mockImplementation(() => {});
		const loadSpy = vi.spyOn(pageNav, "load").mockImplementation(() => {});
		recordRequests(AUTHORIZE, () =>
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

		history.replaceState(
			null,
			"",
			`/oauth2/authorize?response_type=code&client_id=9&redirect_uri=${encodeURIComponent("https://phish.example/steal")}&scope=identify&instance=${encodeURIComponent(WELLKNOWN)}`,
		);
		mountServedPage(pageHtml);

		await initAuthorizePage();

		const errorBox = document.querySelector(".oauthError") as HTMLElement;
		expect(errorBox.hidden).toBe(false);
		expect(errorBox.textContent).toBe(
			I18n.requestFailed("redirect_uri is not registered for this application"),
		);
		expect((document.querySelector(".oauthActions") as HTMLElement).hidden).toBe(true);
		expect(goSpy).not.toHaveBeenCalled();
		expect(loadSpy).not.toHaveBeenCalled();
	});

	it("refuses unsafe javascript: redirect from POST inline and re-enables buttons", async () => {
		seedUsers({[UID_ALICE]: makeStoredUser("alice@codeflow.test", "tok-a")}, UID_ALICE);
		const goSpy = vi.spyOn(pageNav, "go").mockImplementation(() => {});
		const loadSpy = vi.spyOn(pageNav, "load").mockImplementation(() => {});
		const reqs = recordRequests(AUTHORIZE, () => {
			const latest = reqs.at(-1)!;
			if (latest.body !== undefined) return Response.json({location: "javascript:alert(1)"});
			return Response.json(makePrompt());
		});

		history.replaceState(
			null,
			"",
			`/oauth2/authorize?response_type=code&client_id=9&redirect_uri=${encodeURIComponent("https://app.example/callback")}&scope=identify&instance=${encodeURIComponent(WELLKNOWN)}`,
		);
		mountServedPage(pageHtml);

		await initAuthorizePage();
		const approve = document.getElementById("AcceptInvite") as HTMLButtonElement;
		approve.click();

		const errorBox = document.querySelector(".oauthError") as HTMLElement;
		await vi.waitFor(() => expect(errorBox.hidden).toBe(false));
		expect(errorBox.textContent).toBe(I18n.oauth2.invalidResponse());
		expect(approve.disabled).toBe(false);
		expect(goSpy).not.toHaveBeenCalled();
		expect(loadSpy).not.toHaveBeenCalled();
	});

	it("handles hCaptcha challenge on Approve and retries with the solved captcha_key", async () => {
		seedUsers({[UID_ALICE]: makeStoredUser("alice@codeflow.test", "tok-a")}, UID_ALICE);
		const loadSpy = vi.spyOn(pageNav, "load").mockImplementation(() => {});
		const postBodies: Record<string, unknown>[] = [];
		const reqs = recordRequests(AUTHORIZE, () => {
			const latest = reqs.at(-1)!;
			if (latest.body !== undefined) {
				const body = latest.body as Record<string, unknown>;
				postBodies.push(body);
				if (!body.captcha_key) {
					return Response.json(
						{captcha_sitekey: "sk-123", captcha_service: "hcaptcha"},
						{status: 400},
					);
				}
				return Response.json({location: "https://app.example/callback?code=after-cap"});
			}
			return Response.json(makePrompt());
		});

		history.replaceState(
			null,
			"",
			`/oauth2/authorize?response_type=code&client_id=9&redirect_uri=${encodeURIComponent("https://app.example/callback")}&scope=identify&instance=${encodeURIComponent(WELLKNOWN)}`,
		);
		mountServedPage(pageHtml);

		const solveCaptcha = vi.fn(async () => "solved-token-xyz");
		await initAuthorizePage({solveCaptcha});

		(document.getElementById("AcceptInvite") as HTMLButtonElement).click();

		await vi.waitFor(() => expect(loadSpy).toHaveBeenCalledTimes(1));
		expect(solveCaptcha).toHaveBeenCalledWith({
			captcha_sitekey: "sk-123",
			captcha_service: "hcaptcha",
		});
		expect(postBodies).toEqual([
			{authorize: true},
			{authorize: true, captcha_key: "solved-token-xyz"},
		]);
		expect(loadSpy).toHaveBeenCalledWith("https://app.example/callback?code=after-cap");
	});

	it("re-enables buttons without error when hCaptcha is dismissed, and routes same-origin redirects via pageNav.go", async () => {
		seedUsers({[UID_ALICE]: makeStoredUser("alice@codeflow.test", "tok-a")}, UID_ALICE);
		const goSpy = vi.spyOn(pageNav, "go").mockImplementation(() => {});
		const loadSpy = vi.spyOn(pageNav, "load").mockImplementation(() => {});
		let posts = 0;
		const reqs = recordRequests(AUTHORIZE, () => {
			if (reqs.at(-1)!.body !== undefined) {
				posts++;
				if (posts === 1) {
					return Response.json(
						{captcha_sitekey: "sk-dismiss", captcha_service: "hcaptcha"},
						{status: 400},
					);
				}
				return Response.json({
					location: `${window.location.origin}/oauth-done?code=same-origin`,
				});
			}
			return Response.json(makePrompt({redirect_uri: `${window.location.origin}/oauth-done`}));
		});

		history.replaceState(
			null,
			"",
			`/oauth2/authorize?response_type=code&client_id=9&redirect_uri=${encodeURIComponent(`${window.location.origin}/oauth-done`)}&scope=identify&instance=${encodeURIComponent(WELLKNOWN)}`,
		);
		mountServedPage(pageHtml);

		const solveCaptcha = vi
			.fn<() => Promise<string | undefined>>()
			.mockResolvedValueOnce(undefined);
		await initAuthorizePage({solveCaptcha});

		const approve = document.getElementById("AcceptInvite") as HTMLButtonElement;
		const deny = document.getElementById("DenyOAuth") as HTMLButtonElement;
		approve.click();
		await vi.waitFor(() => expect(solveCaptcha).toHaveBeenCalledTimes(1));
		await vi.waitFor(() => expect(approve.disabled).toBe(false));
		expect(deny.disabled).toBe(false);
		expect((document.querySelector(".oauthError") as HTMLElement).hidden).toBe(true);
		expect(goSpy).not.toHaveBeenCalled();
		expect(loadSpy).not.toHaveBeenCalled();

		// A subsequent approve with a same-origin redirect uses pageNav.go, not pageNav.load.
		approve.click();
		await vi.waitFor(() => expect(goSpy).toHaveBeenCalledTimes(1));
		expect(goSpy).toHaveBeenCalledWith(`${window.location.origin}/oauth-done?code=same-origin`);
		expect(loadSpy).not.toHaveBeenCalled();
	});

	it("submits every solved captcha up to the cap without prompting an unused solve, and handles solver errors", async () => {
		seedUsers({[UID_ALICE]: makeStoredUser("alice@codeflow.test", "tok-a")}, UID_ALICE);
		const loadSpy = vi.spyOn(pageNav, "load").mockImplementation(() => {});
		const postBodies: Record<string, unknown>[] = [];
		const reqs = recordRequests(AUTHORIZE, () => {
			const latest = reqs.at(-1)!;
			if (latest.body !== undefined) {
				postBodies.push(latest.body as Record<string, unknown>);
				return Response.json(
					{captcha_sitekey: "sk-loop", captcha_service: "hcaptcha"},
					{status: 400},
				);
			}
			return Response.json(makePrompt());
		});

		history.replaceState(
			null,
			"",
			`/oauth2/authorize?response_type=code&client_id=9&redirect_uri=${encodeURIComponent("https://app.example/callback")}&scope=identify&instance=${encodeURIComponent(WELLKNOWN)}`,
		);
		mountServedPage(pageHtml);

		let solveCount = 0;
		const solveCaptcha = vi.fn(async () => `tok-${++solveCount}`);
		await initAuthorizePage({solveCaptcha});

		const approve = document.getElementById("AcceptInvite") as HTMLButtonElement;
		approve.click();

		const errorBox = document.querySelector(".oauthError") as HTMLElement;
		await vi.waitFor(() => expect(errorBox.hidden).toBe(false));
		expect(solveCaptcha).toHaveBeenCalledTimes(3);
		expect(postBodies).toEqual([
			{authorize: true},
			{authorize: true, captcha_key: "tok-1"},
			{authorize: true, captcha_key: "tok-2"},
			{authorize: true, captcha_key: "tok-3"},
		]);
		expect(approve.disabled).toBe(false);
		expect(loadSpy).not.toHaveBeenCalled();

		// A throwing captcha solver must not leave buttons stuck or reject unhandled.
		const failingSolver = vi.fn(async () => {
			throw new Error("captcha chunk offline");
		});
		const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
		try {
			await initAuthorizePage({solveCaptcha: failingSolver});
			const approve2 = document.getElementById("AcceptInvite") as HTMLButtonElement;
			approve2.click();
			await vi.waitFor(() =>
				expect((document.querySelector(".oauthError") as HTMLElement).hidden).toBe(false),
			);
			expect(approve2.disabled).toBe(false);
			expect(failingSolver).toHaveBeenCalledTimes(1);
		} finally {
			errSpy.mockRestore();
		}
	});

	it("refuses a POST redirect whose origin does not match the displayed redirect_uri", async () => {
		seedUsers({[UID_ALICE]: makeStoredUser("alice@codeflow.test", "tok-a")}, UID_ALICE);
		const goSpy = vi.spyOn(pageNav, "go").mockImplementation(() => {});
		const loadSpy = vi.spyOn(pageNav, "load").mockImplementation(() => {});
		const reqs = recordRequests(AUTHORIZE, () => {
			if (reqs.at(-1)!.body !== undefined) {
				return Response.json({location: "https://other.example/callback?code=hijack"});
			}
			return Response.json(makePrompt({redirect_uri: "https://app.example/callback"}));
		});

		history.replaceState(
			null,
			"",
			`/oauth2/authorize?response_type=code&client_id=9&redirect_uri=${encodeURIComponent("https://app.example/callback")}&scope=identify&instance=${encodeURIComponent(WELLKNOWN)}`,
		);
		mountServedPage(pageHtml);

		await initAuthorizePage();
		const approve = document.getElementById("AcceptInvite") as HTMLButtonElement;
		approve.click();

		const errorBox = document.querySelector(".oauthError") as HTMLElement;
		await vi.waitFor(() => expect(errorBox.hidden).toBe(false));
		expect(errorBox.textContent).toBe(I18n.oauth2.invalidResponse());
		expect(approve.disabled).toBe(false);
		expect(goSpy).not.toHaveBeenCalled();
		expect(loadSpy).not.toHaveBeenCalled();
	});

	it("prefers active account, excludes logged-out accounts, and ignores stale responses on switch", async () => {
		seedUsers(
			{
				[UID_ALICE]: makeStoredUser("alice@codeflow.test", "tok-alice", {username: "alice"}),
				[UID_BOB]: makeStoredUser("bob@codeflow.test", "tok-bob", {username: "bob"}),
				[UID_DEAD]: makeStoredUser("dead@codeflow.test", "tok-dead", {
					username: "dead",
					loggedin: false,
				}),
			},
			UID_BOB,
		);

		let releaseSlowBob: ((res: Response) => void) | undefined;
		let getCount = 0;
		const reqs = recordRequests(AUTHORIZE, () => {
			const auth = reqs.at(-1)!.headers.get("Authorization");
			getCount++;
			if (auth === "tok-bob" && getCount === 1) {
				// First load for active account Bob completes immediately.
				return Response.json(
					makePrompt({
						user: {id: "2", username: "bob", avatar: null, discriminator: "0", public_flags: 0},
						application: {...makePrompt().application, name: "App For Bob"},
					}),
				);
			}
			if (auth === "tok-alice") {
				return Response.json(
					makePrompt({
						user: {id: "1", username: "alice", avatar: null, discriminator: "0", public_flags: 0},
						application: {...makePrompt().application, name: "App For Alice"},
					}),
				);
			}
			return new Promise<Response>((resolve) => {
				releaseSlowBob = resolve;
			});
		});

		history.replaceState(
			null,
			"",
			`/oauth2/authorize?response_type=code&client_id=9&redirect_uri=${encodeURIComponent("https://app.example/callback")}&scope=identify&instance=${encodeURIComponent(WELLKNOWN)}`,
		);
		mountServedPage(pageHtml);

		await initAuthorizePage();
		// Active account (Bob) was selected first.
		expect(document.querySelector(".oauthAccountName")?.textContent).toBe("bob");
		expect(document.getElementById("invitename")?.textContent).toBe(
			I18n.oauth2.authorizeTitle("App For Bob"),
		);

		// Open account picker: Alice + Bob + Login row; dead account is absent.
		(document.querySelector(".oauthSwitchAccount") as HTMLButtonElement).click();
		const options = Array.from(document.querySelectorAll(".oauthAccountOption"));
		const labels = options.map((el) => el.textContent ?? "");
		expect(labels.some((t) => t.includes("bob"))).toBe(true);
		expect(labels.some((t) => t.includes("alice"))).toBe(true);
		expect(labels.some((t) => t.includes("dead"))).toBe(false);

		// Switch to Alice.
		(options.find((el) => el.textContent?.includes("alice")) as HTMLButtonElement).click();
		await vi.waitFor(() =>
			expect(document.getElementById("invitename")?.textContent).toBe(
				I18n.oauth2.authorizeTitle("App For Alice"),
			),
		);

		// Switch back to Bob (slow), then immediately switch to Alice again; resolve slow Bob late.
		(document.querySelector(".oauthSwitchAccount") as HTMLButtonElement).click();
		const bobBtn = Array.from(document.querySelectorAll(".oauthAccountOption")).find((el) =>
			el.textContent?.includes("bob"),
		) as HTMLButtonElement;
		bobBtn.click();
		await vi.waitFor(() => expect(releaseSlowBob).toBeDefined());

		(document.querySelector(".oauthSwitchAccount") as HTMLButtonElement).click();
		const aliceBtn = Array.from(document.querySelectorAll(".oauthAccountOption")).find((el) =>
			el.textContent?.includes("alice"),
		) as HTMLButtonElement;
		aliceBtn.click();
		await vi.waitFor(() =>
			expect(document.getElementById("invitename")?.textContent).toBe(
				I18n.oauth2.authorizeTitle("App For Alice"),
			),
		);

		// Late stale response for Bob must not overwrite Alice's prompt.
		releaseSlowBob!(
			Response.json(
				makePrompt({
					user: {id: "2", username: "bob", avatar: null, discriminator: "0", public_flags: 0},
					application: {...makePrompt().application, name: "Stale Bob"},
				}),
			),
		);
		await drain();
		expect(document.getElementById("invitename")?.textContent).toBe(
			I18n.oauth2.authorizeTitle("App For Alice"),
		);
		expect(document.querySelector(".oauthAccountName")?.textContent).toBe("alice");
	});

	it("resets busy button state and reloads the prompt when restored from bfcache (pageshow persisted)", async () => {
		seedUsers({[UID_ALICE]: makeStoredUser("alice@codeflow.test", "tok-a", {username: "alice"})});
		let getCalls = 0;
		const requests = recordRequests(AUTHORIZE, () => {
			if (requests.at(-1)?.body) {
				return Response.json({location: "https://app.example/callback?code=xyz&state=nonce-1"});
			}
			getCalls++;
			return Response.json(makePrompt());
		});
		const loadSpy = vi.spyOn(pageNav, "load").mockImplementation(() => {});

		history.replaceState(
			null,
			"",
			`/oauth2/authorize?response_type=code&client_id=9&redirect_uri=${encodeURIComponent("https://app.example/callback")}&scope=identify&instance=${encodeURIComponent(WELLKNOWN)}`,
		);
		mountServedPage(pageHtml);
		await initAuthorizePage();

		const approve = document.getElementById("AcceptInvite") as HTMLButtonElement;
		approve.click();
		await vi.waitFor(() => expect(loadSpy).toHaveBeenCalledTimes(1));
		expect(approve.disabled).toBe(true);

		// Simulate pressing Back and the browser restoring the page from bfcache.
		window.dispatchEvent(new PageTransitionEvent("pageshow", {persisted: true}));
		await vi.waitFor(() => expect(getCalls).toBe(2));
		await vi.waitFor(() => expect(approve.disabled).toBe(false));
		expect(approve.textContent).toBe(I18n.oauth2.authorize());
		expect((document.querySelector(".oauthDenyButton") as HTMLButtonElement).disabled).toBe(false);
	});

	it("aborts a superseded bot-invite fetch when initAuthorizePage is called again", async () => {
		seedUsers({[UID_ALICE]: makeStoredUser("alice@codeflow.test", "tok-a", {username: "alice"})});
		let releaseBot: ((res: Response) => void) | undefined;
		recordRequests(
			AUTHORIZE + "/",
			() =>
				new Promise<Response>((resolve) => {
					releaseBot = resolve;
				}),
		);
		recordRequests(AUTHORIZE, () => Response.json(makePrompt()));

		history.replaceState(
			null,
			"",
			`/oauth2/authorize?client_id=9&instance=${encodeURIComponent(WELLKNOWN)}`,
		);
		mountServedPage(pageHtml);
		await initAuthorizePage();
		await vi.waitFor(() => expect(releaseBot).toBeDefined());

		// Supersede with a code-flow run before the bot-invite response settles.
		history.replaceState(
			null,
			"",
			`/oauth2/authorize?response_type=code&client_id=9&redirect_uri=${encodeURIComponent("https://app.example/callback")}&scope=identify&instance=${encodeURIComponent(WELLKNOWN)}`,
		);
		mountServedPage(pageHtml);
		await initAuthorizePage();

		// Late bot-invite answer from the superseded run must not overwrite the code-flow card.
		releaseBot!(
			Response.json({
				guilds: [],
				application: {description: "Stale Bot Description"},
				bot: {id: "1200000000000000099", username: "StaleBot", avatar: null},
			}),
		);
		await drain();
		expect(document.getElementById("invitename")?.textContent).toBe(
			I18n.oauth2.authorizeTitle("Tzurot Web"),
		);
	});

	it("meets WCAG AA contrast (>=4.5:1) and >=24px interactive targets across all built-in themes", async () => {
		seedUsers({[UID_ALICE]: makeStoredUser("alice@codeflow.test", "tok-a", {username: "alice"})});
		recordRequests(AUTHORIZE, () => Response.json(makePrompt()));
		history.replaceState(
			null,
			"",
			`/oauth2/authorize?response_type=code&client_id=9&redirect_uri=${encodeURIComponent("https://app.example/callback")}&scope=identify%20email&instance=${encodeURIComponent(WELLKNOWN)}`,
		);
		mountServedPage(pageHtml);
		await initAuthorizePage();

		const errorBox = document.querySelector(".oauthError") as HTMLElement;
		errorBox.textContent = "Test error";
		errorBox.hidden = false;

		const channels = (color: string) => {
			const nums = color.match(/-?\d+(\.\d+)?(e-?\d+)?/g)!.map(Number);
			const srgb = color.startsWith("color(");
			const [r, g, b] = nums.slice(0, 3).map((v) => (srgb ? v * 255 : v));
			return [r, g, b, nums[3] ?? 1];
		};
		const over = (top: string, under: string) => {
			const [r, g, b, a] = channels(top);
			const base = channels(under);
			const mixed = [r, g, b].map((v, i) => v * a + base[i] * (1 - a));
			return `rgb(${mixed.join(", ")})`;
		};
		const lum = (color: string) => {
			const [r, g, b] = channels(color)
				.slice(0, 3)
				.map((v) => {
					const c = v / 255;
					return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
				});
			return 0.2126 * r + 0.7152 * g + 0.0722 * b;
		};
		const ratio = (fg: string, bg: string) => {
			const l1 = lum(over(fg, bg));
			const l2 = lum(bg);
			return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
		};

		const card = document.getElementById("invitebody")!;
		// Disable button background transitions so synchronous theme switches settle immediately.
		const noTrans = document.createElement("style");
		noTrans.textContent = "* { transition: none !important; }";
		document.head.append(noTrans);
		const defaultAccent = new UserPreferences().accentColor;
		const themes: Array<{theme: string; accent: string}> = [
			{theme: "Dark", accent: defaultAccent},
			{theme: "Light", accent: defaultAccent},
			{theme: "WHITE", accent: defaultAccent},
			{theme: "Onyx", accent: defaultAccent},
			{theme: "Fuzzy", accent: defaultAccent},
			{theme: "BetMidrash", accent: defaultAccent},
			{theme: "BetMidrash-Light", accent: defaultAccent},
			{theme: "BetMidrash-AMOLED", accent: defaultAccent},
			{theme: "Dark-Accent", accent: defaultAccent},
			{theme: "Dark-Accent", accent: "#ffff00"},
			{theme: "Dark-Accent", accent: "#000000"},
			{theme: "Dark-Accent", accent: "#ffffff"},
		];

		try {
			for (const {theme, accent} of themes) {
				const tag = `${theme}(${accent})`;
				document.documentElement.style.setProperty("--accent-color", accent);
				document.body.className = `${theme}-theme`;
				const cardBg = getComputedStyle(card).backgroundColor;
				const accountRowBg = over(
					getComputedStyle(document.querySelector(".oauthAccountRow")!).backgroundColor,
					cardBg,
				);
				for (const selector of [
					".oauthApproveButton",
					".oauthDenyButton",
					".oauthSwitchAccount",
					".oauthError",
				]) {
					const el = document.querySelector(selector) as HTMLElement;
					const cs = getComputedStyle(el);
					const bg = over(cs.backgroundColor, cardBg);
					expect(ratio(cs.color, bg), `${tag} ${selector} contrast`).toBeGreaterThanOrEqual(4.5);
					if (el.tagName === "BUTTON") {
						expect(
							el.getBoundingClientRect().height,
							`${tag} ${selector} height`,
						).toBeGreaterThanOrEqual(24);
					}
				}
				for (const [selector, under] of [
					[".oauthRedirectInfo", cardBg],
					[".oauthScopeItem p", cardBg],
					[".oauthAccountLabel", accountRowBg],
					[".oauthAccountName", accountRowBg],
				] as const) {
					const el = document.querySelector(selector) as HTMLElement;
					expect(
						ratio(getComputedStyle(el).color, under),
						`${tag} ${selector} contrast`,
					).toBeGreaterThanOrEqual(4.5);
				}
			}
		} finally {
			noTrans.remove();
			document.documentElement.style.setProperty("--accent-color", defaultAccent);
		}
	});
});
