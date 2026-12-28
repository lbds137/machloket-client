import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";
import {captureRequests} from "./test/setup";

// The app's modules import each other in cycles that evaluate correctly only in the entry's
// order (index.ts imports localuser first) — same bootstrap as the other suites.
await import("./localuser");
const {Dialog, FormError} = await import("./settings");
const {I18n} = await import("./i18n");

const URL_ = "http://form.test/thing";

function json(body: unknown, status = 200) {
	return new Response(JSON.stringify(body), {
		status,
		headers: {"Content-Type": "application/json"},
	});
}

/** A form posting to URL_ whose onSubmit records what it got. */
function postingForm() {
	const calls: unknown[] = [];
	const form = new Dialog("").options.addForm("", (res: object) => void calls.push(res), {
		fetchURL: URL_,
		method: "POST",
	});
	return {form, calls};
}

/** Lets the form's fetch chain run to its end. */
const settle = () => new Promise((res) => setTimeout(res, 50));

let unhandled: string[] = [];
const onUnhandled = (e: PromiseRejectionEvent) => {
	unhandled.push(String(e.reason));
	e.preventDefault();
};
beforeEach(() => {
	unhandled = [];
	window.addEventListener("unhandledrejection", onUnhandled);
});
afterEach(() => {
	window.removeEventListener("unhandledrejection", onUnhandled);
	document.querySelectorAll("dialog, .PopUp, .background").forEach((e) => e.remove());
});

describe("form submit", () => {
	it("an empty success (204) counts as a success", async () => {
		captureRequests(URL_, () => new Response(null, {status: 204}));
		const {form, calls} = postingForm();

		await form.submit();
		await settle();

		expect(unhandled).toEqual([]);
		expect(calls).toHaveLength(1);
	});

	it("a body that isn't JSON (a proxy's 502 page) fails cleanly and the form can be sent again", async () => {
		const sent = captureRequests(
			URL_,
			() => new Response("<html>bad gateway</html>", {status: 502}),
		);
		const {form, calls} = postingForm();

		await form.submit();
		await settle();
		await form.submit();
		await settle();

		expect(unhandled).toEqual([]);
		expect(calls).toEqual([]);
		expect(sent).toHaveLength(2);
	});

	it("a 2FA prompt left open doesn't lock the form: it can be sent again", async () => {
		const loginURL = "http://form.test/api/login";
		const sent = captureRequests(loginURL, () => json({ticket: "t", totp: true}));
		const calls: unknown[] = [];
		const form = new Dialog("").options.addForm("", (res: object) => void calls.push(res), {
			fetchURL: loginURL,
			api: "http://form.test/api",
			method: "POST",
		});

		void form.submit();
		await vi.waitFor(() => expect(sent).toHaveLength(1));
		void form.submit();

		await vi.waitFor(() => expect(sent).toHaveLength(2));
		expect(calls).toEqual([]);
	});

	it("a JSON body that isn't an object fails cleanly", async () => {
		captureRequests(URL_, () => new Response("null", {status: 200}));
		const {form, calls} = postingForm();

		await form.submit();
		await settle();

		expect(unhandled).toEqual([]);
		expect(calls).toEqual([]);
	});

	it("a JSON array body fails cleanly too (an array is not an answer object)", async () => {
		captureRequests(URL_, () => new Response("[]", {status: 200}));
		const {form, calls} = postingForm();

		await form.submit();
		await settle();

		expect(unhandled).toEqual([]);
		expect(calls).toEqual([]);
	});

	it("an error answer never reaches onSubmit; its message is shown", async () => {
		captureRequests(URL_, () => json({code: 60008, message: "Invalid two-factor code"}, 400));
		const {form, calls} = postingForm();

		await form.submit();
		await settle();

		expect(calls).toEqual([]);
		expect(document.body.textContent).toContain("Invalid two-factor code");
	});

	it("a fetchURL without an api base warns: 2FA/MFA prompts are skipped for that form", async () => {
		captureRequests(URL_, () => new Response(null, {status: 204}));
		const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
		const {form} = postingForm();

		try {
			await form.submit();
			await settle();

			expect(warn).toHaveBeenCalledOnce();
			expect(String(warn.mock.calls[0][0])).toContain("fetchURL is set without api");
		} finally {
			warn.mockRestore();
		}
	});

	it("a no-URL form's non-FormError throw is logged and reported, not dropped", async () => {
		const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
		const boom = new Error("boom");
		const form = new Dialog("").options.addForm(
			"",
			() => {
				throw boom;
			},
			{},
		);

		try {
			await form.submit();
			await settle();

			expect(unhandled).toEqual([]);
			expect(consoleError).toHaveBeenCalledOnce();
			expect(consoleError.mock.calls[0][0]).toBe(boom);
			expect(document.body.textContent).toContain(I18n.requestFailed("boom"));
		} finally {
			consoleError.mockRestore();
		}
	});

	it("a no-URL form's non-Error throw takes the same path (String(e) arm)", async () => {
		const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
		const form = new Dialog("").options.addForm(
			"",
			() => {
				throw "just a string"; // eslint-disable-line no-throw-literal
			},
			{},
		);

		try {
			await form.submit();
			await settle();

			expect(unhandled).toEqual([]);
			expect(consoleError).toHaveBeenCalledOnce();
			expect(consoleError.mock.calls[0][0]).toBe("just a string");
			expect(document.body.textContent).toContain(I18n.requestFailed("just a string"));
		} finally {
			consoleError.mockRestore();
		}
	});

	it("a form's own error handler gets the answer and can put it on a field", async () => {
		captureRequests(URL_, () => json({code: 60008, message: "Invalid two-factor code"}, 400));
		const dialog = new Dialog("");
		const calls: unknown[] = [];
		const form = dialog.options.addForm("", (res: object) => void calls.push(res), {
			fetchURL: URL_,
			method: "POST",
		});
		const code = form.addTextInput("Code", "code");
		dialog.show();
		const seen: [unknown, number][] = [];
		form.onErrorBody = (body, status) => {
			seen.push([body, status]);
			throw new FormError(code, "Wrong code");
		};

		await form.submit();
		await settle();

		expect(calls).toEqual([]);
		expect(seen).toEqual([[{code: 60008, message: "Invalid two-factor code"}, 400]]);
		expect(document.body.textContent).toContain("Wrong code");
	});

	it("a field error the server names is placed on that field, and the form hears of it", async () => {
		captureRequests(URL_, () =>
			json(
				{
					code: 50035,
					message: "Invalid Form Body",
					errors: {name: {_errors: [{message: "Too short"}]}},
				},
				400,
			),
		);
		const dialog = new Dialog("");
		const form = dialog.options.addForm("", () => {}, {fetchURL: URL_, method: "POST"});
		form.addTextInput("Name", "name");
		dialog.show();
		const heard: string[] = [];
		form.onFormError = (e) => void heard.push(e.message);

		await form.submit();
		await settle();

		expect(heard).toEqual(["Too short"]);
		expect(document.body.textContent).toContain("Too short");
	});

	// The same field, as the server's nested errors say it.
	it.each([
		["a dotted key", {"data.name": {_errors: [{message: "Too short"}]}}],
		["a tree", {data: {name: {_errors: [{message: "Too short"}]}}}],
	])("a field error in %s lands on the field with that path", async (_shape, errors) => {
		document.body.replaceChildren();
		captureRequests(URL_, () => json({code: 50035, message: "Invalid Form Body", errors}, 400));
		const dialog = new Dialog("");
		const form = dialog.options.addForm("", () => {}, {fetchURL: URL_, method: "POST"});
		form.addTextInput("Name", "data.name");
		dialog.show();
		const heard: string[] = [];
		form.onFormError = (e) => void heard.push(e.message);

		await form.submit();
		await settle();

		expect(heard).toEqual(["Too short"]);
		expect(document.querySelector(".suberror")?.parentElement?.textContent).toContain("Name");
	});

	it.each([
		["a tree's root", {_errors: [{message: "The form is wrong"}]}],
		["a flat root", {"": {_errors: [{message: "The form is wrong"}]}}],
		["a path with no field", {other: {deep: {_errors: [{message: "The form is wrong"}]}}}],
	])("a reason on %s goes in a popup, not on a field that's never sent", async (_shape, errors) => {
		document.body.replaceChildren();
		captureRequests(URL_, () => json({code: 50035, message: "Invalid Form Body", errors}, 400));
		const dialog = new Dialog("");
		const form = dialog.options.addForm("", () => {}, {fetchURL: URL_, method: "POST"});
		form.addTextInput("Confirm", "");
		dialog.show();

		await form.submit();
		await settle();

		expect(document.querySelector(".suberror")).toBeNull();
		expect(document.body.textContent).toContain("The form is wrong");
		expect(document.body.textContent).not.toContain("Invalid Form Body");
	});

	it("a success whose body has a code of its own (an invite) still reaches onSubmit", async () => {
		captureRequests(URL_, () => json({code: 404, message: "a channel topic"}));
		const {form, calls} = postingForm();

		await form.submit();
		await settle();

		expect(calls).toEqual([{code: 404, message: "a channel topic"}]);
	});

	// The welcome add-channel/enable dialogs are fetchURL="" forms: their guard is
	// subbmitting alone, held across the awaited onSubmit (a posting form swaps to its
	// per-URL inFlight set before the fetch).
	it("a second tap while an async onSubmit is still awaiting runs it once", async () => {
		let release!: () => void;
		const gate = new Promise<void>((res) => (release = res));
		const calls: unknown[] = [];
		const form = new Dialog("").options.addForm("", async (res: object) => {
			calls.push(res);
			await gate;
		});

		const first = form.submit();
		await settle();
		// The handler is inside its await before the second tap: the guard is what
		// decides the outcome, not scheduling.
		expect(calls).toHaveLength(1);
		void form.submit();
		release();
		await first;

		expect(calls).toHaveLength(1);

		// Once the handler is done the guard releases: the form can be sent again.
		await form.submit();
		await settle();
		expect(calls).toHaveLength(2);
	});

	it("a second tap while the first answer is pending sends nothing", async () => {
		let answer!: () => void;
		const sent = captureRequests(
			URL_,
			() => new Promise<Response>((res) => (answer = () => res(json({ok: true})))),
		);
		const {form, calls} = postingForm();

		const first = form.submit();
		await settle();
		await form.submit();
		answer();
		await first;
		await settle();

		expect(sent).toHaveLength(1);
		expect(calls).toHaveLength(1);
	});
});

