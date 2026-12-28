import {afterEach, describe, expect, it, vi} from "vitest";
import {captureRequests} from "./test/setup";

// The app's modules import each other in cycles that evaluate correctly only in the entry's
// order (index.ts imports localuser first).
const {Localuser} = await import("./localuser");
const {Dialog, Options} = await import("./settings");
const {I18n} = await import("./i18n");
const {Specialuser} = await import("./utils/utils.js");
const {buildAccountHeaders} = await import("./utils/accountHeaders");

const API = "http://mfa-forms.test/api/v9";

type SubForm = {
	submit(): Promise<void>;
	names: Map<string, {value: string}>;
	owner: InstanceType<typeof Options>;
	options: {container: WeakRef<HTMLDivElement>};
	mfaRetry?: {token?: () => string | null; store?: (t: string | null) => void};
};
type CapturedMeta = {method: string; headers: Headers};

const metaByUrl = new Map<string, CapturedMeta[]>();

afterEach(() => {
	vi.restoreAllMocks();
	metaByUrl.clear();
	document.body.replaceChildren();
	localStorage.clear();
});

function spyFetchMeta() {
	const baseFetch = globalThis.fetch;
	vi.spyOn(globalThis, "fetch").mockImplementation((input, init) => {
		const url = new URL(input instanceof Request ? input.url : input, location.href);
		const method = (
			init?.method ?? (input instanceof Request ? input.method : "GET")
		).toUpperCase();
		metaByUrl.get(url.origin + url.pathname)?.push({
			method,
			headers: new Headers(init?.headers),
		});
		return baseFetch(input, init);
	});
}

function captureWithMeta(
	url: string,
	respond: (req: {body: unknown; headers: Headers; method: string}) => Response | Promise<Response>,
) {
	const metas: CapturedMeta[] = [];
	metaByUrl.set(url, metas);
	const bodies = captureRequests(url, () => {
		const meta = metas.at(-1)!;
		return respond({body: bodies.at(-1), headers: meta.headers, method: meta.method});
	});
	return {bodies, metas};
}

function capturePrompts() {
	const promptForms: SubForm[] = [];
	const subForms: SubForm[] = [];
	const addForm = Options.prototype.addForm;
	vi.spyOn(Options.prototype, "addForm").mockImplementation(function (
		this: InstanceType<typeof Options>,
		...args: Parameters<typeof addForm>
	) {
		const form = addForm.apply(this, args);
		if (args[2]?.fetchURL?.endsWith("/users/@me/mfa/totp")) {
			promptForms.push(form as unknown as SubForm);
		}
		return form;
	});
	const addSubForm = Options.prototype.addSubForm;
	vi.spyOn(Options.prototype, "addSubForm").mockImplementation(function (
		this: InstanceType<typeof Options>,
		...args: Parameters<typeof addSubForm>
	) {
		const sub = addSubForm.apply(this, args);
		subForms.push(sub as unknown as SubForm);
		return sub;
	});
	return {promptForms, subForms};
}

function stubUserSettings() {
	captureRequests(API + "/users/@me/connections", () => Response.json([]));
	captureRequests(API + "/connections", () => Response.json({}));
	captureRequests(API + "/teams", () => Response.json([]));
	captureRequests(API + "/applications", () => Response.json([]));
	captureRequests(API + "/policies/instance/", () => Response.json({instanceName: "T"}));
	captureRequests(API + "/auth/sessions", () => Response.json({user_sessions: []}));
}

