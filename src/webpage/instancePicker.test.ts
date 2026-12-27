import {beforeEach, describe, expect, it, vi} from "vitest";
import {acceptAuth, addDeadHost, addInstance} from "./test/setup";
import type {InstanceInfo, Specialuser} from "./utils/utils";

// The app's modules import each other in cycles that evaluate correctly only in the entry's
// order (index.ts imports localuser first), so load that before settings.
await import("./localuser");
const {Dialog, Form, Options} = await import("./settings");
const {getDefaultInstanceUrl, getInstances, instancefetch} = await import("./utils/utils");
const {makeLogin} = await import("./login");
const {makeRegister} = await import("./register");
const {I18n} = await import("./i18n");

function storedInstance() {
	return JSON.parse(localStorage.getItem("instanceinfo") ?? "null") as InstanceInfo | null;
}

/** What another tab (or a stale check in old code) could have left in localStorage. */
const otherTab: InstanceInfo = {
	api: "http://other.test/api/v9",
	cdn: "http://other.test",
	gateway: "ws://other.test",
	wellknown: "http://other.test",
	value: "http://other.test",
};

/** The newest match: earlier tests leave their dialogs in the document. */
function newest<T extends Element>(selector: string) {
	const all = document.querySelectorAll<T>(selector);
	return all[all.length - 1];
}

/** Types `value` into the newest dialog's instance field and waits for it to be applied. */
async function pickInstance(value: string) {
	const input = newest<HTMLInputElement>('input[list="instances"]');
	input.value = value;
	input.dispatchEvent(new Event("input"));
	await vi.waitUntil(() => storedInstance()?.api === value + "/api/v9", {timeout: 2000});
}

function pickerWithButton() {
	const onchange = vi.fn();
	const picker = new Dialog("").options.addInstancePicker(onchange, {instance: ""});
	const button = document.createElement("button");
	picker.giveButton(button);
	return {picker, onchange, button};
}

beforeEach(() => {
	// Not localStorage.clear(): utils.ts writes the `userinfos` defaults once, at load.
	localStorage.removeItem("instanceinfo");
});

describe("instance list", () => {
	it("reads instances.json and resolves {hostname} to the host serving the client", async () => {
		await instancefetch;

		expect(getInstances().map((instance) => instance.url)).toEqual([
			"https://spacebar.test",
			`http://${location.hostname}:3001`,
			"http://other.test",
		]);
	});

	it("defaults to the first instance using the page's own scheme", async () => {
		// An https page can't call an http instance (mixed content), so the default picks the
		// first entry whose scheme matches the page's.
		await instancefetch;

		expect(getDefaultInstanceUrl("https:")).toBe("https://spacebar.test");
		expect(getDefaultInstanceUrl("http:")).toBe(`http://${location.hostname}:3001`);
	});
});