// A stock Spacebar instance's api base carries no /api segment at all (v1 well-known
// discovery yields e.g. https://api.x/v9): the MFA/2FA endpoints ride the form's explicit
// `api` base, not one reverse-engineered out of fetchURL.
describe("a form on a stock instance api base (no /api)", () => {
	const challenge = JSON.stringify({
		publicKey: {challenge: "abc=", allowCredentials: [{id: "id=", type: "public-key"}]},
	});
	/** Answers each call with the next of `answers`. */
	function inTurn(...answers: (() => Response)[]) {
		return () => answers.shift()!();
	}
	// A signed assertion, without a key to touch.
	// (Not vi.stubGlobal: its unstub would take the suite's fetch stub with it.)
	function stubKey() {
		const realKey = globalThis.PublicKeyCredential;
		Object.assign(globalThis, {
			PublicKeyCredential: {parseRequestOptionsFromJSON: (options: unknown) => options},
		});
		const buffer = () => new Uint8Array([1, 2]).buffer;
		const getKey = vi.spyOn(navigator.credentials, "get").mockResolvedValue({
			rawId: buffer(),
			response: {authenticatorData: buffer(), clientDataJSON: buffer(), signature: buffer()},
		} as never);
		return () => {
			Object.assign(globalThis, {PublicKeyCredential: realKey});
			getKey.mockRestore();
		};
	}

	it("a 60003 answer prompts for the second factor and the retried login succeeds", async () => {
		const api = "https://api.x/v9";
		const loginURL = api + "/auth/login";
		const sent = captureRequests(
			loginURL,
			inTurn(
				() => json({code: 60003, message: "Two factor required"}, 400),
				() => json({token: "t"}),
			),
		);
		// handleMfa posts step1 {} then step2 {ticket, code} to the same probe URL.
		const probes = captureRequests(
			api + "/users/@me/mfa/webauthn",
			inTurn(
				() => json({ticket: "mt", challenge}),
				() => json({token: "mtoken"}),
			),
		);
		const restoreKey = stubKey();
		const calls: unknown[] = [];
		const form = new Dialog("").options.addForm("", (res: object) => void calls.push(res), {
			fetchURL: loginURL,
			api,
			method: "POST",
			mfaRetry: {factor: "webauthn"},
		});

		try {
			await form.submit();

			await vi.waitFor(() => expect(calls).toEqual([{token: "t"}]));
			expect(probes).toHaveLength(2);
			expect(sent).toHaveLength(2);
			expect(unhandled).toEqual([]);
		} finally {
			restoreKey();
		}
	});

	it("a ticket+webauthn answer completes the login through the versioned base", async () => {
		const api = "https://api.x/v9";
		const loginURL = api + "/auth/login";
		const sent = captureRequests(loginURL, () => json({ticket: "t", webauthn: challenge}));
		const probes = captureRequests(api + "/auth/mfa/webauthn", () => json({token: "t"}));
		const restoreKey = stubKey();
		const calls: unknown[] = [];
		const form = new Dialog("").options.addForm("", (res: object) => void calls.push(res), {
			fetchURL: loginURL,
			api,
			method: "POST",
		});

		try {
			await form.submit();

			await vi.waitFor(() => expect(calls).toEqual([{token: "t"}]));
			expect(probes).toHaveLength(1);
			expect(sent).toHaveLength(1);
			expect(unhandled).toEqual([]);
		} finally {
			restoreKey();
		}
	});

	it("on our own /api/v9 base the verify posts keep the version segment", async () => {
		const api = "https://x.test/api/v9";
		const loginURL = api + "/auth/login";
		captureRequests(loginURL, () => json({ticket: "t", webauthn: challenge}));
		// ONLY the versioned probe answers: an unversioned post would get the harness's 404.
		const probes = captureRequests(api + "/auth/mfa/webauthn", () => json({token: "t"}));
		const restoreKey = stubKey();
		const calls: unknown[] = [];
		const form = new Dialog("").options.addForm("", (res: object) => void calls.push(res), {
			fetchURL: loginURL,
			api,
			method: "POST",
		});

		try {
			await form.submit();

			await vi.waitFor(() => expect(calls).toEqual([{token: "t"}]));
			expect(probes).toHaveLength(1);
			expect(unhandled).toEqual([]);
		} finally {
			restoreKey();
		}
	});

	// The verify rides the base the submit STARTED with — the handler snapshots fetchURL and
	// api before the first send — so re-pointing the form while the login is still in flight
	// (the login page's picker stays editable) can't send instance A's ticket and signed
	// assertion to instance B.
	it("a 2FA verify rides the base the submit started with, not a mid-submit re-point", async () => {
		const apiA = "https://a.test/v9";
		const apiB = "https://b.test/v9";
		let answerLogin!: () => void;
		const loginAnswer = new Promise<Response>(
			(res) => (answerLogin = () => res(json({ticket: "t", webauthn: challenge}))),
		);
		const sent = captureRequests(apiA + "/auth/login", () => loginAnswer);
		// ONLY A's verify answers: a verify POSTed to B gets the harness's 404.
		const probes = captureRequests(apiA + "/auth/mfa/webauthn", () => json({token: "t"}));
		const restoreKey = stubKey();
		const calls: unknown[] = [];
		const form = new Dialog("").options.addForm("", (res: object) => void calls.push(res), {
			fetchURL: apiA + "/auth/login",
			api: apiA,
			method: "POST",
		});

		try {
			const submitting = form.submit();
			// The login POST is out but unanswered when the form is re-pointed to B.
			await settle();
			form.fetchURL = apiB + "/auth/login";
			form.api = apiB;
			answerLogin();
			await submitting;
			await settle();

			expect(calls).toEqual([{token: "t"}]);
			expect(probes).toHaveLength(1);
			expect(sent).toHaveLength(1);
			expect(unhandled).toEqual([]);
		} finally {
			restoreKey();
		}
	});
});