function makeSettingsUser(mfaEnabled: boolean, tag: string) {
	const userinfo = new Specialuser({
		serverurls: {
			api: API,
			cdn: "http://mfa-forms.test",
			gateway: "ws://mfa-forms.test",
			wellknown: "http://mfa-forms.test",
			authCookie: true,
		},
		email: `${tag}@mfa-forms.test`,
		token: `old-${tag}`,
		loggedin: true,
		localuserStore: {guilds: {}, channels: {}, user: {}},
	});
	const info = JSON.parse(
		localStorage.getItem("userinfos") || JSON.stringify({currentuser: null, users: {}}),
	);
	info.users[userinfo.uid] = userinfo.toJSON();
	info.currentuser = userinfo.uid;
	localStorage.setItem("userinfos", JSON.stringify(info));
	const headers = buildAccountHeaders(userinfo);
	const user = Object.assign(Object.create(Localuser.prototype), {
		info: {api: API, cdn: "http://mfa-forms.test", wellknown: "http://mfa-forms.test"},
		headers,
		mfa_enabled: mfaEnabled,
		user: {
			id: "me",
			pronouns: "",
			bio: {rawString: ""},
			getpfpsrc: () => "",
			clone: () => ({
				pronouns: "",
				bio: "",
				buildprofile: async () => document.createElement("div"),
			}),
		},
		rights: {allow: 0, hasPermission: () => false},
		inrelation: new Set(),
		channelids: new Map(),
		userinfo,
		userMap: new Map(),
		botTokens: new Map(),
		guilds: [],
		trace: [],
	}) as unknown as InstanceType<typeof Localuser>;
	return {user, userinfo, headers};
}

async function openSecuritySubForm(
	user: InstanceType<typeof Localuser>,
	buttonLabel: string,
	subForms: SubForm[],
): Promise<SubForm> {
	await user.showusersettings();
	[...document.querySelectorAll<HTMLButtonElement>(".SettingsButton")]
		.find((b) => b.textContent === I18n.localuser.accountSettings())!
		.click();
	[...document.querySelectorAll<HTMLButtonElement>("button")]
		.find((b) => b.textContent === buttonLabel)!
		.click();
	return subForms.at(-1)!;
}

function fillPasswordChange(sub: SubForm, oldPw: string, newPw: string) {
	sub.names.get("password")!.value = oldPw;
	const root = sub.options.container.deref();
	if (!root) throw new Error("Missing sub-form container");
	for (const label of [I18n.localuser["newPassword:"](), I18n.login.enterPAgain()]) {
		const input = root.querySelector<HTMLInputElement>(
			`input[type="password"][aria-label="${CSS.escape(label)}"]`,
		);
		if (!input) throw new Error(`Missing password input: ${label}`);
		input.value = newPw;
		input.dispatchEvent(new Event("input", {bubbles: true}));
	}
}

function mockWebAuthnAssertion(token: string) {
	const {bodies: webauthnSent} = captureWithMeta(API + "/users/@me/mfa/webauthn", ({body}) =>
		(body as {ticket?: string})?.ticket
			? Response.json({token})
			: Response.json({
					ticket: "wk-ticket-1",
					challenge: JSON.stringify({publicKey: {challenge: "abc="}}),
				}),
	);
	const rawId = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]).buffer;
	const authenticatorData = new Uint8Array([9, 10]).buffer;
	const clientDataJSON = new Uint8Array([11, 12]).buffer;
	const signature = new Uint8Array([13, 14]).buffer;
	vi.spyOn(navigator.credentials, "get").mockResolvedValue({
		rawId,
		response: {authenticatorData, clientDataJSON, signature},
	} as never);
	const expectedCode = JSON.stringify({
		rawId: btoa(String.fromCharCode(1, 2, 3, 4, 5, 6, 7, 8)),
		response: {
			authenticatorData: btoa(String.fromCharCode(9, 10)),
			clientDataJSON: btoa(String.fromCharCode(11, 12)),
			signature: btoa(String.fromCharCode(13, 14)),
		},
	});
	return {webauthnSent, expectedCode};
}

function waitForPrompt(promptForms: SubForm[], index = 0) {
	return vi.waitFor(() => {
		const p = promptForms[index];
		if (!p) throw new Error("MFA prompt never opened");
		return p;
	});
}

function dismissTopPrompt() {
	const promptBg = [...document.querySelectorAll<HTMLElement>(".background")].at(-1);
	expect(promptBg).toBeDefined();
	promptBg!.dispatchEvent(new KeyboardEvent("keydown", {key: "Escape"}));
}

function mfaRequired() {
	return Response.json({code: 60003, message: "Two factor required"}, {status: 400});
}

