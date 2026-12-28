import {afterEach, beforeEach, expect, it, vi} from "vitest";
import {addInstance, captureRequests, recordRequests} from "./test/setup";

// The app's modules import each other in cycles that evaluate correctly only in the entry's
// order (index.ts imports localuser first).
await import("./localuser");
const {I18n} = await import("./i18n");
const {makeRegister} = await import("./register");
const {pageNav} = await import("./utils/netUtils");
const {cookieModeHosts} = await import("./utils/accountHeaders");
await I18n.done;

const INITIAL_URL = window.location.pathname + window.location.search + window.location.hash;
const SAVED_USERINFOS = localStorage.getItem("userinfos");
const SAVED_ACTIVE_USER = sessionStorage.getItem("activeuser");

function storedInstance() {
	return JSON.parse(localStorage.getItem("instanceinfo") ?? "null") as {api: string} | null;
}

function newest<T extends Element>(selector: string) {
	const all = document.querySelectorAll<T>(selector);
	return all[all.length - 1];
}

async function pickInstance(value: string) {
	const input = newest<HTMLInputElement>('input[list="instances"]');
	input.value = value;
	input.dispatchEvent(new Event("input"));
	await vi.waitUntil(() => storedInstance()?.api === value + "/api/v9", {timeout: 2000});
}

function signupCodeInput(): HTMLInputElement | undefined {
	const elements = [...document.querySelectorAll<HTMLElement>(".optionElement")];
	for (let i = elements.length - 1; i >= 0; i--) {
		const span = elements[i].querySelector("span");
		if (span?.textContent === "Signup code:") {
			return elements[i].querySelector<HTMLInputElement>("input") ?? undefined;
		}
	}
	return undefined;
}

function setInputValue(input: HTMLInputElement, value: string) {
	input.value = value;
	input.dispatchEvent(new Event("input"));
}

function submitRegister() {
	newest<HTMLInputElement>('input[type="checkbox"]').checked = true;
	newest<HTMLButtonElement>("button.createAccount").click();
}

beforeEach(() => {
	cookieModeHosts.clear();
	localStorage.removeItem("instanceinfo");
	localStorage.setItem("userinfos", JSON.stringify({currentuser: null, users: {}}));
	sessionStorage.removeItem("activeuser");
});

afterEach(() => {
	cookieModeHosts.clear();
	window.history.replaceState(null, "", INITIAL_URL);
	if (SAVED_USERINFOS === null) localStorage.removeItem("userinfos");
	else localStorage.setItem("userinfos", SAVED_USERINFOS);
	if (SAVED_ACTIVE_USER === null) sessionStorage.removeItem("activeuser");
	else sessionStorage.setItem("activeuser", SAVED_ACTIVE_USER);
	vi.restoreAllMocks();
	document.body.replaceChildren();
});

it("hides the signup-code field on an open instance and omits Referrer on submit", async () => {
	addInstance("http://open-reg.test", 0);
	captureRequests("http://open-reg.test/api/v9/policies/instance/config", () =>
		Response.json({
			register_allowNewRegistration: true,
			register_disabled: false,
			register_requireInvite: false,
		}),
	);
	const regs = recordRequests("http://open-reg.test/api/v9/auth/register", () => {
		return new Promise<Response>(() => {});
	});

	makeRegister(false, "", () => {});
	await pickInstance("http://open-reg.test");

	const input = signupCodeInput();
	expect(input).toBeDefined();
	expect(input!.checkVisibility()).toBe(false);

	submitRegister();
	await vi.waitUntil(() => regs.length > 0, {timeout: 2000});
	expect(regs[0].headers.get("Referrer")).toBeNull();
	expect(Object.keys(regs[0].body as object).sort()).toEqual([
		"consent",
		"date_of_birth",
		"email",
		"invite",
		"password",
		"username",
	]);
});

it("pre-fills and shows the signup-code field from ?token= and sends Referrer with the code", async () => {
	window.history.replaceState(null, "", "/register?token=INVITE123");
	addInstance("http://urltok.test", 0);
	captureRequests("http://urltok.test/api/v9/policies/instance/config", () =>
		Response.json({
			register_allowNewRegistration: true,
			register_disabled: false,
			register_requireInvite: false,
		}),
	);
	const regs = recordRequests("http://urltok.test/api/v9/auth/register", () => {
		return new Promise<Response>(() => {});
	});

	makeRegister(false, "", () => {});
	await pickInstance("http://urltok.test");

	const input = signupCodeInput();
	expect(input).toBeDefined();
	expect(input!.checkVisibility()).toBe(true);
	expect(input!.value).toBe("INVITE123");

	submitRegister();
	await vi.waitUntil(() => regs.length > 0, {timeout: 2000});
	expect(regs[0].headers.get("Referrer")).toBe(
		`${window.location.origin}/register?token=INVITE123`,
	);
	expect(Object.values(regs[0].body as object)).not.toContain("INVITE123");
});

