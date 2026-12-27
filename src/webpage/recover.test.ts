import {afterEach, expect, it, vi} from "vitest";
import {captureRequests} from "./test/setup";

// The app's modules import each other in cycles that evaluate correctly only in the entry's
// order (index.ts imports localuser first).
await import("./localuser");
const {I18n} = await import("./i18n");
const {openRecovery} = await import("./recover");
await I18n.done;

const before = location.href;
afterEach(() => {
	history.replaceState(history.state, "", before);
	document.body.replaceChildren();
});

// Each step names the server the page is set to use above its fields, with a note when it isn't a
// listed instance.
it.each([
	["the forgot step", ""],
	["a reset link's step", "#token=reset-secret"],
])("%s names an unlisted server above its fields and warns", async (_, hash) => {
	history.replaceState(history.state, "", hash || "?");
	await openRecovery({
		api: "http://picked.test/api/v9",
		wellknown: "http://picked.test",
		value: "http://picked.test",
	});

	const lines = await vi
		.waitUntil(() => document.querySelector<HTMLElement>(".instanceServer:not([hidden])"), {
			timeout: 2000,
		})
		.catch(() => null);
	expect(lines?.textContent).toContain("picked.test");
	expect(lines?.querySelector<HTMLElement>(".instanceUnlisted")?.hidden).toBe(false);
	const field = document.querySelector("input:not([type=checkbox])");
	expect(
		field && !!(lines!.compareDocumentPosition(field) & Node.DOCUMENT_POSITION_FOLLOWING),
	).toBe(true);
});

it("a listed server is named without the warning", async () => {
	await openRecovery({
		api: "http://other.test/api/v9",
		wellknown: "http://other.test",
		value: "http://other.test",
	});

	const line = await vi
		.waitUntil(() => document.querySelector<HTMLElement>(".instanceServer:not([hidden])"), {
			timeout: 2000,
		})
		.catch(() => null);
	expect(line?.textContent).toContain("other.test");
	expect(line?.querySelector<HTMLElement>(".instanceUnlisted")?.hidden).toBe(true);
});

it("a reset link's token leaves the address bar and still reaches the reset request", async () => {
	// No token in the answer: a session answer would navigate the test page to /login.
	const sent = captureRequests("http://picked.test/api/v9/auth/reset", () => Response.json({}));
	history.replaceState(history.state, "", "?x=1#token=reset-secret");

	await openRecovery({api: "http://picked.test/api/v9"});

	// The token is a password-equivalent: it must not stay in history, bookmarks or a shared
	// screenshot of the address bar.
	expect(location.hash).toBe("");
	expect(location.search).toBe("?x=1");

	const passwords = [...document.querySelectorAll<HTMLInputElement>('input[type="password"]')];
	expect(passwords).toHaveLength(2);
	for (const input of passwords) {
		input.value = "new-password";
		input.dispatchEvent(new Event("input"));
	}
	const submit = [...document.querySelectorAll<HTMLButtonElement>("button")].find(
		(b) => b.textContent === I18n.submit(),
	);
	submit!.click();
	await vi.waitUntil(() => sent.length > 0, {timeout: 2000});

	expect(sent[0]).toEqual({token: "reset-secret", password: "new-password"});
});

it("names where sign-ins go when the server's well-known sends them to another host", async () => {
	await openRecovery({
		api: "http://api.elsewhere.test/api/v9",
		wellknown: "http://picked.test",
		value: "http://picked.test",
	});

	const line = await vi
		.waitUntil(() => document.querySelector<HTMLElement>(".instanceServer:not([hidden])"), {
			timeout: 2000,
		})
		.catch(() => null);
	expect(line?.textContent).toContain("api.elsewhere.test");
});

it("a pasted recovery link's token reaches the reset request", async () => {
	captureRequests("http://picked.test/api/v9/auth/forgot", () => Response.json({}));
	const sent = captureRequests("http://picked.test/api/v9/auth/reset", () => Response.json({}));
	await openRecovery({api: "http://picked.test/api/v9"});
	const type = (input: HTMLInputElement, value: string) => {
		input.value = value;
		input.dispatchEvent(new Event("input"));
	};
	const submit = () =>
		[...document.querySelectorAll<HTMLButtonElement>("button")]
			.filter((b) => b.textContent === I18n.submit())
			.at(-1)!
			.click();

	type(document.querySelector<HTMLInputElement>('input[type="text"]')!, "me@picked.test");
	submit();
	await vi.waitUntil(() => document.querySelectorAll('input[type="password"]').length === 2, {
		timeout: 2000,
	});
	const texts = document.querySelectorAll<HTMLInputElement>('input[type="text"]');
	type(texts[texts.length - 1], "https://picked.test/reset#token=pasted-secret");
	for (const input of document.querySelectorAll<HTMLInputElement>('input[type="password"]')) {
		type(input, "new-password");
	}
	submit();
	await vi.waitUntil(() => sent.length > 0, {timeout: 2000});

	expect(sent[0]).toEqual({token: "pasted-secret", password: "new-password"});
});