describe("InstancePicker", () => {
	it("re-renders the suggestion rows in place instead of appending copies", async () => {
		await instancefetch;
		const {picker} = pickerWithButton();
		picker.generateHTML();
		// genDataList is static (the rows rebuild per list load against the live picker).
		const gen = (picker.constructor as unknown as {genDataList: () => void}).genDataList;
		gen.call(picker.constructor);
		gen.call(picker.constructor);

		const div = picker.div!;
		expect(div.querySelectorAll<HTMLDivElement>(".instancesuggest div").length).toBe(
			getInstances().length,
		);
	});

	it("exposes the instance list as clickable suggestion rows that pick and validate", async () => {
		await instancefetch;
		addInstance("http://other.test", 0);
		const {picker, button} = pickerWithButton();
		const div = picker.generateHTML();

		// The browser's own search-history autofill duplicates the list (every pasted origin
		// variant becomes an entry) — off, so only the static rows show.
		const input = div.querySelector<HTMLInputElement>("input")!;
		expect(input.autocomplete).toBe("off");

		const rows = [...div.querySelectorAll<HTMLDivElement>(".instancesuggest div")];
		expect(rows.length).toBe(getInstances().length);

		rows[2].dispatchEvent(new MouseEvent("mousedown", {bubbles: true}));
		expect(input.value).toBe("http://other.test");
		await vi.waitUntil(() => button.disabled === false, {timeout: 2000});
	});

	it("hints at a certificate mismatch when a localhost page fails a non-local origin", async () => {
		// Not registered: the fetch fails, and from the localhost test origin the target's
		// certificate could never match — the hint must say so instead of a bare "invalid".
		const {picker} = pickerWithButton();
		const div = picker.generateHTML();
		const input = div.querySelector<HTMLInputElement>("input")!;
		input.value = "https://unregistered.test:9999";
		input.dispatchEvent(new Event("input"));
		await vi.waitUntil(() => picker.validationState === "invalid", {timeout: 2000});

		expect(div.querySelector(".verify")!.textContent).toContain("certificate");
	});

	it("blocks submission while the instance is unvalidated, with a visible reason", async () => {
		addInstance("http://picked.test", 0);
		const auth = acceptAuth("http://picked.test", "login", "picked-token");
		makeLogin(false, "", () => {});

		// No pickInstance: the picker never validated. Submitting must NOT send the login
		// anywhere (Enter used to bypass the button's disabled state and hang the app on a
		// dead origin).
		newest<HTMLButtonElement>("button.createAccount").click();
		const seen = await Promise.race([
			auth.requestSeen.then(() => true),
			new Promise((r) => setTimeout(() => r(false), 500)),
		]);
		expect(seen).toBe(false);
	});

	it("starts on the default instance, never on spacebar.chat", async () => {
		await instancefetch;
		const picker = new Dialog("").options.addInstancePicker(vi.fn(), {instance: ""});
		picker.generateHTML();

		expect(picker.input.value).toBe(`http://${location.hostname}:3001`);
	});

	it("stores the instance the user last picked when an earlier check answers later", async () => {
		addInstance("http://slow.test", 200);
		addInstance("http://fast.test", 0);
		const {picker, onchange} = pickerWithButton();

		picker.input.value = "http://slow.test";
		const slow = picker.validate();
		picker.input.value = "http://fast.test";
		const fast = picker.validate();
		await Promise.all([slow, fast]);

		expect(onchange).toHaveBeenCalledTimes(1);
		expect(onchange.mock.calls[0][0].api).toBe("http://fast.test/api/v9");
		expect(storedInstance()?.api).toBe("http://fast.test/api/v9");
	});

	it("keeps the button disabled when a stale valid check lands after an invalid pick", async () => {
		addInstance("http://slow-valid.test", 200);
		addDeadHost("http://fast-dead.test", 0);
		const {picker, onchange, button} = pickerWithButton();

		picker.input.value = "http://slow-valid.test";
		const slow = picker.validate();
		picker.input.value = "http://fast-dead.test";
		const fast = picker.validate();
		await Promise.all([slow, fast]);

		expect(button.disabled).toBe(true);
		// fast-dead.test is non-local from the localhost test origin: the certificate hint.
		expect(picker.verify.textContent).toContain("certificate");
		expect(onchange).not.toHaveBeenCalled();
	});

	it("enables the button when a stale invalid check lands after a valid pick", async () => {
		addDeadHost("http://slow-dead.test", 200);
		addInstance("http://fast-valid.test", 0);
		const {picker, onchange, button} = pickerWithButton();

		picker.input.value = "http://slow-dead.test";
		const slow = picker.validate();
		picker.input.value = "http://fast-valid.test";
		const fast = picker.validate();
		await Promise.all([slow, fast]);

		expect(button.disabled).toBe(false);
		expect(picker.verify.textContent).toBe(I18n.login.allGood());
		expect(onchange).toHaveBeenCalledTimes(1);
	});
});