it("omits Referrer when a pre-filled ?token= is cleared before submit", async () => {
	window.history.replaceState(null, "", "/register?token=CLEARME");
	addInstance("http://cleartok.test", 0);
	const regs = recordRequests("http://cleartok.test/api/v9/auth/register", () => {
		return new Promise<Response>(() => {});
	});

	makeRegister(false, "", () => {});
	await pickInstance("http://cleartok.test");

	const input = signupCodeInput();
	expect(input).toBeDefined();
	setInputValue(input!, "   ");

	submitRegister();
	await vi.waitUntil(() => regs.length > 0, {timeout: 2000});
	expect(regs[0].headers.get("Referrer")).toBeNull();
});

for (const [label, config] of [
	["register_allowNewRegistration === false", {register_allowNewRegistration: false}],
	["register_disabled === true", {register_disabled: true}],
	["register_requireInvite === true", {register_requireInvite: true}],
] as const) {
	it(`shows the signup-code field when ${label} and sends trimmed code in Referrer`, async () => {
		const host = `http://closed-${Object.keys(config)[0].toLowerCase()}.test`;
		addInstance(host, 0);
		captureRequests(host + "/api/v9/policies/instance/config", () => Response.json(config));
		const regs = recordRequests(host + "/api/v9/auth/register", () => {
			return new Promise<Response>(() => {});
		});

		makeRegister(false, "", () => {});
		await pickInstance(host);

		await vi.waitUntil(() => signupCodeInput()?.checkVisibility() === true, {timeout: 2000});
		setInputValue(signupCodeInput()!, "  CODE-42  ");

		submitRegister();
		await vi.waitUntil(() => regs.length > 0, {timeout: 2000});
		expect(regs[0].headers.get("Referrer")).toBe(
			`${window.location.origin}/register?token=CODE-42`,
		);
	});
}

it("hides the field and does not leak a typed code when switching from a closed to an open instance", async () => {
	addInstance("http://closed-src.test", 0);
	addInstance("http://open-dst.test", 0);
	captureRequests("http://closed-src.test/api/v9/policies/instance/config", () =>
		Response.json({register_allowNewRegistration: false}),
	);
	captureRequests("http://open-dst.test/api/v9/policies/instance/config", () =>
		Response.json({
			register_allowNewRegistration: true,
			register_disabled: false,
			register_requireInvite: false,
		}),
	);
	const regs = recordRequests("http://open-dst.test/api/v9/auth/register", () => {
		return new Promise<Response>(() => {});
	});

	makeRegister(false, "", () => {});
	await pickInstance("http://closed-src.test");
	await vi.waitUntil(() => signupCodeInput()?.checkVisibility() === true, {timeout: 2000});
	setInputValue(signupCodeInput()!, "SECRET-CLOSED-CODE");

	await pickInstance("http://open-dst.test");
	await vi.waitUntil(() => signupCodeInput()?.checkVisibility() === false, {timeout: 2000});

	submitRegister();
	await vi.waitUntil(() => regs.length > 0, {timeout: 2000});
	expect(regs[0].headers.get("Referrer")).toBeNull();
});

it("hides the signup-code field immediately on instance change before the new config settles (L178)", async () => {
	addInstance("http://closed-fast.test", 0);
	addInstance("http://pending-dst.test", 0);
	captureRequests("http://closed-fast.test/api/v9/policies/instance/config", () =>
		Response.json({register_allowNewRegistration: false}),
	);
	captureRequests(
		"http://pending-dst.test/api/v9/policies/instance/config",
		() => new Promise<Response>(() => {}),
	);
	const regs = recordRequests("http://pending-dst.test/api/v9/auth/register", () => {
		return new Promise<Response>(() => {});
	});

	makeRegister(false, "", () => {});
	await pickInstance("http://closed-fast.test");
	await vi.waitUntil(() => signupCodeInput()?.checkVisibility() === true, {timeout: 2000});
	setInputValue(signupCodeInput()!, "SECRET-OLD-INSTANCE");

	await pickInstance("http://pending-dst.test");
	expect(signupCodeInput()?.checkVisibility()).toBe(false);

	submitRegister();
	await vi.waitUntil(() => regs.length > 0, {timeout: 2000});
	expect(regs[0].headers.get("Referrer")).toBeNull();
});

it("composes cookie opt-in headers with Referrer when both apply", async () => {
	window.history.replaceState(null, "", "/register?token=COOKIETOK");
	addInstance("http://cookie-tok.test", 0, {authCookie: true});
	const regs = recordRequests("http://cookie-tok.test/api/v9/auth/register", () =>
		Response.json({auth_mode: "cookie"}),
	);

	makeRegister(false, "http://cookie-tok.test", () => {});
	await pickInstance("http://cookie-tok.test");
	setInputValue(signupCodeInput()!, "EDITEDCOOKIETOK");

	submitRegister();
	await vi.waitUntil(() => regs.length > 0, {timeout: 2000});
	expect(regs[0].headers.get("X-Machloket-Auth")).toBe("cookie");
	expect(regs[0].headers.get("X-Machloket-CSRF")).toBe("1");
	expect(regs[0].headers.get("Referrer")).toBe(
		`${window.location.origin}/register?token=EDITEDCOOKIETOK`,
	);
});

