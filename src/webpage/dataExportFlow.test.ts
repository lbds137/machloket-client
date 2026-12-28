import {afterEach, describe, expect, it, vi} from "vitest";
import {captureRequests} from "./test/setup";

// Entry order: localuser first so circular browser-ESM modules evaluate cleanly.
const {Localuser} = await import("./localuser");
const {I18n} = await import("./i18n");
const {NotificationSoundManager} = await import("./utils/notificationSound");
const {Dialog} = await import("./settings");
const {accountOf, buildAccountHeaders} = await import("./utils/accountHeaders");
const {exportUserData} = await import("./utils/dataExport");
await I18n.done;

const API = "http://dataexport.test/api/v9";
const EXPORT_URL = API + "/users/@me/export";
const TOTP_URL = API + "/users/@me/mfa/totp";

afterEach(() => {
	vi.restoreAllMocks();
	document.body.replaceChildren();
	document.body.className = "";
	localStorage.clear();
});

function settingsUser(mfaEnabled = false) {
	const account = {
		uid: "u-export",
		token: "fake-export-token",
		id: "me",
		serverurls: {api: API},
	};
	return Object.assign(Object.create(Localuser.prototype), {
		info: {api: API, cdn: "", wellknown: "http://dataexport.test"},
		headers: buildAccountHeaders(account),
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
		userinfo: {localuserStore: {guilds: {}, channels: {}, user: {}}},
		userMap: new Map(),
		guilds: [],
		trace: [],
	}) as unknown as InstanceType<typeof Localuser>;
}

function stubUserSettings() {
	captureRequests(API + "/users/@me/connections", () => Response.json([]));
	captureRequests(API + "/connections", () => Response.json({github: {enabled: true}}));
	captureRequests(API + "/teams", () => Response.json([]));
	captureRequests(API + "/applications", () => Response.json([]));
	captureRequests(API + "/policies/instance/", () => Response.json({instanceName: "T"}));
	captureRequests(API + "/auth/sessions", () => Response.json({user_sessions: []}));
}

async function openPrivacyCard(mfaEnabled = false) {
	stubUserSettings();
	vi.spyOn(NotificationSoundManager, "playFromPreferences").mockResolvedValue();
	const user = settingsUser(mfaEnabled);
	await user.showusersettings();
	const privacyLink = [...document.querySelectorAll<HTMLElement>(".cardLink")].find(
		(el) => el.textContent === I18n.localuser.privacy(),
	);
	expect(privacyLink, "Privacy card link was built").toBeDefined();
	privacyLink!.click();
	const card = document.getElementById("card-privacy");
	expect(card, "Privacy card mounted").not.toBeNull();
	return {user, card: card!};
}

function openExportDialogFrom(card: HTMLElement) {
	const btn = [...card.querySelectorAll<HTMLButtonElement>("button")].find(
		(b) => b.textContent === I18n.localuser.downloadData(),
	);
	expect(btn, "Download your data button exists").toBeDefined();
	btn!.click();
	const dialog = [
		...document.querySelectorAll<HTMLElement>(
			`[role="dialog"][aria-label="${I18n.localuser.downloadData()}"]`,
		),
	].at(-1);
	expect(dialog, "export dialog opened").toBeDefined();
	return dialog!;
}

