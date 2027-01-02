import {afterEach, describe, expect, it, vi} from "vitest";
import {captureRequests} from "./test/setup";

// The app's modules import each other in cycles that evaluate correctly only in the entry's
// order (index.ts imports localuser first).
await import("./localuser");
const {Settings, Dialog} = await import("./settings");
const {I18n} = await import("./i18n");
await I18n.done;

afterEach(() => {
	vi.restoreAllMocks();
	document.querySelectorAll("dialog, .PopUp, .background, .amsBox").forEach((e) => e.remove());
});

const settled = (p: Promise<unknown>) =>
	Promise.race([p.then(() => "settled"), new Promise((r) => setTimeout(() => r("pending"), 300))]);

it("closed settings leave the page even when animations never run", async () => {
	const settings = new Settings("Settings");
	settings.addButton("Profile");
	settings.show();
	const html = settings.html!;
	// User CSS (or a theme) that turns animations off: no animationend ever comes.
	html.style.animation = "none";

	settings.hide();
	await new Promise((r) => setTimeout(r, 700));

	expect(document.body.contains(html)).toBe(false);
});

it("dismissing the 2FA code prompt ends the login attempt instead of leaving it hanging", async () => {
	const URL_ = "http://tfa.test/api/v9/auth/login";
	captureRequests(URL_, () => Response.json({token: null, mfa: true, totp: true, ticket: "t1"}));
	const loggedIn = vi.fn();
	const form = new Dialog("").options.addForm("", loggedIn, {
		fetchURL: URL_,
		api: "http://tfa.test/api/v9",
		method: "POST",
	});
	form.addTextInput("Login", "login", {initText: "nyx@example.invalid"});

	const submit = form.submit();
	await new Promise((r) => setTimeout(r, 100));
	const prompt = [...document.querySelectorAll<HTMLElement>(".background")].at(-1)!;
	expect(prompt.textContent).toContain(I18n["2faCode"]());
	prompt.dispatchEvent(new KeyboardEvent("keydown", {key: "Escape"}));

	expect(await settled(submit)).toBe("settled");
	expect(loggedIn).not.toHaveBeenCalled();
});

it("two radio selects with the same label are separate choices", () => {
	const options = new Dialog("").options;
	const a = options.addSelect("Size", () => {}, ["Small", "Large"], {radio: true}).generateHTML();
	const b = options
		.addSelect("Size", () => {}, ["Small", "Large"], {radio: true, defaultIndex: 1})
		.generateHTML();
	document.body.append(a, b);

	b.querySelectorAll("input")[0].click();

	expect(a.querySelectorAll("input")[0].checked).toBe(true);
	a.remove();
	b.remove();
});

describe("grouped SelectInput", () => {
	it("maps selectedIndex and onchange flatly across optgroups", () => {
		const watched: number[] = [];
		const picked: number[] = [];
		const options = new Dialog("").options;
		const control = options.addSelect("Theme", (idx) => picked.push(idx), ["A", "B", "C", "D"], {
			defaultIndex: 2,
			groups: [
				{label: "Machloket", count: 2},
				{label: "Classic", count: 2},
			],
		});
		control.watchForChange((idx) => watched.push(idx));
		const html = control.generateHTML();
		const select = html.querySelector("select")!;
		const groups = [...select.querySelectorAll("optgroup")];
		expect(groups.map((g) => g.label)).toEqual(["Machloket", "Classic"]);
		expect(groups.map((g) => g.querySelectorAll("option").length)).toEqual([2, 2]);
		expect(select.selectedIndex).toBe(2);
		expect(select.value).toBe("C");

		select.selectedIndex = 3;
		select.dispatchEvent(new Event("change"));
		expect(watched).toEqual([3]);
		control.submit();
		expect(picked).toEqual([3]);
	});

	it("falls back to flat options when groups are invalid", () => {
		const options = new Dialog("").options;
		for (const badGroups of [
			[
				{label: "Empty", count: 0},
				{label: "All", count: 2},
			],
			[
				{label: "Frac", count: 1.5},
				{label: "Frac2", count: 0.5},
			],
			[{label: "Short", count: 1}],
		]) {
			const html = options
				.addSelect("Theme", () => {}, ["A", "B"], {groups: badGroups})
				.generateHTML();
			const select = html.querySelector("select")!;
			expect(select.querySelectorAll("optgroup")).toHaveLength(0);
			expect([...select.querySelectorAll("option")].map((o) => o.textContent)).toEqual(["A", "B"]);
		}
	});
});