it("percent-encodes query delimiters in a typed signup code", async () => {
	addInstance("http://enc-tok.test", 0);
	captureRequests("http://enc-tok.test/api/v9/policies/instance/config", () =>
		Response.json({register_allowNewRegistration: false}),
	);
	const regs = recordRequests("http://enc-tok.test/api/v9/auth/register", () => {
		return new Promise<Response>(() => {});
	});

	makeRegister(false, "", () => {});
	await pickInstance("http://enc-tok.test");
	await vi.waitUntil(() => signupCodeInput()?.checkVisibility() === true, {timeout: 2000});
	setInputValue(signupCodeInput()!, "abc&extra=1");

	submitRegister();
	await vi.waitUntil(() => regs.length > 0, {timeout: 2000});
	expect(regs[0].headers.get("Referrer")).toBe(
		`${window.location.origin}/register?token=abc%26extra%3D1`,
	);
});

it("shows an inline field error when the server rejects an invalid or used signup code", async () => {
	window.history.replaceState(null, "", "/register?token=EXPIRED1");
	addInstance("http://badcode.test", 0);
	recordRequests("http://badcode.test/api/v9/auth/register", () =>
		Response.json({code: 404, message: "ValidRegistrationToken could not be found"}, {status: 404}),
	);

	makeRegister(false, "", () => {});
	await pickInstance("http://badcode.test");

	submitRegister();
	await vi.waitUntil(() => newest<HTMLElement>(".suberror") !== undefined, {timeout: 2000});
	const field = signupCodeInput()!.closest(".optionElement");
	expect(field?.querySelector(".suberror")?.textContent).toBe(I18n.register.invalidSignupCode());
});

it("keeps the field hidden on non-OK config without ?token= and visible across closed-to-closed switches", async () => {
	addInstance("http://errcfg.test", 0);
	addInstance("http://closed1.test", 0);
	addInstance("http://closed2.test", 0);
	captureRequests("http://errcfg.test/api/v9/policies/instance/config", () =>
		Response.json({register_disabled: true}, {status: 500}),
	);
	captureRequests("http://closed1.test/api/v9/policies/instance/config", () =>
		Response.json({register_disabled: true}),
	);
	captureRequests("http://closed2.test/api/v9/policies/instance/config", () =>
		Response.json({register_requireInvite: true}),
	);

	makeRegister(false, "", () => {});
	await pickInstance("http://errcfg.test");
	expect(signupCodeInput()?.checkVisibility()).toBe(false);

	await pickInstance("http://closed1.test");
	await vi.waitUntil(() => signupCodeInput()?.checkVisibility() === true, {timeout: 2000});

	await pickInstance("http://closed2.test");
	await vi.waitUntil(() => signupCodeInput()?.checkVisibility() === true, {timeout: 2000});
	expect(signupCodeInput()?.checkVisibility()).toBe(true);
});

it("sends both Referrer token and body.invite on /register?token=...&invite=... and lands on /channels/@me", async () => {
	window.history.replaceState(
		null,
		"",
		"/register?token=SIGNUP77&invite=INVITE88&goback=%2Fchannels%2F1%2F2",
	);
	addInstance("http://combo-reg.test", 0);
	captureRequests("http://combo-reg.test/api/v9/policies/instance/config", () =>
		Response.json({
			register_allowNewRegistration: false,
			register_disabled: false,
			register_requireInvite: true,
		}),
	);
	const regs = recordRequests("http://combo-reg.test/api/v9/auth/register", () =>
		Response.json({token: "tok-combined"}),
	);
	const go = vi.spyOn(pageNav, "go").mockImplementation(() => {});

	makeRegister(false, "");
	await pickInstance("http://combo-reg.test");

	const input = signupCodeInput();
	expect(input).toBeDefined();
	expect(input!.checkVisibility()).toBe(true);
	expect(input!.value).toBe("SIGNUP77");

	submitRegister();
	await vi.waitUntil(() => go.mock.calls.length > 0, {timeout: 2000});
	expect(regs).toHaveLength(1);
	expect(regs[0].headers.get("Referrer")).toBe(`${window.location.origin}/register?token=SIGNUP77`);
	const body = regs[0].body as {invite?: unknown};
	expect(body.invite).toBe("INVITE88");
	expect(Object.values(body)).not.toContain("SIGNUP77");
	expect(go).toHaveBeenCalledWith("/channels/@me");
});

it("preserves body.invite when ?token= is cleared on a combined /register?token=...&invite=... link", async () => {
	window.history.replaceState(null, "", "/register?token=ORIGTOK&invite=INVITE99");
	addInstance("http://combo-clear.test", 0);
	const regs = recordRequests("http://combo-clear.test/api/v9/auth/register", () => {
		return new Promise<Response>(() => {});
	});

	makeRegister(false, "", () => {});
	await pickInstance("http://combo-clear.test");

	const input = signupCodeInput();
	expect(input).toBeDefined();
	setInputValue(input!, "   ");

	submitRegister();
	await vi.waitUntil(() => regs.length > 0, {timeout: 2000});
	expect(regs[0].headers.get("Referrer")).toBeNull();
	expect((regs[0].body as {invite?: unknown}).invite).toBe("INVITE99");
});