describe("exportUserData POST + fallback + field errors + MFA", () => {
	it("sends POST /users/@me/export with {} when password is omitted and downloads on 200", async () => {
		const calls: {
			method: string;
			body: string | null;
			contentType: string | null;
			accountUid: string | undefined;
		}[] = [];
		const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
		vi.spyOn(globalThis, "fetch").mockImplementation(async (_url, init) => {
			const headers = new Headers(init?.headers);
			calls.push({
				method: init?.method ?? "GET",
				body: typeof init?.body === "string" ? init.body : null,
				contentType: headers.get("content-type"),
				accountUid: accountOf(init)?.uid,
			});
			return new Response(JSON.stringify({ok: true}), {
				status: 200,
				headers: {"Content-Disposition": 'attachment; filename="export.json"'},
			});
		});

		const accountHeaders = buildAccountHeaders({
			uid: "u-acct",
			token: "fake-token",
			serverurls: {api: API},
		});
		const result = await exportUserData(API, accountHeaders, "u1");
		expect(result).toEqual({ok: true});
		expect(calls).toHaveLength(1);
		expect(calls[0]).toEqual({
			method: "POST",
			body: "{}",
			contentType: "application/json; charset=UTF-8",
			accountUid: "u-acct",
		});
		expect(clickSpy).toHaveBeenCalledTimes(1);
	});

	it("sends POST /users/@me/export with {password} when provided", async () => {
		let sentBody = "";
		vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
		vi.spyOn(globalThis, "fetch").mockImplementation(async (_url, init) => {
			sentBody = String(init?.body ?? "");
			return new Response(JSON.stringify({ok: true}), {status: 200});
		});

		const result = await exportUserData(API, {Authorization: "fake-token"}, "u1", {
			password: "correct-horse",
		});
		expect(result).toEqual({ok: true});
		expect(JSON.parse(sentBody)).toEqual({password: "correct-horse"});
	});

	it("falls back to GET /users/@me/export without Content-Type on 404 and 405 and preserves account headers and cached MFA token", async () => {
		for (const status of [404, 405]) {
			const calls: {
				method: string;
				hasContentType: boolean;
				contentType: string | null;
				accountUid: string | undefined;
			}[] = [];
			vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
			vi.spyOn(globalThis, "fetch").mockImplementation(async (_url, init) => {
				const headers = new Headers(init?.headers);
				calls.push({
					method: init?.method ?? "GET",
					hasContentType: headers.has("content-type"),
					contentType: headers.get("content-type"),
					accountUid: accountOf(init)?.uid,
				});
				if (calls.length === 1) {
					return Response.json({message: "unsupported"}, {status});
				}
				return new Response(JSON.stringify({ok: true}), {status: 200});
			});

			const accountHeaders = buildAccountHeaders({
				uid: "u-fallback",
				token: "fake-token",
				serverurls: {api: API},
			});
			// Also prove a non-JSON Content-Type on the caller headers is overridden to JSON on POST.
			accountHeaders["Content-type"] = "text/plain";
			let cachedToken: string | null = "cached-mfa-token";
			const {fetchWithMfa} = await import("./settings");
			const result = await exportUserData(API, accountHeaders, "u1", {
				password: "pw",
				withMfa: (send, onRefused) =>
					fetchWithMfa(
						{
							factor: "totp",
							token: () => cachedToken,
							store: (t) => {
								cachedToken = t;
							},
						},
						API,
						accountHeaders as Record<string, string>,
						send,
						onRefused,
					),
			});
			expect(result).toEqual({ok: true});
			expect(cachedToken).toBe("cached-mfa-token");
			expect(calls).toEqual([
				{
					method: "POST",
					hasContentType: true,
					contentType: "application/json; charset=UTF-8",
					accountUid: "u-fallback",
				},
				{
					method: "GET",
					hasContentType: false,
					contentType: null,
					accountUid: "u-fallback",
				},
			]);
			vi.restoreAllMocks();
		}
	});

	it("returns fieldErrors on 400 password errors and does not fall back to GET", async () => {
		const methods: string[] = [];
		vi.spyOn(globalThis, "fetch").mockImplementation(async (_url, init) => {
			methods.push(init?.method ?? "GET");
			return Response.json(
				{
					code: 50035,
					message: "Invalid Form Body",
					errors: {
						password: {_errors: [{code: "INVALID_PASSWORD", message: "Wrong password"}]},
					},
				},
				{status: 400},
			);
		});

		const result = await exportUserData(API, {Authorization: "fake-token"}, "u1", {
			password: "bad",
		});
		expect(methods).toEqual(["POST"]);
		expect(result).toEqual({
			ok: false,
			fieldErrors: [["password", "Wrong password"]],
			message: I18n.localuser.exportFailed("Wrong password"),
		});
	});

	it("surfaces withMfa onRefused when 60003 fails during second-factor verification", async () => {
		vi.spyOn(globalThis, "fetch").mockResolvedValue(
			Response.json({code: 60003, message: "MFA required"}, {status: 400}),
		);

		const result = await exportUserData(API, {Authorization: "fake-token"}, "u1", {
			password: "good",
			withMfa: async (send, onRefused) => {
				const first = await send({});
				onRefused("Security key unavailable");
				return first;
			},
		});
		expect(result).toEqual({
			ok: false,
			message: I18n.localuser.exportFailed("Security key unavailable"),
		});
	});

	it("does not fall back to GET when POST returns 404 with a numeric Spacebar error code", async () => {
		const methods: string[] = [];
		vi.spyOn(globalThis, "fetch").mockImplementation(async (_url, init) => {
			methods.push(init?.method ?? "GET");
			return Response.json({code: 10013, message: "Unknown User"}, {status: 404});
		});

		const result = await exportUserData(API, {Authorization: "fake-token"}, "u1", {
			password: "pw",
		});
		expect(methods).toEqual(["POST"]);
		expect(result).toEqual({
			ok: false,
			message: expect.stringContaining("Unknown User"),
		});
	});

	it("returns cancelled when aborted before fetch without downloading", async () => {
		const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
		const controller = new AbortController();
		controller.abort();

		const result = await exportUserData(API, {Authorization: "fake-token"}, "u1", {
			signal: controller.signal,
		});
		expect(result).toEqual({ok: false, cancelled: true});
		expect(clickSpy).not.toHaveBeenCalled();
	});

	it("returns cancelled when aborted mid-flight without downloading", async () => {
		const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
		const controller = new AbortController();
		vi.spyOn(globalThis, "fetch").mockImplementation(
			(_url, init) =>
				new Promise<Response>((_resolve, reject) => {
					const onAbort = () => reject(new DOMException("Aborted", "AbortError"));
					if (init?.signal?.aborted) onAbort();
					else init?.signal?.addEventListener("abort", onAbort, {once: true});
				}),
		);

		const pending = exportUserData(API, {Authorization: "fake-token"}, "u1", {
			password: "pw",
			signal: controller.signal,
		});
		controller.abort();
		const result = await pending;
		expect(result).toEqual({ok: false, cancelled: true});
		expect(clickSpy).not.toHaveBeenCalled();
	});
});