describe("a form the server rate-limits", () => {
	const limited = (message?: string) =>
		json({...(message ? {message} : {}), retry_after: 0.01}, 429);
	/** Answers each call with the next of `answers`. */
	function inTurn(...answers: (() => Response)[]) {
		return () => answers.shift()!();
	}

	// RED: at HEAD the 429 is final: onSubmit never runs and the form posted once.
	it("a 429 waits its window, posts again once, and the success lands", async () => {
		const sent = captureRequests(
			URL_,
			inTurn(
				() => limited(),
				() => json({token: "t"}),
			),
		);
		const {form, calls} = postingForm();

		await form.submit();

		await vi.waitFor(() => expect(calls).toEqual([{token: "t"}]));
		expect(sent).toHaveLength(2);
		expect(unhandled).toEqual([]);
	});

	// RED: at HEAD the message already shows (the existing error path); the post count is what fails.
	it("a second 429 shows the server's message and never reaches onSubmit", async () => {
		const sent = captureRequests(URL_, () => limited("Slow down"));
		const {form, calls} = postingForm();

		await form.submit();

		await vi.waitFor(() => expect(sent).toHaveLength(2));
		await settle();
		expect(calls).toEqual([]);
		expect(document.body.textContent).toContain("Slow down");
	});

	// RED: at HEAD the webauthn probe's 429 is final, so the login is refused after one probe.
	it("a rate-limited webauthn probe waits its window, asks again once, and the login proceeds", async () => {
		const api = "http://form.test/api";
		captureRequests(api + "/auth/login", () =>
			json({
				ticket: "tk",
				webauthn: JSON.stringify({
					publicKey: {challenge: "abc=", allowCredentials: [{id: "id=", type: "public-key"}]},
				}),
			}),
		);
		const probes = captureRequests(
			api + "/auth/mfa/webauthn",
			inTurn(
				() => limited(),
				() => json({token: "t"}),
			),
		);
		// A signed assertion, without a key to touch.
		// (Not vi.stubGlobal: its unstub would take the suite's fetch stub with it.)
		const realKey = globalThis.PublicKeyCredential;
		Object.assign(globalThis, {
			PublicKeyCredential: {parseRequestOptionsFromJSON: (options: unknown) => options},
		});
		const buffer = () => new Uint8Array([1, 2]).buffer;
		const getKey = vi.spyOn(navigator.credentials, "get").mockResolvedValue({
			rawId: buffer(),
			response: {authenticatorData: buffer(), clientDataJSON: buffer(), signature: buffer()},
		} as never);
		const calls: unknown[] = [];
		const form = new Dialog("").options.addForm("", (res: object) => void calls.push(res), {
			fetchURL: api + "/auth/login",
			api,
			method: "POST",
		});

		try {
			await form.submit();
			await vi.waitFor(() => expect(calls).toEqual([{token: "t"}]));
			expect(probes).toHaveLength(2);
		} finally {
			Object.assign(globalThis, {PublicKeyCredential: realKey});
			getKey.mockRestore();
		}
	});
});