describe("change-password form MFA retry", () => {
	it("prompts for TOTP on 60003, retries with X-Discord-MFA-Authorization, and omits inline code", async () => {
		await I18n.done;
		spyFetchMeta();
		stubUserSettings();
		const {promptForms, subForms} = capturePrompts();
		const {bodies: sent, metas} = captureWithMeta(API + "/users/@me/", ({headers}) =>
			headers.get("x-discord-mfa-authorization")
				? Response.json({id: "me", newToken: "rot-pw-totp"})
				: mfaRequired(),
		);
		const totpSent = captureRequests(API + "/users/@me/mfa/totp", () =>
			Response.json({token: "mfa-tok-pw"}),
		);
		const {user, userinfo, headers} = makeSettingsUser(true, "pw-totp");
		const sub = await openSecuritySubForm(user, I18n.localuser.changePassword(), subForms);
		const returnFromSub = vi.spyOn(sub.owner, "returnFromSub");

		expect(sub.names.has("code")).toBe(false);
		fillPasswordChange(sub, "old-pw", "new-pw");
		const done = sub.submit();
		const prompt = await waitForPrompt(promptForms);
		prompt.names.get("code")!.value = "123456";
		await prompt.submit();
		await done;

		expect(totpSent).toEqual([{code: "123456"}]);
		expect(sent).toEqual([
			{password: "old-pw", new_password: "new-pw"},
			{password: "old-pw", new_password: "new-pw"},
		]);
		expect(metas.map((m) => m.headers.get("x-discord-mfa-authorization"))).toEqual([
			null,
			"mfa-tok-pw",
		]);
		expect(userinfo.token).toBe("rot-pw-totp");
		expect(headers.Authorization).toBe("rot-pw-totp");
		expect(returnFromSub).toHaveBeenCalledOnce();
	});

	it("runs the two-phase WebAuthn flow for a security-key-only account on 60003", async () => {
		await I18n.done;
		spyFetchMeta();
		stubUserSettings();
		const {promptForms, subForms} = capturePrompts();
		const {bodies: sent, metas} = captureWithMeta(API + "/users/@me/", ({headers}) =>
			headers.get("x-discord-mfa-authorization")
				? Response.json({id: "me", newToken: "rot-pw-key"})
				: mfaRequired(),
		);
		const {webauthnSent, expectedCode} = mockWebAuthnAssertion("webauthn-pw-tok");
		const {user, userinfo, headers} = makeSettingsUser(false, "pw-key");
		const sub = await openSecuritySubForm(user, I18n.localuser.changePassword(), subForms);
		const returnFromSub = vi.spyOn(sub.owner, "returnFromSub");

		fillPasswordChange(sub, "old-pw", "new-pw");
		await sub.submit();

		expect(promptForms).toHaveLength(0);
		expect(webauthnSent).toEqual([{}, {ticket: "wk-ticket-1", code: expectedCode}]);
		expect(sent).toEqual([
			{password: "old-pw", new_password: "new-pw"},
			{password: "old-pw", new_password: "new-pw"},
		]);
		expect(metas.map((m) => m.headers.get("x-discord-mfa-authorization"))).toEqual([
			null,
			"webauthn-pw-tok",
		]);
		expect(userinfo.token).toBe("rot-pw-key");
		expect(headers.Authorization).toBe("rot-pw-key");
		expect(returnFromSub).toHaveBeenCalledOnce();
	});

	it("succeeds in one request without MFA prompts for an account without a second factor", async () => {
		await I18n.done;
		spyFetchMeta();
		stubUserSettings();
		const {promptForms, subForms} = capturePrompts();
		const {bodies: sent, metas} = captureWithMeta(API + "/users/@me/", () =>
			Response.json({id: "me", newToken: "rot-pw-plain"}),
		);
		const totpSent = captureRequests(API + "/users/@me/mfa/totp", () =>
			Response.json({token: "unexpected"}),
		);
		const webauthnSent = captureRequests(API + "/users/@me/mfa/webauthn", () =>
			Response.json({token: "unexpected"}),
		);
		const {user, userinfo} = makeSettingsUser(false, "pw-plain");
		const sub = await openSecuritySubForm(user, I18n.localuser.changePassword(), subForms);
		const returnFromSub = vi.spyOn(sub.owner, "returnFromSub");

		fillPasswordChange(sub, "old-pw", "new-pw");
		await sub.submit();

		expect(sent).toEqual([{password: "old-pw", new_password: "new-pw"}]);
		expect(metas.map((m) => m.headers.get("x-discord-mfa-authorization"))).toEqual([null]);
		expect(promptForms).toHaveLength(0);
		expect(totpSent).toEqual([]);
		expect(webauthnSent).toEqual([]);
		expect(userinfo.token).toBe("rot-pw-plain");
		expect(returnFromSub).toHaveBeenCalledOnce();
	});

	it("cancelling the MFA prompt saves nothing and leaves the form usable for a later submit", async () => {
		await I18n.done;
		spyFetchMeta();
		stubUserSettings();
		const {promptForms, subForms} = capturePrompts();
		const {bodies: sent, metas} = captureWithMeta(API + "/users/@me/", ({headers}) =>
			headers.get("x-discord-mfa-authorization")
				? Response.json({id: "me", newToken: "rot-pw-after-cancel"})
				: mfaRequired(),
		);
		const totpSent = captureRequests(API + "/users/@me/mfa/totp", () =>
			Response.json({token: "mfa-tok-pw-2"}),
		);
		const {user, userinfo} = makeSettingsUser(true, "pw-cancel");
		const sub = await openSecuritySubForm(user, I18n.localuser.changePassword(), subForms);
		const returnFromSub = vi.spyOn(sub.owner, "returnFromSub");

		fillPasswordChange(sub, "old-pw", "new-pw");
		const first = sub.submit();
		await waitForPrompt(promptForms, 0);
		dismissTopPrompt();
		await first;

		expect(sent).toEqual([{password: "old-pw", new_password: "new-pw"}]);
		expect(totpSent).toEqual([]);
		expect(userinfo.token).toBe("old-pw-cancel");
		expect(returnFromSub).not.toHaveBeenCalled();
		expect(document.body.textContent).toContain("Two factor required");

		const second = sub.submit();
		const prompt2 = await waitForPrompt(promptForms, 1);
		prompt2.names.get("code")!.value = "654321";
		await prompt2.submit();
		await second;

		expect(totpSent).toEqual([{code: "654321"}]);
		expect(sent).toHaveLength(3);
		expect(metas.map((m) => m.headers.get("x-discord-mfa-authorization"))).toEqual([
			null,
			null,
			"mfa-tok-pw-2",
		]);
		expect(userinfo.token).toBe("rot-pw-after-cancel");
		expect(returnFromSub).toHaveBeenCalledOnce();
	});
});