describe("Form.clearError", () => {
	it("removes error elements even during the 100ms makeError re-trigger window", () => {
		const dialog = new Dialog("Clear error test");
		const form = dialog.options.addForm("", () => {});
		const pw = form.addTextInput("Password", "password", {password: true});
		const el = form.generateHTML();
		document.body.append(el);
		try {
			form.error("password", "First error");
			form.error("password", "Second error");
			const fieldEl = form.options.html.get(pw)?.deref();
			expect(fieldEl?.querySelector(".suberror")).toBeNull();
			expect(fieldEl?.querySelector(".suberrora")?.textContent).toBe("Second error");

			form.clearError("password");
			expect(fieldEl?.querySelector(".suberror, .suberrora")).toBeNull();
		} finally {
			el.remove();
		}
	});
});

describe("Privacy card export dialog", () => {
	it("clicking Download your data opens a password dialog without sending a request yet", async () => {
		const fetchSpy = vi.spyOn(globalThis, "fetch");
		const {card} = await openPrivacyCard();
		fetchSpy.mockClear();

		const dialog = openExportDialogFrom(card);
		const pw = dialog.querySelector<HTMLInputElement>('input[type="password"]');
		expect(pw, "password input is inside the export dialog").not.toBeNull();
		expect(fetchSpy).not.toHaveBeenCalled();
	});

	it("shows inline field errors for empty and wrong password, then succeeds after 60003 TOTP retry", async () => {
		const {card} = await openPrivacyCard(true);
		const dialog = openExportDialogFrom(card);
		const pw = dialog.querySelector<HTMLInputElement>('input[type="password"]')!;
		const submitBtn = dialog.querySelector<HTMLButtonElement>("button")!;
		const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});

		const seenExports: {body: unknown; mfa: string | null}[] = [];
		const seenTotp: unknown[] = [];

		vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
			const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
			if (url === EXPORT_URL) {
				const parsed = JSON.parse(String(init?.body ?? "{}"));
				const mfa = new Headers(init?.headers).get("x-discord-mfa-authorization");
				seenExports.push({body: parsed, mfa});
				if (!parsed.password) {
					return Response.json(
						{
							code: 50035,
							message: "Invalid Form Body",
							errors: {
								password: {
									_errors: [{code: "BASE_TYPE_REQUIRED", message: "This field is required"}],
								},
							},
						},
						{status: 400},
					);
				}
				if (parsed.password !== "right-pw") {
					return Response.json(
						{
							code: 50035,
							message: "Invalid Form Body",
							errors: {
								password: {_errors: [{code: "INVALID_PASSWORD", message: "Invalid password"}]},
							},
						},
						{status: 400},
					);
				}
				if (!mfa) {
					return Response.json({code: 60003, message: "MFA required"}, {status: 400});
				}
				return new Response(JSON.stringify({exported: true}), {
					status: 200,
					headers: {"Content-Disposition": 'attachment; filename="me.json"'},
				});
			}
			if (url === TOTP_URL) {
				seenTotp.push(JSON.parse(String(init?.body ?? "{}")));
				return Response.json({token: "totp-token-1"});
			}
			throw new Error("unexpected fetch: " + url);
		});

		// 1. Empty password -> BASE_TYPE_REQUIRED inline on field.
		submitBtn.click();
		await vi.waitFor(() => {
			expect(dialog.textContent).toContain("This field is required");
		});
		expect(seenExports).toEqual([{body: {}, mfa: null}]);
		expect(clickSpy).not.toHaveBeenCalled();

		// 2. Wrong password -> INVALID_PASSWORD inline on field.
		pw.value = "wrong-pw";
		pw.dispatchEvent(new Event("input", {bubbles: true}));
		submitBtn.click();
		await vi.waitFor(() => {
			expect(dialog.textContent).toContain("Invalid password");
		});
		expect(seenExports.at(-1)).toEqual({body: {password: "wrong-pw"}, mfa: null});
		expect(clickSpy).not.toHaveBeenCalled();

		// 3. Right password -> 60003 -> TOTP prompt -> retry with header -> download & close dialog.
		pw.value = "right-pw";
		pw.dispatchEvent(new Event("input", {bubbles: true}));
		submitBtn.click();

		const totpDialog = await vi.waitFor(() => {
			const found = document.querySelector<HTMLElement>('.aboveOverlay[role="dialog"]');
			expect(found).not.toBeNull();
			return found!;
		});
		const codeInput = totpDialog.querySelector<HTMLInputElement>("input")!;
		codeInput.value = "654321";
		codeInput.dispatchEvent(new Event("input", {bubbles: true}));
		totpDialog.querySelector<HTMLButtonElement>("button")!.click();

		await vi.waitFor(() => {
			expect(clickSpy).toHaveBeenCalledTimes(1);
		});
		expect(seenTotp).toEqual([{code: "654321"}]);
		expect(seenExports.at(-1)).toEqual({body: {password: "right-pw"}, mfa: "totp-token-1"});

		// After a successful export closes the dialog, clicking Download your data opens it again.
		const reopened = openExportDialogFrom(card);
		expect(reopened).not.toBe(dialog);
	});

	it("dismissing the export dialog while a request is in flight aborts it and skips download", async () => {
		const {card} = await openPrivacyCard();
		const dialog = openExportDialogFrom(card);
		const submitBtn = dialog.querySelector<HTMLButtonElement>("button")!;
		const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});

		let fetchStarted = false;
		let aborted = false;
		vi.spyOn(globalThis, "fetch").mockImplementation(
			(_input, init) =>
				new Promise<Response>((_, reject) => {
					fetchStarted = true;
					if (init?.signal?.aborted) {
						aborted = true;
						reject(init.signal.reason);
						return;
					}
					init?.signal?.addEventListener(
						"abort",
						() => {
							aborted = true;
							reject(init.signal?.reason);
						},
						{once: true},
					);
				}),
		);

		submitBtn.click();
		await vi.waitFor(() => {
			expect(fetchStarted).toBe(true);
		});

		// Click the dialog backdrop to dismiss it.
		dialog.dispatchEvent(new MouseEvent("click", {bubbles: true}));
		await vi.waitFor(() => {
			expect(aborted).toBe(true);
		});
		expect(clickSpy).not.toHaveBeenCalled();
	});

	it("supports Enter submit with autocomplete=current-password and ignores double-submit while busy", async () => {
		const {card} = await openPrivacyCard();
		const dialog = openExportDialogFrom(card);
		const pw = dialog.querySelector<HTMLInputElement>('input[type="password"]')!;
		const submitBtn = dialog.querySelector<HTMLButtonElement>("button")!;
		expect(pw.autocomplete).toBe("current-password");

		let resolveFetch!: (res: Response) => void;
		let fetchCount = 0;
		vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
		vi.spyOn(globalThis, "fetch").mockImplementation((input) => {
			const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
			if (url !== EXPORT_URL) return Promise.resolve(Response.json({}));
			fetchCount++;
			return new Promise<Response>((resolve) => {
				resolveFetch = resolve;
			});
		});

		pw.value = "secret-pw";
		pw.dispatchEvent(new Event("input", {bubbles: true}));
		pw.dispatchEvent(new KeyboardEvent("keydown", {key: "Enter", bubbles: true, cancelable: true}));

		await vi.waitFor(() => {
			expect(fetchCount).toBe(1);
			expect(submitBtn.getAttribute("aria-busy")).toBe("true");
		});
		// Second submit while in flight is ignored.
		submitBtn.click();
		expect(fetchCount).toBe(1);

		resolveFetch(new Response(JSON.stringify({ok: true}), {status: 200}));
		await vi.waitFor(() => {
			expect(submitBtn.getAttribute("aria-busy")).toBeNull();
		});
	});

	it("dismissing the TOTP dialog leaves the export dialog open with a refusal and re-submittable", async () => {
		const {card} = await openPrivacyCard(true);
		const dialog = openExportDialogFrom(card);
		const pw = dialog.querySelector<HTMLInputElement>('input[type="password"]')!;
		const submitBtn = dialog.querySelector<HTMLButtonElement>("button")!;
		const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});

		let exportCalls = 0;
		vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
			const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
			if (url === EXPORT_URL) {
				exportCalls++;
				if (exportCalls === 1) {
					return Response.json({code: 60003, message: "MFA required"}, {status: 400});
				}
				return new Response(JSON.stringify({ok: true}), {status: 200});
			}
			throw new Error("unexpected fetch: " + url);
		});

		pw.value = "pw";
		pw.dispatchEvent(new Event("input", {bubbles: true}));
		submitBtn.click();

		const totpDialog = await vi.waitFor(() => {
			const found = document.querySelector<HTMLElement>('.aboveOverlay[role="dialog"]');
			expect(found).not.toBeNull();
			return found!;
		});
		// Dismiss the TOTP prompt via Escape.
		totpDialog.dispatchEvent(new KeyboardEvent("keydown", {key: "Escape", bubbles: true}));

		const refusal = dialog.querySelector<HTMLElement>(".dataExportRefusal")!;
		await vi.waitFor(() => {
			expect(refusal.hidden).toBe(false);
			expect(refusal.textContent).toContain("MFA required");
		});
		expect(clickSpy).not.toHaveBeenCalled();

		// Dialog stays open and can be submitted again.
		submitBtn.click();
		await vi.waitFor(() => {
			expect(clickSpy).toHaveBeenCalledTimes(1);
		});
		expect(exportCalls).toBe(2);
	});

	it("dismissing the export dialog while the TOTP prompt is open closes the TOTP prompt and skips download", async () => {
		const {card} = await openPrivacyCard(true);
		const dialog = openExportDialogFrom(card);
		const pw = dialog.querySelector<HTMLInputElement>('input[type="password"]')!;
		const submitBtn = dialog.querySelector<HTMLButtonElement>("button")!;
		const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});

		vi.spyOn(globalThis, "fetch").mockResolvedValue(
			Response.json({code: 60003, message: "MFA required"}, {status: 400}),
		);

		pw.value = "pw";
		pw.dispatchEvent(new Event("input", {bubbles: true}));
		submitBtn.click();

		const totpDialog = await vi.waitFor(() => {
			const found = document.querySelector<HTMLElement>('.aboveOverlay[role="dialog"]');
			expect(found).not.toBeNull();
			return found!;
		});

		// Dismiss the underlying export dialog directly.
		dialog.dispatchEvent(new MouseEvent("click", {bubbles: true}));
		await vi.waitFor(() => {
			expect(totpDialog.classList.contains("closing") || !totpDialog.isConnected).toBe(true);
		});
		expect(clickSpy).not.toHaveBeenCalled();
	});
});