describe("WebAuthn MFA dedup, unavailable API, supersede & abort listener cleanup", () => {
	const api = "https://mfa-dedup.test/api/v9";
	const challenge = JSON.stringify({
		publicKey: {challenge: "abc+1/2=", allowCredentials: [{id: "id+3/4=", type: "public-key"}]},
	});

	it("handleMfa refuses visibly instead of rejecting when navigator.credentials.get throws synchronously", async () => {
		const targetURL = api + "/users/@me/action";
		captureRequests(targetURL, () => json({code: 60003, message: "Two factor required"}, 400));
		captureRequests(api + "/users/@me/mfa/webauthn", () => json({ticket: "mt", challenge}));
		const realKey = globalThis.PublicKeyCredential;
		Object.assign(globalThis, {
			PublicKeyCredential: {parseRequestOptionsFromJSON: (options: unknown) => options},
		});
		const getKey = vi.spyOn(navigator.credentials, "get").mockImplementation(() => {
			throw new TypeError("WebAuthn unavailable");
		});
		const calls: unknown[] = [];
		const form = new Dialog("").options.addForm("", (res: object) => void calls.push(res), {
			fetchURL: targetURL,
			api,
			method: "POST",
			mfaRetry: {factor: "webauthn"},
		});

		try {
			await expect(form.submit()).resolves.toBeUndefined();
			expect(unhandled).toEqual([]);
			expect(calls).toEqual([]);
			expect(document.body.textContent).toContain(I18n.backupCodes.keyUnavailable());
		} finally {
			Object.assign(globalThis, {PublicKeyCredential: realKey});
			getKey.mockRestore();
		}
	});

	it("handleMfa reports keyUnavailable when PublicKeyCredential is undeclared (non-secure origin)", async () => {
		const targetURL = api + "/users/@me/no-pkc";
		captureRequests(targetURL, () => json({code: 60003, message: "Two factor required"}, 400));
		captureRequests(api + "/users/@me/mfa/webauthn", () => json({ticket: "mt", challenge}));
		const descriptor = Object.getOwnPropertyDescriptor(globalThis, "PublicKeyCredential");
		delete (globalThis as Record<string, unknown>).PublicKeyCredential;
		const calls: unknown[] = [];
		const form = new Dialog("").options.addForm("", (res: object) => void calls.push(res), {
			fetchURL: targetURL,
			api,
			method: "POST",
			mfaRetry: {factor: "webauthn"},
		});

		try {
			await expect(form.submit()).resolves.toBeUndefined();
			expect(unhandled).toEqual([]);
			expect(calls).toEqual([]);
			expect(document.body.textContent).toContain(I18n.backupCodes.keyUnavailable());
		} finally {
			if (descriptor) {
				Object.defineProperty(globalThis, "PublicKeyCredential", descriptor);
			}
		}
	});

	it("handleMfa skips navigator.credentials.get when superseded while step 1 is in flight", async () => {
		const targetURL = api + "/users/@me/supersede-step1";
		let targetCount = 0;
		captureRequests(targetURL, () => {
			targetCount++;
			return targetCount === 1
				? json({code: 60003, message: "Two factor required"}, 400)
				: json({ok: "second"});
		});
		let answerStep1!: () => void;
		const step1Held = new Promise<void>((r) => (answerStep1 = r));
		const step1Sent = captureRequests(api + "/users/@me/mfa/webauthn", async () => {
			await step1Held;
			return json({ticket: "mt", challenge});
		});
		const realKey = globalThis.PublicKeyCredential;
		Object.assign(globalThis, {
			PublicKeyCredential: {parseRequestOptionsFromJSON: (options: unknown) => options},
		});
		const getKey = vi.spyOn(navigator.credentials, "get").mockResolvedValue(null);
		const calls: unknown[] = [];
		const form = new Dialog("").options.addForm("", (res: object) => void calls.push(res), {
			fetchURL: targetURL,
			api,
			method: "POST",
			mfaRetry: {factor: "webauthn"},
		});

		try {
			const first = form.submit();
			await expect.poll(() => step1Sent.length).toBe(1);
			const second = form.submit();
			await second;
			answerStep1();
			await first;

			expect(getKey).not.toHaveBeenCalled();
			expect(calls).toEqual([{ok: "second"}]);
			expect(unhandled).toEqual([]);
		} finally {
			Object.assign(globalThis, {PublicKeyCredential: realKey});
			getKey.mockRestore();
		}
	});

	it("closeWhenCancelled detaches its abort listener once a TOTP prompt is dismissed", async () => {
		const loginURL = api + "/auth/login-detach";
		captureRequests(loginURL, () => json({ticket: "tk", mfa: true, totp: true}));
		const addSpy = vi.spyOn(AbortSignal.prototype, "addEventListener");
		const removeSpy = vi.spyOn(AbortSignal.prototype, "removeEventListener");
		const form = new Dialog("").options.addForm("", () => {}, {
			fetchURL: loginURL,
			api,
			method: "POST",
		});

		try {
			const submitting = form.submit();
			await expect.poll(() => document.querySelectorAll(".background").length).toBe(1);
			const prompt = document.querySelector<HTMLElement>(".background")!;
			prompt.dispatchEvent(new KeyboardEvent("keydown", {key: "Escape"}));
			await submitting;

			const abortAdds = addSpy.mock.calls.filter(([type]) => type === "abort");
			expect(abortAdds.length).toBeGreaterThanOrEqual(1);
			for (const [, listener] of abortAdds) {
				expect(removeSpy).toHaveBeenCalledWith("abort", listener);
			}
		} finally {
			addSpy.mockRestore();
			removeSpy.mockRestore();
		}
	});

	it("closeWhenCancelled detaches its abort listener once an mfaRetry TOTP prompt succeeds via submit", async () => {
		const targetURL = api + "/users/@me/mfa-detach";
		let targetCount = 0;
		captureRequests(targetURL, () => {
			targetCount++;
			return targetCount === 1
				? json({code: 60003, message: "Two factor required"}, 400)
				: json({ok: true});
		});
		captureRequests(api + "/users/@me/mfa/totp", () => json({token: "mfa-ok"}));
		const addSpy = vi.spyOn(AbortSignal.prototype, "addEventListener");
		const removeSpy = vi.spyOn(AbortSignal.prototype, "removeEventListener");
		const calls: unknown[] = [];
		const form = new Dialog("").options.addForm("", (res: object) => void calls.push(res), {
			fetchURL: targetURL,
			api,
			method: "POST",
			mfaRetry: {factor: "totp"},
		});

		try {
			const submitting = form.submit();
			await expect.poll(() => document.querySelectorAll(".background").length).toBe(1);
			const prompt = document.querySelector<HTMLElement>(".background")!;
			const input = prompt.querySelector<HTMLInputElement>("input")!;
			input.value = "123456";
			input.dispatchEvent(new Event("input"));
			const submitBtn = [...prompt.querySelectorAll<HTMLButtonElement>("button")].find(
				(b) => b.textContent?.trim().length,
			)!;
			submitBtn.click();
			await submitting;

			const abortAdds = addSpy.mock.calls.filter(([type]) => type === "abort");
			expect(abortAdds.length).toBeGreaterThanOrEqual(1);
			for (const [, listener] of abortAdds) {
				expect(removeSpy).toHaveBeenCalledWith("abort", listener);
			}
			expect(calls).toEqual([{ok: true}]);
		} finally {
			addSpy.mockRestore();
			removeSpy.mockRestore();
		}
	});

	it("mfaRetry supersede closes an open TOTP prompt and lets the second submit answer", async () => {
		const targetURL = api + "/users/@me/mfa-supersede-open";
		let targetCount = 0;
		const sent = captureRequests(targetURL, () => {
			targetCount++;
			return targetCount === 1
				? json({code: 60003, message: "Two factor required"}, 400)
				: json({ok: "second"});
		});
		const calls: unknown[] = [];
		const form = new Dialog("").options.addForm("", (res: object) => void calls.push(res), {
			fetchURL: targetURL,
			api,
			method: "POST",
			mfaRetry: {factor: "totp"},
		});

		const first = form.submit();
		await expect.poll(() => document.querySelectorAll(".background").length).toBe(1);
		const prompt = document.querySelector<HTMLElement>(".background")!;

		await form.submit();
		await first;

		await expect.poll(() => prompt.isConnected).toBe(false);
		expect(sent).toHaveLength(2);
		expect(calls).toEqual([{ok: "second"}]);
		expect(unhandled).toEqual([]);
	});

	it("mfaRetry supersede while TOTP is on the wire stores the minted token without re-sending the stale submit", async () => {
		const targetURL = api + "/users/@me/mfa-supersede-wire";
		let targetCount = 0;
		const sent = captureRequests(targetURL, () => {
			targetCount++;
			return targetCount === 1
				? json({code: 60003, message: "Two factor required"}, 400)
				: json({ok: "second"});
		});
		let answerTotp!: () => void;
		const totpHeld = new Promise<void>((r) => (answerTotp = r));
		const totpSent = captureRequests(api + "/users/@me/mfa/totp", async () => {
			await totpHeld;
			return json({token: "minted-late"});
		});
		const storedTokens: Array<string | null> = [];
		const calls: unknown[] = [];
		const form = new Dialog("").options.addForm("", (res: object) => void calls.push(res), {
			fetchURL: targetURL,
			api,
			method: "POST",
			mfaRetry: {
				factor: "totp",
				store: (t) => storedTokens.push(t),
			},
		});

		const first = form.submit();
		await expect.poll(() => document.querySelectorAll(".background").length).toBe(1);
		const prompt = document.querySelector<HTMLElement>(".background")!;
		const input = prompt.querySelector<HTMLInputElement>("input")!;
		input.value = "123456";
		input.dispatchEvent(new Event("input"));
		const submitBtn = [...prompt.querySelectorAll<HTMLButtonElement>("button")].find(
			(b) => b.textContent?.trim().length,
		)!;
		submitBtn.click();
		await expect.poll(() => totpSent.length).toBe(1);

		await form.submit();
		await expect.poll(() => prompt.isConnected).toBe(false);

		answerTotp();
		await first;

		expect(storedTokens).toEqual(["minted-late"]);
		expect(sent).toHaveLength(2);
		expect(calls).toEqual([{ok: "second"}]);
		expect(unhandled).toEqual([]);
	});

	it.each([
		["shows its refusal", false],
		["says nothing once its submit is superseded", true],
	])("a code step answered without a token %s", async (_, superseded) => {
		const targetURL = api + "/users/@me/mfa-code-refused-" + superseded;
		let targetCount = 0;
		captureRequests(targetURL, () =>
			++targetCount === 1
				? json({code: 60003, message: "Two factor required"}, 400)
				: json({ok: "second"}),
		);
		let answerCode!: () => void;
		const codeHeld = new Promise<void>((r) => (answerCode = r));
		const codeSent = captureRequests(api + "/users/@me/mfa/totp", async () => {
			await codeHeld;
			return json({message: "no token for you"});
		});
		const form = new Dialog("").options.addForm("", () => {}, {
			fetchURL: targetURL,
			api,
			method: "POST",
			mfaRetry: {factor: "totp"},
		});

		const first = form.submit();
		await expect.poll(() => document.querySelectorAll(".background").length).toBe(1);
		const prompt = document.querySelector<HTMLElement>(".background")!;
		const input = prompt.querySelector<HTMLInputElement>("input")!;
		input.value = "123456";
		input.dispatchEvent(new Event("input"));
		[...prompt.querySelectorAll("button")].find((b) => b.textContent?.trim())!.click();
		await expect.poll(() => codeSent.length).toBe(1);

		if (superseded) await form.submit();
		answerCode();
		await first;

		expect(document.body.textContent!.includes("no token for you")).toBe(!superseded);
		expect(unhandled).toEqual([]);
	});

	it("malformed WebAuthn challenge refuses visibly in both handle2fa and handleMfa", async () => {
		const loginURL = api + "/auth/login-bad-challenge";
		captureRequests(loginURL, () => json({ticket: "tk", mfa: true, webauthn: "{not-json"}));
		const loginCalls: unknown[] = [];
		const loginForm = new Dialog("").options.addForm(
			"",
			(res: object) => void loginCalls.push(res),
			{fetchURL: loginURL, api, method: "POST"},
		);
		await expect(loginForm.submit()).resolves.toBeUndefined();
		expect(loginCalls).toEqual([]);
		expect(document.body.textContent).toContain(I18n.backupCodes.keyUnavailable());

		const mfaURL = api + "/users/@me/bad-challenge";
		captureRequests(mfaURL, () => json({code: 60003, message: "Two factor required"}, 400));
		captureRequests(api + "/users/@me/mfa/webauthn", () =>
			json({ticket: "mt", challenge: JSON.stringify({publicKey: {challenge: 42}})}),
		);
		const mfaCalls: unknown[] = [];
		const mfaForm = new Dialog("").options.addForm("", (res: object) => void mfaCalls.push(res), {
			fetchURL: mfaURL,
			api,
			method: "POST",
			mfaRetry: {factor: "webauthn"},
		});
		await expect(mfaForm.submit()).resolves.toBeUndefined();
		expect(mfaCalls).toEqual([]);
		expect(document.body.textContent).toContain(I18n.requestFailed("bad challenge"));
		expect(unhandled).toEqual([]);
	});

	it("superseding a form submit aborts an in-flight WebAuthn handleMfa step 1 challenge fetch (PR #277)", async () => {
		const targetURL = api + "/users/@me/mfa-step1-cancel";
		const step1URL = api + "/users/@me/mfa/webauthn";
		let targetCount = 0;
		captureRequests(targetURL, () => {
			targetCount++;
			return targetCount === 1
				? json({code: 60003, message: "Two factor required"}, 400)
				: json({ok: "second"});
		});
		let step1Aborted = false;
		let step1Started!: () => void;
		const step1InFlight = new Promise<void>((r) => (step1Started = r));
		let releaseStep1!: () => void;
		const step1Gate = new Promise<void>((r) => (releaseStep1 = r));
		const realFetch = window.fetch.bind(window);
		const fetchSpy = vi.spyOn(window, "fetch").mockImplementation((input, init) => {
			const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
			if (url === step1URL) {
				step1Started();
				return new Promise<Response>((resolve, reject) => {
					const onAbort = () => {
						step1Aborted = true;
						reject(new DOMException("Aborted", "AbortError"));
					};
					if (init?.signal?.aborted) {
						onAbort();
						return;
					}
					init?.signal?.addEventListener("abort", onAbort, {once: true});
					void step1Gate.then(() => resolve(json({ticket: "late", challenge: "{}"})));
				});
			}
			return realFetch(input, init);
		});

		const calls: unknown[] = [];
		const form = new Dialog("").options.addForm("", (res: object) => void calls.push(res), {
			fetchURL: targetURL,
			api,
			method: "POST",
			mfaRetry: {factor: "webauthn"},
		});

		try {
			const first = form.submit();
			await step1InFlight;

			// Supersede while step 1 is still in flight: step 1's fetch signal must abort immediately.
			await form.submit();
			expect(step1Aborted).toBe(true);
			releaseStep1();
			await first;
			expect(calls).toEqual([{ok: "second"}]);
			expect(unhandled).toEqual([]);
		} finally {
			releaseStep1();
			fetchSpy.mockRestore();
		}
	});

	it("superseding a form submit while WebAuthn handleMfa step 2 is in flight suppresses its stale refusal popup", async () => {
		const targetURL = api + "/users/@me/mfa-step2-cancel";
		const mfaURL = api + "/users/@me/mfa/webauthn";
		let targetCount = 0;
		captureRequests(targetURL, () => {
			targetCount++;
			return targetCount === 1
				? json({code: 60003, message: "Two factor required"}, 400)
				: json({ok: "second"});
		});
		let step2Started!: () => void;
		const step2InFlight = new Promise<void>((r) => (step2Started = r));
		let releaseStep2!: () => void;
		const step2Gate = new Promise<void>((r) => (releaseStep2 = r));
		let mfaCount = 0;
		captureRequests(mfaURL, async () => {
			mfaCount++;
			if (mfaCount === 1) return json({ticket: "mt2", challenge});
			step2Started();
			await step2Gate;
			return json({}, 503);
		});
		const realKey = globalThis.PublicKeyCredential;
		Object.assign(globalThis, {
			PublicKeyCredential: {parseRequestOptionsFromJSON: (options: unknown) => options},
		});
		const buffer = () => new Uint8Array([1, 2]).buffer;
		const getKey = vi.spyOn(navigator.credentials, "get").mockResolvedValue({
			rawId: buffer(),
			response: {authenticatorData: buffer(), clientDataJSON: buffer(), signature: buffer()},
		} as never);
		const calls: unknown[] = [];
		const form = new Dialog("").options.addForm("", (res: object) => void calls.push(res), {
			fetchURL: targetURL,
			api,
			method: "POST",
			mfaRetry: {factor: "webauthn"},
		});

		try {
			const first = form.submit();
			await step2InFlight;

			// Supersede while step 2 assertion POST is on the wire, then fail step 2 with 503.
			await form.submit();
			releaseStep2();
			await first;

			expect(calls).toEqual([{ok: "second"}]);
			expect(document.body.textContent).not.toContain(I18n.requestFailed("HTTP 503"));
			expect(unhandled).toEqual([]);
		} finally {
			releaseStep2();
			Object.assign(globalThis, {PublicKeyCredential: realKey});
			getKey.mockRestore();
		}
	});
});