describe("login", () => {
	it("re-points the login form's api base beside fetchURL when the picker applies an instance", async () => {
		// The 2FA/MFA prompts ride the form's api base: a fetchURL re-point without it
		// silently skips them (settings.ts submits with mfaApi = this.api, "" unless set).
		addInstance("http://wired.test", 0);
		const addForm = vi.spyOn(Options.prototype, "addForm");
		makeLogin(false, "", () => {});
		await pickInstance("http://wired.test");

		const form = addForm.mock.results.map((r) => r.value as InstanceType<typeof Form>)[0];
		expect(form.fetchURL).toBe("http://wired.test/api/v9/auth/login");
		expect(form.api).toBe("http://wired.test/api/v9");
	});

	it("saves the session against the instance it posted to, whatever localStorage says", async () => {
		// Row 9 of the client survey: a token from one instance was saved with another's URLs,
		// read back from localStorage (which a stale check, or another tab, can rewrite).
		addInstance("http://picked.test", 0);
		const auth = acceptAuth("http://picked.test", "login", "picked-token");
		auth.release();
		const loggedIn = new Promise<Specialuser>((res) => makeLogin(false, "", res));
		await pickInstance("http://picked.test");

		localStorage.setItem("instanceinfo", JSON.stringify(otherTab));
		newest<HTMLButtonElement>("button.createAccount").click();
		const user = await loggedIn;

		expect(user.token).toBe("picked-token");
		expect(user.serverurls.api).toBe("http://picked.test/api/v9");
	});

	it("saves the session against the instance it posted to when the pick changes mid-request", async () => {
		addInstance("http://first.test", 0);
		addInstance("http://second.test", 0);
		const auth = acceptAuth("http://first.test", "login", "first-token");
		const loggedIn = new Promise<Specialuser>((res) => makeLogin(false, "", res));
		await pickInstance("http://first.test");

		newest<HTMLButtonElement>("button.createAccount").click();
		await auth.requestSeen;
		await pickInstance("http://second.test");
		auth.release();
		const user = await loggedIn;

		expect(user.token).toBe("first-token");
		expect(user.serverurls.api).toBe("http://first.test/api/v9");
	});

	it("saves the session under the email it logged in with when the field changes mid-request", async () => {
		addInstance("http://typed.test", 0);
		const auth = acceptAuth("http://typed.test", "login", "typed-token");
		const loggedIn = new Promise<Specialuser>((res) => makeLogin(false, "", res));
		await pickInstance("http://typed.test");
		const email = newest<HTMLInputElement>('input[type="text"]:not([list])');
		const type = (value: string) => {
			email.value = value;
			email.dispatchEvent(new Event("input"));
		};
		type("sent@typed.test");

		newest<HTMLButtonElement>("button.createAccount").click();
		await auth.requestSeen;
		type("edited@typed.test");
		auth.release();
		const user = await loggedIn;

		expect(user.token).toBe("typed-token");
		expect(user.email).toBe("sent@typed.test");
		expect(user.username).toBe("sent@typed.test");
	});
});

describe("login, submitted twice", () => {
	it("saves each response against the instance its own request went to", async () => {
		addInstance("http://one.test", 0);
		addInstance("http://two.test", 0);
		const first = acceptAuth("http://one.test", "login", "one-token");
		const second = acceptAuth("http://two.test", "login", "two-token");
		const loggedIn = new Promise<Specialuser>((res) => makeLogin(false, "", res));
		await pickInstance("http://one.test");
		newest<HTMLButtonElement>("button.createAccount").click();
		await first.requestSeen;

		await pickInstance("http://two.test");
		newest<HTMLButtonElement>("button.createAccount").click();
		await second.requestSeen;
		first.release();
		const user = await loggedIn;

		expect(user.token).toBe("one-token");
		expect(user.serverurls.api).toBe("http://one.test/api/v9");
	});
});