describe("change-email form MFA retry", () => {
	it("prompts for TOTP on 60003, retries with X-Discord-MFA-Authorization, and omits inline code", async () => {
		await I18n.done;
		spyFetchMeta();
		stubUserSettings();
		const {promptForms, subForms} = capturePrompts();
		const {bodies: sent, metas} = captureWithMeta(API + "/users/@me/", ({headers}) =>
			headers.get("x-discord-mfa-authorization")
				? Response.json({id: "me", email: "next@mfa-forms.test"})
				: mfaRequired(),
		);
		const totpSent = captureRequests(API + "/users/@me/mfa/totp", () =>
			Response.json({token: "mfa-tok-email"}),
		);
		const {user} = makeSettingsUser(true, "email-totp");
		const sub = await openSecuritySubForm(user, I18n.localuser.changeEmail(), subForms);
		const returnFromSub = vi.spyOn(sub.owner, "returnFromSub");

		expect(sub.names.has("code")).toBe(false);
		sub.names.get("password")!.value = "cur-pw";
		sub.names.get("email")!.value = "next@mfa-forms.test";
		const done = sub.submit();
		const prompt = await waitForPrompt(promptForms);
		prompt.names.get("code")!.value = "123456";
		await prompt.submit();
		await done;

		expect(totpSent).toEqual([{code: "123456"}]);
		expect(sent).toEqual([
			{password: "cur-pw", email: "next@mfa-forms.test"},
			{password: "cur-pw", email: "next@mfa-forms.test"},
		]);
		expect(metas.map((m) => m.headers.get("x-discord-mfa-authorization"))).toEqual([
			null,
			"mfa-tok-email",
		]);
		expect(returnFromSub).toHaveBeenCalledOnce();
	});

	it("runs the two-phase WebAuthn flow for a security-key-only account on 60003", async () => {
		await I18n.done;
		spyFetchMeta();
		stubUserSettings();
		const {promptForms, subForms} = capturePrompts();
		const {bodies: sent, metas} = captureWithMeta(API + "/users/@me/", ({headers}) =>
			headers.get("x-discord-mfa-authorization")
				? Response.json({id: "me", email: "key@mfa-forms.test"})
				: mfaRequired(),
		);
		const {webauthnSent, expectedCode} = mockWebAuthnAssertion("webauthn-email-tok");
		const {user} = makeSettingsUser(false, "email-key");
		const sub = await openSecuritySubForm(user, I18n.localuser.changeEmail(), subForms);
		const returnFromSub = vi.spyOn(sub.owner, "returnFromSub");

		sub.names.get("password")!.value = "cur-pw";
		sub.names.get("email")!.value = "key@mfa-forms.test";
		await sub.submit();

		expect(promptForms).toHaveLength(0);
		expect(webauthnSent).toEqual([{}, {ticket: "wk-ticket-1", code: expectedCode}]);
		expect(sent).toEqual([
			{password: "cur-pw", email: "key@mfa-forms.test"},
			{password: "cur-pw", email: "key@mfa-forms.test"},
		]);
		expect(metas.map((m) => m.headers.get("x-discord-mfa-authorization"))).toEqual([
			null,
			"webauthn-email-tok",
		]);
		expect(returnFromSub).toHaveBeenCalledOnce();
	});

	it("succeeds in one request without MFA prompts for an account without a second factor", async () => {
		await I18n.done;
		spyFetchMeta();
		stubUserSettings();
		const {promptForms, subForms} = capturePrompts();
		const {bodies: sent, metas} = captureWithMeta(API + "/users/@me/", () =>
			Response.json({id: "me", email: "plain@mfa-forms.test"}),
		);
		const totpSent = captureRequests(API + "/users/@me/mfa/totp", () =>
			Response.json({token: "unexpected"}),
		);
		const webauthnSent = captureRequests(API + "/users/@me/mfa/webauthn", () =>
			Response.json({token: "unexpected"}),
		);
		const {user} = makeSettingsUser(false, "email-plain");
		const sub = await openSecuritySubForm(user, I18n.localuser.changeEmail(), subForms);
		const returnFromSub = vi.spyOn(sub.owner, "returnFromSub");

		sub.names.get("password")!.value = "cur-pw";
		sub.names.get("email")!.value = "plain@mfa-forms.test";
		await sub.submit();

		expect(sent).toEqual([{password: "cur-pw", email: "plain@mfa-forms.test"}]);
		expect(metas.map((m) => m.headers.get("x-discord-mfa-authorization"))).toEqual([null]);
		expect(promptForms).toHaveLength(0);
		expect(totpSent).toEqual([]);
		expect(webauthnSent).toEqual([]);
		expect(returnFromSub).toHaveBeenCalledOnce();
	});

	it("cancelling the MFA prompt saves nothing and leaves the form usable for a later submit", async () => {
		await I18n.done;
		spyFetchMeta();
		stubUserSettings();
		const {promptForms, subForms} = capturePrompts();
		const {bodies: sent, metas} = captureWithMeta(API + "/users/@me/", ({headers}) =>
			headers.get("x-discord-mfa-authorization")
				? Response.json({id: "me", email: "retry@mfa-forms.test"})
				: mfaRequired(),
		);
		const totpSent = captureRequests(API + "/users/@me/mfa/totp", () =>
			Response.json({token: "mfa-tok-email-2"}),
		);
		const {user} = makeSettingsUser(true, "email-cancel");
		const sub = await openSecuritySubForm(user, I18n.localuser.changeEmail(), subForms);
		const returnFromSub = vi.spyOn(sub.owner, "returnFromSub");

		sub.names.get("password")!.value = "cur-pw";
		sub.names.get("email")!.value = "retry@mfa-forms.test";
		const first = sub.submit();
		await waitForPrompt(promptForms, 0);
		dismissTopPrompt();
		await first;

		expect(sent).toEqual([{password: "cur-pw", email: "retry@mfa-forms.test"}]);
		expect(totpSent).toEqual([]);
		expect(returnFromSub).not.toHaveBeenCalled();
		expect(document.body.textContent).toContain("Two factor required");

		const second = sub.submit();
		const prompt2 = await waitForPrompt(promptForms, 1);
		prompt2.names.get("code")!.value = "654321";
		await prompt2.submit();
		await second;

		expect(totpSent).toEqual([{code: "654321"}]);
		expect(sent).toHaveLength(3);
		expect(metas.map((m) => m.headers.get("x-discord-mfa-authorization"))).toEqual([
			null,
			null,
			"mfa-tok-email-2",
		]);
		expect(returnFromSub).toHaveBeenCalledOnce();
	});
});