describe("member search box", () => {
	const after = (ms: number) => new Promise((r) => setTimeout(r, ms));
	/** Answers "a" slowly and anything longer at once, the way a server might. */
	const search = async (term: string) => {
		await after(term === "a" ? 150 : 10);
		return [{name: "match for " + term, value: term}];
	};
	function openBox(searchFunc = search) {
		const onPick = vi.fn();
		const ams = new Dialog("").options.addAsyncMultiSelect("Members", () => {}, searchFunc);
		ams.watchForChange(onPick);
		const html = ams.generateHTML();
		document.body.append(html);
		(html.querySelector(".svg-plus") as HTMLElement).click();
		const input = document.querySelector<HTMLInputElement>(".amsBox input")!;
		const type = (text: string, key = text.at(-1)!) => {
			if (key === "Enter") {
				input.dispatchEvent(new KeyboardEvent("keyup", {key}));
				return;
			}
			input.value = text;
			input.dispatchEvent(new Event("input"));
		};
		return {ams, type, html};
	}

	it("a box whose searches all fail still closes on blur", async () => {
		openBox(async () => {
			throw new TypeError("offline");
		});
		await after(50);
		const input = document.querySelector<HTMLInputElement>(".amsBox input")!;
		expect(document.querySelector(".amsBox .reses")!.textContent).toContain(
			I18n.requestFailed("offline"),
		);
		// The blur handler belongs to the box, set when it is built, not to a search that succeeded.
		expect(input.onblur).not.toBeNull();
		// And the handler must actually close the box, not merely exist.
		input.blur();
		await vi.waitFor(() => expect(document.querySelector(".amsBox")).toBeNull());
	});

	it("searches text that arrives without a key (paste, dictation)", async () => {
		openBox();
		await after(30);
		const input = document.querySelector<HTMLInputElement>(".amsBox input")!;
		input.value = "pasted";
		input.dispatchEvent(new Event("input", {bubbles: true}));
		await after(100);

		expect(document.querySelector(".amsBox .reses")!.textContent).toBe("match for pasted");
	});

	it("shows the newest search's results, not a slower older one's", async () => {
		const {type} = openBox();
		type("a");
		type("ab");
		await after(250);

		expect(document.querySelector(".amsBox .reses")!.textContent).toBe("match for ab");
	});

	it("Enter adds the top result for what's typed now", async () => {
		const {ams, type} = openBox();
		await after(30);
		type("ab");
		type("ab", "Enter");
		await after(100);

		expect(ams.value).toEqual(["ab"]);
	});

	it("Enter during a slow search, then more typing, adds the top result for the final text", async () => {
		// "a" answers after 50 ms, "ab" only after 150: the Enter's search is superseded and
		// answers first.
		const {ams, type} = openBox(async (term) => {
			await after(term === "a" ? 50 : term === "ab" ? 150 : 10);
			return [{name: "match for " + term, value: term}];
		});
		await after(30);
		type("a");
		type("a", "Enter");
		type("ab");
		await after(300);

		expect(ams.value).toEqual(["ab"]);
	});

	it("a failing search shows the failure in the box and Enter picks nothing", async () => {
		const {ams, type} = openBox(async () => {
			throw new TypeError("offline");
		});
		await after(30);
		type("ab");
		type("ab", "Enter");
		await after(100);

		expect(document.querySelector(".amsBox .reses")!.textContent).toContain(
			I18n.requestFailed("offline"),
		);
		expect(ams.value).toEqual([]);
	});
});