// The server a password goes to is shown on the card itself (not inside the collapsed Advanced
// section, not only for the 3 s the check message lasts), above the fields, with a warning when
// it isn't one of the listed instances.
describe("the server a sign-in goes to", () => {
	/** The newest card's server line once it names `host` (asserted, so a card without one
	 * fails on that assertion rather than on a wait). */
	async function serverLine(host: string) {
		const names = () => newest<HTMLElement>(".instanceServer")?.textContent?.includes(host);
		await vi.waitUntil(names, {timeout: 2000}).catch(() => {});
		const line = newest<HTMLElement>(".instanceServer");
		expect(line?.textContent).toContain(host);
		return line;
	}
	const warned = (line: HTMLElement) =>
		line.querySelector<HTMLElement>(".instanceUnlisted")?.hidden === false;
	const above = (line: HTMLElement, field: Element) =>
		!!(line.compareDocumentPosition(field) & Node.DOCUMENT_POSITION_FOLLOWING);

	it("login names an unlisted server in plain view and warns above the fields", async () => {
		addInstance("http://picked.test", 0);
		// The check message clears on a 3 s timer: on a faked clock, so the test doesn't sit it out.
		vi.useFakeTimers({toFake: ["setTimeout", "clearTimeout"]});
		try {
			makeLogin(false, "", () => {});
			await pickInstance("http://picked.test");
			expect(newest<HTMLElement>(".verify").textContent).toBe(I18n.login.allGood());
			await vi.advanceTimersByTimeAsync(3100);
		} finally {
			vi.useRealTimers();
		}
		expect(newest<HTMLElement>(".verify").textContent).toBe("");

		const line = newest<HTMLElement>(".instanceServer");
		expect(line?.textContent).toContain("picked.test");
		expect(line?.closest("details")).toBeNull();
		expect(line && warned(line)).toBe(true);
		expect(line && above(line, newest('input[type="password"]'))).toBe(true);
	});

	it("a listed server is named without the warning", async () => {
		addInstance("http://other.test", 0);
		makeLogin(false, "", () => {});
		await pickInstance("http://other.test");

		expect(warned(await serverLine("other.test"))).toBe(false);
	});

	it("a path on a listed host is not the listed server", async () => {
		addInstance("http://other.test/tenant", 0);
		makeLogin(false, "", () => {});
		await pickInstance("http://other.test/tenant");

		// Named with its path: "other.test" alone would read as the listed server.
		expect(warned(await serverLine("other.test/tenant"))).toBe(true);
	});

	it("register names the server and warns above the fields too", async () => {
		addInstance("http://picked.test", 0);
		makeRegister(false, "", () => {});
		await pickInstance("http://picked.test");

		const line = await serverLine("picked.test");
		expect(warned(line)).toBe(true);
		expect(above(line, newest('input[type="password"]'))).toBe(true);
	});
});

describe("register", () => {
	it("saves the new account against the instance it posted to", async () => {
		addInstance("http://register.test", 0);
		addInstance("http://elsewhere.test", 0);
		const auth = acceptAuth("http://register.test", "register", "new-token");
		const registered = new Promise<Specialuser>((res) => makeRegister(false, "", res));
		await pickInstance("http://register.test");
		newest<HTMLInputElement>('input[type="checkbox"]').checked = true;

		localStorage.setItem("instanceinfo", JSON.stringify(otherTab));
		newest<HTMLButtonElement>("button.createAccount").click();
		await auth.requestSeen;
		await pickInstance("http://elsewhere.test");
		auth.release();
		const user = await registered;

		expect(user.token).toBe("new-token");
		expect(user.serverurls.api).toBe("http://register.test/api/v9");
	});

	it("saves the new account under the email and username it registered with when they change mid-request", async () => {
		addInstance("http://named.test", 0);
		const auth = acceptAuth("http://named.test", "register", "named-token");
		const registered = new Promise<Specialuser>((res) => makeRegister(false, "", res));
		await pickInstance("http://named.test");
		newest<HTMLInputElement>('input[type="checkbox"]').checked = true;
		// The dialog's last three text fields: email, username, then the sign-up code.
		const fields = [
			...document.querySelectorAll<HTMLInputElement>('input[type="text"]:not([list])'),
		];
		const [email, username] = fields.slice(-3);
		const type = (input: HTMLInputElement, value: string) => {
			input.value = value;
			input.dispatchEvent(new Event("input"));
		};
		type(email, "sent@named.test");
		type(username, "sent-name");

		newest<HTMLButtonElement>("button.createAccount").click();
		await auth.requestSeen;
		type(email, "edited@named.test");
		type(username, "edited-name");
		auth.release();
		const user = await registered;

		expect(user.token).toBe("named-token");
		expect(user.email).toBe("sent@named.test");
		expect(user.username).toBe("sent-name");
	});
});