describe("application-edit form MFA retry", () => {
	const BASE_APP = {
		id: "a1",
		name: "Original App",
		description: "",
		icon: null,
		privacy_policy_url: "",
		terms_of_service_url: "",
		bot_public: true,
		bot_require_code_grant: false,
		bot: null,
		verify_key: "",
		flags: 0,
	};

	async function openAppEditForm(
		mfaEnabled: boolean,
		onPatch: (req: {body: unknown; headers: Headers}) => Response,
	) {
		await I18n.done;
		spyFetchMeta();
		const {promptForms, subForms} = capturePrompts();
		const patchBodies: unknown[] = [];
		const patchHeaders: Headers[] = [];
		captureWithMeta(API + "/applications/a1", ({method, body, headers}) => {
			if (method === "GET") return Response.json(BASE_APP);
			patchBodies.push(body);
			patchHeaders.push(headers);
			return onPatch({body, headers});
		});
		const {user} = makeSettingsUser(mfaEnabled, "app-edit");
		const dialog = new Dialog("");
		dialog.show();
		await user.manageApplication("a1", dialog.options, () => {});
		const form = subForms.at(-1)!;
		return {form, promptForms, patchBodies, patchHeaders};
	}

	it("prompts for TOTP on 60003 and retries with X-Discord-MFA-Authorization", async () => {
		const totpSent = captureRequests(API + "/users/@me/mfa/totp", () =>
			Response.json({token: "mfa-tok-app"}),
		);
		const {form, promptForms, patchBodies, patchHeaders} = await openAppEditForm(
			true,
			({headers}) =>
				headers.get("x-discord-mfa-authorization")
					? Response.json({...BASE_APP, name: "Renamed App"})
					: mfaRequired(),
		);

		form.names.get("name")!.value = "Renamed App";
		const done = form.submit();
		const prompt = await waitForPrompt(promptForms);
		prompt.names.get("code")!.value = "123456";
		await prompt.submit();
		await done;

		expect(totpSent).toEqual([{code: "123456"}]);
		expect(patchBodies).toEqual([{name: "Renamed App"}, {name: "Renamed App"}]);
		expect(patchHeaders.map((h) => h.get("x-discord-mfa-authorization"))).toEqual([
			null,
			"mfa-tok-app",
		]);
		// Baseline updated on save: re-submitting with no further edits sends no PATCH.
		await form.submit();
		expect(patchBodies).toHaveLength(2);
	});

	it("runs the two-phase WebAuthn flow for a security-key-only account on 60003", async () => {
		const {webauthnSent, expectedCode} = mockWebAuthnAssertion("webauthn-app-tok");
		const {form, promptForms, patchBodies, patchHeaders} = await openAppEditForm(
			false,
			({headers}) =>
				headers.get("x-discord-mfa-authorization")
					? Response.json({...BASE_APP, name: "Key App"})
					: mfaRequired(),
		);

		form.names.get("name")!.value = "Key App";
		await form.submit();

		expect(promptForms).toHaveLength(0);
		expect(webauthnSent).toEqual([{}, {ticket: "wk-ticket-1", code: expectedCode}]);
		expect(patchBodies).toEqual([{name: "Key App"}, {name: "Key App"}]);
		expect(patchHeaders.map((h) => h.get("x-discord-mfa-authorization"))).toEqual([
			null,
			"webauthn-app-tok",
		]);
		await form.submit();
		expect(patchBodies).toHaveLength(2);
	});

	it("succeeds in one request without MFA prompts for an account without a second factor", async () => {
		const totpSent = captureRequests(API + "/users/@me/mfa/totp", () =>
			Response.json({token: "unexpected"}),
		);
		const webauthnSent = captureRequests(API + "/users/@me/mfa/webauthn", () =>
			Response.json({token: "unexpected"}),
		);
		const {form, promptForms, patchBodies, patchHeaders} = await openAppEditForm(false, () =>
			Response.json({...BASE_APP, name: "Plain App"}),
		);

		form.names.get("name")!.value = "Plain App";
		await form.submit();

		expect(patchBodies).toEqual([{name: "Plain App"}]);
		expect(patchHeaders.map((h) => h.get("x-discord-mfa-authorization"))).toEqual([null]);
		expect(promptForms).toHaveLength(0);
		expect(totpSent).toEqual([]);
		expect(webauthnSent).toEqual([]);
		await form.submit();
		expect(patchBodies).toHaveLength(1);
	});

	it("cancelling the MFA prompt saves nothing and leaves the form usable for a later submit", async () => {
		const totpSent = captureRequests(API + "/users/@me/mfa/totp", () =>
			Response.json({token: "mfa-tok-app-2"}),
		);
		const {form, promptForms, patchBodies, patchHeaders} = await openAppEditForm(
			true,
			({headers}) =>
				headers.get("x-discord-mfa-authorization")
					? Response.json({...BASE_APP, name: "Retry App"})
					: mfaRequired(),
		);

		form.names.get("name")!.value = "Retry App";
		const first = form.submit();
		await waitForPrompt(promptForms, 0);
		dismissTopPrompt();
		await first;

		expect(patchBodies).toEqual([{name: "Retry App"}]);
		expect(totpSent).toEqual([]);
		expect(document.body.textContent).toContain("Two factor required");

		// Baseline was not updated on cancel, so submitting the same form again still sends
		// the pending edit and completes once the second factor is entered.
		const second = form.submit();
		const prompt2 = await waitForPrompt(promptForms, 1);
		prompt2.names.get("code")!.value = "654321";
		await prompt2.submit();
		await second;

		expect(totpSent).toEqual([{code: "654321"}]);
		expect(patchBodies).toEqual([{name: "Retry App"}, {name: "Retry App"}, {name: "Retry App"}]);
		expect(patchHeaders.map((h) => h.get("x-discord-mfa-authorization"))).toEqual([
			null,
			null,
			"mfa-tok-app-2",
		]);
		await form.submit();
		expect(patchBodies).toHaveLength(3);
	});

	it("sends a cached MFA token on the first submit attempt with zero prompts", async () => {
		const {form, promptForms, patchBodies, patchHeaders} = await openAppEditForm(
			true,
			({headers}) =>
				headers.get("x-discord-mfa-authorization") === "cached-tok-1"
					? Response.json({...BASE_APP, name: "Cached App"})
					: mfaRequired(),
		);
		const user = (form.mfaRetry as {store?: (t: string | null) => void})!;
		user.store?.("cached-tok-1");

		form.names.get("name")!.value = "Cached App";
		await form.submit();

		expect(promptForms).toHaveLength(0);
		expect(patchBodies).toEqual([{name: "Cached App"}]);
		expect(patchHeaders.map((h) => h.get("x-discord-mfa-authorization"))).toEqual(["cached-tok-1"]);
	});

	it("clears a stale cached MFA token rejected with 60003, prompts once, and retries", async () => {
		const totpSent = captureRequests(API + "/users/@me/mfa/totp", () =>
			Response.json({token: "fresh-mfa-tok"}),
		);
		const {form, promptForms, patchBodies, patchHeaders} = await openAppEditForm(
			true,
			({headers}) =>
				headers.get("x-discord-mfa-authorization") === "fresh-mfa-tok"
					? Response.json({...BASE_APP, name: "Refreshed App"})
					: mfaRequired(),
		);
		const retry = form.mfaRetry as {
			token?: () => string | null;
			store?: (t: string | null) => void;
		};
		retry.store?.("stale-tok-1");

		form.names.get("name")!.value = "Refreshed App";
		const done = form.submit();
		const prompt = await waitForPrompt(promptForms);
		expect(retry.token?.()).toBeNull();
		prompt.names.get("code")!.value = "123456";
		await prompt.submit();
		await done;

		expect(totpSent).toEqual([{code: "123456"}]);
		expect(patchBodies).toEqual([{name: "Refreshed App"}, {name: "Refreshed App"}]);
		expect(patchHeaders.map((h) => h.get("x-discord-mfa-authorization"))).toEqual([
			"stale-tok-1",
			"fresh-mfa-tok",
		]);
		expect(retry.token?.()).toBe("fresh-mfa-tok");
	});
});