describe("security-key second factor", () => {
	const URL_ = "http://key.test/api/v9/auth/login";
	const challenge = JSON.stringify({publicKey: {challenge: "abc", allowCredentials: []}});
	function loginForm() {
		captureRequests(URL_, () =>
			Response.json({token: null, mfa: true, webauthn: challenge, ticket: "t1"}),
		);
		vi.spyOn(PublicKeyCredential, "parseRequestOptionsFromJSON").mockReturnValue({} as never);
		const loggedIn = vi.fn();
		const form = new Dialog("").options.addForm("", loggedIn, {
			fetchURL: URL_,
			api: "http://key.test/api/v9",
			method: "POST",
		});
		form.addTextInput("Login", "login", {initText: "nyx@example.invalid"});
		return {form, loggedIn};
	}

	it("cancelling the key prompt ends the attempt quietly", async () => {
		const {form, loggedIn} = loginForm();
		vi.spyOn(navigator.credentials, "get").mockRejectedValue(
			new DOMException("cancelled", "NotAllowedError"),
		);

		await expect(form.submit()).resolves.toBeUndefined();
		expect(loggedIn).not.toHaveBeenCalled();
	});

	it("a refused key says why", async () => {
		const {form, loggedIn} = loginForm();
		const buf = new ArrayBuffer(1);
		vi.spyOn(navigator.credentials, "get").mockResolvedValue({
			rawId: buf,
			response: {authenticatorData: buf, clientDataJSON: buf, signature: buf},
		} as never);
		const keySent = captureRequests("http://key.test/api/v9/auth/mfa/webauthn", () =>
			Response.json({message: "Invalid security key", code: 60008}, {status: 400}),
		);

		await form.submit();

		expect(keySent).toHaveLength(1);
		expect(loggedIn).not.toHaveBeenCalled();
		expect(document.body.textContent).toContain("Invalid security key");
	});

	it("a 2xx key answer with a junk body refuses visibly instead of rejecting", async () => {
		const {form, loggedIn} = loginForm();
		const buf = new ArrayBuffer(1);
		vi.spyOn(navigator.credentials, "get").mockResolvedValue({
			rawId: buf,
			response: {authenticatorData: buf, clientDataJSON: buf, signature: buf},
		} as never);
		captureRequests(
			"http://key.test/api/v9/auth/mfa/webauthn",
			() => new Response("<html>proxy error</html>", {status: 200}),
		);

		await expect(form.submit()).resolves.toBeUndefined();
		expect(loggedIn).not.toHaveBeenCalled();
		expect(document.body.textContent).toContain(I18n.requestFailed("HTTP 200, bad body"));
	});
});

describe("SettingsText hidden state", () => {
	it("marks empty text spans hidden on render and toggles hidden in setText", () => {
		const dialog = new Dialog("");
		const emptyText = dialog.options.addText("");
		const filledText = dialog.options.addText("Initial notice");
		const center = dialog.show();
		try {
			const spans = [...center.querySelectorAll<HTMLSpanElement>(".optionElement > span")];
			const emptySpan = emptyText.elm.deref()!;
			const filledSpan = filledText.elm.deref()!;
			expect(spans).toContain(emptySpan);
			expect(spans).toContain(filledSpan);
			expect(emptySpan.hidden).toBe(true);
			expect(filledSpan.hidden).toBe(false);

			emptyText.setText("Now visible");
			expect(emptySpan.hidden).toBe(false);
			expect(emptySpan.innerText).toBe("Now visible");

			filledText.setText("");
			expect(filledSpan.hidden).toBe(true);
			expect(filledSpan.innerText).toBe("");
		} finally {
			void dialog.hide();
		}
	});
});