describe("InstancePicker gate edges (GLM-week audit)", () => {
	it("an edit invalidates the picker at once, not after the debounce", async () => {
		await instancefetch;
		addInstance("http://first.test", 0);
		const {picker, button} = pickerWithButton();
		const div = picker.generateHTML();
		const input = div.querySelector<HTMLInputElement>("input")!;
		input.value = "http://first.test";
		await picker.validate();
		expect(picker.validationState).toBe("ok");
		expect(button.disabled).toBe(false);

		input.value = "http://first.tes";
		input.dispatchEvent(new Event("input"));

		// Within the 500ms debounce, an Enter must not log in on the previous check's "ok".
		expect(picker.validationState).toBe("pending");
		expect(button.disabled).toBe(true);
	});

	it("a value that arrives without a key (a suggestion, a paste) voids the last check", async () => {
		await instancefetch;
		addInstance("http://first.test", 0);
		const {picker, button} = pickerWithButton();
		const div = picker.generateHTML();
		const input = div.querySelector<HTMLInputElement>("input")!;
		input.value = "http://first.test";
		await picker.validate();
		expect(picker.validationState).toBe("ok");

		input.value = "http://other.test";
		input.dispatchEvent(new Event("input"));

		expect(picker.validationState).toBe("pending");
		expect(button.disabled).toBe(true);
	});

	it("an edit back to the checked value keeps the check; a check in flight never lands after an edit", async () => {
		await instancefetch;
		addInstance("http://kept.test", 0);
		addInstance("http://slow.test", 300);
		const {picker, button} = pickerWithButton();
		const div = picker.generateHTML();
		const input = div.querySelector<HTMLInputElement>("input")!;
		input.value = "http://kept.test";
		await picker.validate();

		input.dispatchEvent(new Event("input"));
		expect(picker.validationState).toBe("ok");
		expect(button.disabled).toBe(false);

		input.value = "http://slow.test";
		const inFlight = picker.validate();
		input.value = "http://slow.tes";
		input.dispatchEvent(new Event("input"));
		await inFlight;
		expect(picker.validationState).toBe("pending");
		expect(button.disabled).toBe(true);
	});

	// Ruled 11-10 (E3): a link may suggest the server, never lock it — a link-set server the
	// user can't change is how a genuine-origin page posts credentials to someone else's.
	it("a ?instance= link fills the picker but never locks it", async () => {
		await instancefetch;
		const before = location.href;
		history.replaceState(history.state, "", "?instance=http%3A%2F%2Flocked.test");
		try {
			const {picker} = pickerWithButton();
			const div = picker.generateHTML();
			const input = div.querySelector<HTMLInputElement>("input")!;
			expect(input.value).toBe("http://locked.test");
			expect(input.readOnly).toBe(false);
			const row = div.querySelector<HTMLDivElement>(".instancesuggest div");
			row?.dispatchEvent(new MouseEvent("mousedown", {bubbles: true}));
			expect(input.value).toBe("https://spacebar.test");
		} finally {
			history.replaceState(history.state, "", before);
		}
	});

	it("an instance marked offline offers no suggestion row", async () => {
		await instancefetch;
		const list = getInstances() as unknown as Record<string, unknown>[];
		list.push({name: "Down", url: "http://down.test", display: true, online: false});
		try {
			const {picker} = pickerWithButton();
			const div = picker.generateHTML();
			const rows = [...div.querySelectorAll<HTMLDivElement>(".instancesuggest div")];
			expect(rows.some((r) => r.textContent?.includes("down.test"))).toBe(false);
		} finally {
			list.pop();
		}
	});
});