describe("submitHeaders busy state and errors", () => {
	it("marks the submit button aria-busy while a no-URL form's async onSubmit is pending, then clears it", async () => {
		let entered!: () => void;
		const onSubmitEntered = new Promise<void>((res) => (entered = res));
		let release!: () => void;
		const gate = new Promise<void>((res) => (release = res));
		const dialog = new Dialog("");
		const form = dialog.options.addForm(
			"",
			async () => {
				entered();
				await gate;
			},
			{submitText: "Save"},
		);
		const el = form.generateHTML();
		document.body.append(el);
		const button = el.querySelector("button")!;
		button.focus();

		let run: Promise<void> | undefined;
		try {
			expect(button.disabled).toBe(false);
			expect(button.getAttribute("aria-busy")).toBeNull();

			run = form.submit();
			await onSubmitEntered;
			expect(button.getAttribute("aria-busy")).toBe("true");
			expect(button.disabled).toBe(false);
			expect(document.activeElement).toBe(button);

			release();
			await run;
			expect(button.disabled).toBe(false);
			expect(button.getAttribute("aria-busy")).toBeNull();
		} finally {
			release();
			await Promise.allSettled([run]);
			el.remove();
		}
	});

	it("marks the submit button aria-busy (staying focusable) across submitHeaders and fetch, then clears it", async () => {
		let releaseHeaders!: () => void;
		const headersGate = new Promise<void>((res) => (releaseHeaders = res));
		let fetchStarted!: () => void;
		const fetchInFlight = new Promise<void>((res) => (fetchStarted = res));
		let releaseFetch!: () => void;
		const fetchGate = new Promise<void>((res) => (releaseFetch = res));
		captureRequests(URL_, async () => {
			fetchStarted();
			await fetchGate;
			return new Response(null, {status: 204});
		});
		const dialog = new Dialog("");
		const form = dialog.options.addForm("", () => {}, {
			fetchURL: URL_,
			api: "http://form.test/api",
			method: "POST",
			submitText: "Log in",
		});
		form.submitHeaders = async () => {
			await headersGate;
			return undefined;
		};
		const el = form.generateHTML();
		document.body.append(el);
		const button = el.querySelector("button")!;
		button.focus();

		let run: Promise<void> | undefined;
		try {
			expect(button.disabled).toBe(false);
			expect(button.getAttribute("aria-busy")).toBeNull();

			run = form.submit();
			await vi.waitFor(() => {
				expect(button.getAttribute("aria-busy")).toBe("true");
			});
			// Keep the button focusable (not disabled) so InstancePicker keeps disabled ownership
			// and error/2FA dialogs return focus to the button when dismissed.
			expect(button.disabled).toBe(false);
			expect(document.activeElement).toBe(button);

			releaseHeaders();
			await fetchInFlight;
			expect(button.getAttribute("aria-busy")).toBe("true");
			expect(button.disabled).toBe(false);

			releaseFetch();
			await run;
			expect(button.disabled).toBe(false);
			expect(button.getAttribute("aria-busy")).toBeNull();
		} finally {
			releaseHeaders();
			releaseFetch();
			await Promise.allSettled([run]);
			el.remove();
		}
	});

	it("does not re-enable a button disabled externally (e.g. InstancePicker) when submit settles", async () => {
		let releaseHeaders!: () => void;
		const headersGate = new Promise<void>((res) => (releaseHeaders = res));
		captureRequests(URL_, () => new Response(null, {status: 204}));
		const dialog = new Dialog("");
		const form = dialog.options.addForm("", () => {}, {
			fetchURL: URL_,
			api: "http://form.test/api",
			method: "POST",
			submitText: "Log in",
		});
		form.submitHeaders = async () => {
			await headersGate;
			return undefined;
		};
		const el = form.generateHTML();
		document.body.append(el);
		const button = el.querySelector("button")!;

		let run: Promise<void> | undefined;
		try {
			run = form.submit();
			await vi.waitFor(() => expect(button.getAttribute("aria-busy")).toBe("true"));
			button.disabled = true;
			releaseHeaders();
			await run;
			expect(button.getAttribute("aria-busy")).toBeNull();
			expect(button.disabled).toBe(true);
		} finally {
			releaseHeaders();
			await Promise.allSettled([run]);
			el.remove();
		}
	});

	it("updates aria-busy immediately when fetchURL is re-pointed mid-fetch", async () => {
		const urlA = "http://form.test/api/a";
		const urlB = "http://form.test/api/b";
		let fetchStarted!: () => void;
		const fetchInFlight = new Promise<void>((res) => (fetchStarted = res));
		let releaseFetch!: () => void;
		const fetchGate = new Promise<void>((res) => (releaseFetch = res));
		captureRequests(urlA, async () => {
			fetchStarted();
			await fetchGate;
			return new Response(null, {status: 204});
		});
		const dialog = new Dialog("");
		const form = dialog.options.addForm("", () => {}, {
			fetchURL: urlA,
			api: "http://form.test/api",
			method: "POST",
			submitText: "Log in",
		});
		const el = form.generateHTML();
		document.body.append(el);
		const button = el.querySelector("button")!;

		let run: Promise<void> | undefined;
		try {
			run = form.submit();
			await fetchInFlight;
			expect(button.getAttribute("aria-busy")).toBe("true");

			form.fetchURL = urlB;
			expect(button.getAttribute("aria-busy")).toBeNull();

			form.fetchURL = urlA;
			expect(button.getAttribute("aria-busy")).toBe("true");

			releaseFetch();
			await run;
			expect(button.getAttribute("aria-busy")).toBeNull();
		} finally {
			releaseFetch();
			await Promise.allSettled([run]);
			el.remove();
		}
	});

	it("keeps busy and re-entry guard when a re-submit during 2FA aborts the first submit while awaiting submitHeaders", async () => {
		const loginURL = "http://form.test/api/login-overlap";
		let call = 0;
		const sent = captureRequests(loginURL, () =>
			++call === 1 ? json({ticket: "t", totp: true}) : new Response(null, {status: 204}),
		);
		let headerCalls = 0;
		let releaseSecondHeaders!: () => void;
		const secondHeadersGate = new Promise<void>((res) => (releaseSecondHeaders = res));
		const dialog = new Dialog("");
		const form = dialog.options.addForm("", () => {}, {
			fetchURL: loginURL,
			api: "http://form.test/api",
			method: "POST",
			submitText: "Log in",
		});
		form.submitHeaders = async () => {
			if (++headerCalls === 2) await secondHeadersGate;
			return undefined;
		};
		const el = form.generateHTML();
		document.body.append(el);
		const button = el.querySelector("button")!;

		let first: Promise<void> | undefined;
		let second: Promise<void> | undefined;
		try {
			first = form.submit();
			await vi.waitFor(() => expect(sent).toHaveLength(1));
			await vi.waitFor(() => expect(button.getAttribute("aria-busy")).toBeNull());

			// Second submit aborts the 2FA prompt and pauses in submitHeaders.
			second = form.submit();
			await first;
			// First submit's finally must NOT clear second submit's busy state or guard.
			expect(button.getAttribute("aria-busy")).toBe("true");
			await form.submit();
			expect(headerCalls).toBe(2);

			releaseSecondHeaders();
			await second;
			expect(sent).toHaveLength(2);
			expect(button.getAttribute("aria-busy")).toBeNull();
		} finally {
			releaseSecondHeaders();
			form.close();
			await Promise.allSettled([first, second]);
			el.remove();
		}
	});

	it("clears busy state once a 2FA prompt opens so the form stays re-submittable", async () => {
		const loginURL = "http://form.test/api/login";
		const sent = captureRequests(loginURL, () => json({ticket: "t", totp: true}));
		const dialog = new Dialog("");
		const form = dialog.options.addForm("", () => {}, {
			fetchURL: loginURL,
			api: "http://form.test/api",
			method: "POST",
			submitText: "Log in",
		});
		const el = form.generateHTML();
		document.body.append(el);
		const button = el.querySelector("button")!;

		let run: Promise<void> | undefined;
		try {
			run = form.submit();
			await vi.waitFor(() => expect(sent).toHaveLength(1));
			await vi.waitFor(() => {
				expect(button.disabled).toBe(false);
				expect(button.getAttribute("aria-busy")).toBeNull();
			});
		} finally {
			form.close();
			await run;
			el.remove();
		}
	});

	it("shows a visible error and clears busy state when submitHeaders throws a non-FormError", async () => {
		const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
		const boom = new Error("lock unavailable");
		const dialog = new Dialog("");
		const form = dialog.options.addForm("", () => {}, {
			fetchURL: URL_,
			api: "http://form.test/api",
			method: "POST",
			submitText: "Log in",
		});
		form.submitHeaders = async () => {
			throw boom;
		};
		const el = form.generateHTML();
		document.body.append(el);
		const button = el.querySelector("button")!;

		try {
			await form.submit();

			expect(unhandled).toEqual([]);
			expect(consoleError).toHaveBeenCalledWith(boom);
			expect(document.body.textContent).toContain(I18n.requestFailed("lock unavailable"));
			expect(button.disabled).toBe(false);
			expect(button.getAttribute("aria-busy")).toBeNull();
		} finally {
			consoleError.mockRestore();
			document.querySelectorAll(".background").forEach((b) => b.remove());
			el.remove();
		}
	});

	it("does not pop a stale error when the form closes while submitHeaders is pending", async () => {
		const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
		let enteredHeaders!: () => void;
		const headersEntered = new Promise<void>((res) => (enteredHeaders = res));
		let rejectHeaders!: (e: Error) => void;
		const headersGate = new Promise<undefined>((_, rej) => (rejectHeaders = rej));
		const dialog = new Dialog("");
		const form = dialog.options.addForm("", () => {}, {
			fetchURL: URL_,
			api: "http://form.test/api",
			method: "POST",
			submitText: "Log in",
		});
		form.submitHeaders = () => {
			enteredHeaders();
			return headersGate;
		};
		const el = form.generateHTML();
		document.body.append(el);

		try {
			const run = form.submit();
			await headersEntered;
			form.close();
			rejectHeaders(new Error("late failure"));
			await run;
			expect(unhandled).toEqual([]);
			expect(document.body.textContent).not.toContain("late failure");
		} finally {
			consoleError.mockRestore();
			el.remove();
		}
	});

	it("queues a second PATCH when a field changes and Save is clicked while the first PATCH is in flight", async () => {
		const bodies: Record<string, unknown>[] = [];
		let releaseFirst!: () => void;
		const firstGate = new Promise<void>((res) => (releaseFirst = res));
		const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (_input, init) => {
			bodies.push(JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>);
			if (bodies.length === 1) await firstGate;
			return Response.json({ok: true});
		});

		const dialog = new Dialog("");
		const form = dialog.options.addSubForm("", () => {}, {
			fetchURL: URL_,
			api: "http://form.test/api",
			method: "PATCH",
			traditionalSubmit: true,
			onlyChanged: true,
		});
		const fieldA = form.addTextInput("A", "a", {initText: "a0"});
		const fieldB = form.addTextInput("B", "b", {initText: "b0"});
		form.generateHTML();

		try {
			fieldA.value = "a1";
			const first = form.submit();
			await vi.waitFor(() => expect(fetchSpy).toHaveBeenCalledTimes(1));

			// Unchanged double-click while PATCH #1 is in flight does not queue another PATCH.
			const dup = form.submit();
			// Edit field B and click Save while PATCH #1 is still in flight.
			fieldB.value = "b1";
			const second = form.submit();

			releaseFirst();
			await Promise.all([first, dup, second]);
			await form.idle();

			expect(bodies).toEqual([{a: "a1"}, {b: "b1"}]);
		} finally {
			fetchSpy.mockRestore();
			document.querySelectorAll(".background").forEach((b) => b.remove());
		}
	});

	it("does not let a superseded PATCH MFA unwind clobber the active snapshot or steal a queued resubmit", async () => {
		const bodies: Record<string, unknown>[] = [];
		let releaseSecondFetch!: () => void;
		const secondFetchGate = new Promise<void>((res) => (releaseSecondFetch = res));
		const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (_input, init) => {
			const body = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
			bodies.push(body);
			if (bodies.length === 1) {
				return Response.json(
					{
						code: 60003,
						message: "Two factor is required for this operation",
						mfa: {ticket: "t1", methods: [{type: "totp"}]},
					},
					{status: 401},
				);
			}
			if (bodies.length === 2) {
				await secondFetchGate;
			}
			return Response.json({ok: true});
		});

		const dialog = new Dialog("");
		const form = dialog.options.addSubForm("", () => {}, {
			fetchURL: URL_,
			api: "http://form.test/api",
			method: "PATCH",
			traditionalSubmit: true,
			onlyChanged: true,
			mfaRetry: {factor: "totp", token: () => null, store: () => {}},
		});
		const fieldA = form.addTextInput("A", "a", {initText: "a0"});
		const fieldB = form.addTextInput("B", "b", {initText: "b0"});
		const fieldC = form.addTextInput("C", "c", {initText: "c0"});
		form.generateHTML();

		try {
			fieldA.value = "a1";
			const first = form.submit();
			// Wait until Submit #1 opens the MFA prompt (its fetch is done, inFlight cleared).
			await vi.waitFor(() => {
				expect(fetchSpy).toHaveBeenCalledTimes(1);
				expect(document.querySelector(".background")).not.toBeNull();
			});

			// User edits field B and starts Submit #2, which aborts Submit #1's MFA prompt.
			fieldB.value = "b1";
			const second = form.submit();
			await vi.waitFor(() => expect(fetchSpy).toHaveBeenCalledTimes(2));

			// User edits field C while Submit #2 is still in flight (queues Submit #3).
			fieldC.value = "c1";
			const third = form.submit();

			// Let Submit #1 finish unwinding from the aborted MFA prompt before Submit #2 answers.
			await first;

			releaseSecondFetch();
			await Promise.all([second, third]);
			await form.idle();

			expect(bodies).toEqual([{a: "a1"}, {a: "a1", b: "b1"}, {c: "c1"}]);
		} finally {
			fetchSpy.mockRestore();
			document.querySelectorAll(".background").forEach((b) => b.remove());
		}
	});

	it("does not fire a queued PATCH resubmit when the first PATCH fails", async () => {
		const bodies: Record<string, unknown>[] = [];
		let releaseFirst!: () => void;
		const firstGate = new Promise<void>((res) => (releaseFirst = res));
		const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (_input, init) => {
			bodies.push(JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>);
			if (bodies.length === 1) {
				await firstGate;
				return Response.json({message: "nope"}, {status: 400});
			}
			return Response.json({ok: true});
		});

		const dialog = new Dialog("");
		const form = dialog.options.addSubForm("", () => {}, {
			fetchURL: URL_,
			api: "http://form.test/api",
			method: "PATCH",
			traditionalSubmit: true,
			onlyChanged: true,
		});
		const fieldA = form.addTextInput("A", "a", {initText: "a0"});
		const fieldB = form.addTextInput("B", "b", {initText: "b0"});
		form.generateHTML();

		try {
			fieldA.value = "a1";
			const first = form.submit();
			await vi.waitFor(() => expect(fetchSpy).toHaveBeenCalledTimes(1));

			fieldB.value = "b1";
			const second = form.submit();

			releaseFirst();
			await Promise.all([first, second]);
			await form.idle();

			expect(bodies).toEqual([{a: "a1"}]);
		} finally {
			fetchSpy.mockRestore();
			document.querySelectorAll(".background").forEach((b) => b.remove());
		}
	});
});
