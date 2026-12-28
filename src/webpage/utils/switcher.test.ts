import {expect, it, onTestFinished, vi} from "vitest";
import {page, userEvent} from "vitest/browser";

// The app's modules import each other in cycles that evaluate correctly only in the entry's order.
await import("../localuser.js");
const {Contextmenu} = await import("../contextmenu.js");
const {I18n} = await import("../i18n.js");
const {adduser} = await import("./utils.js");
const {AccountSwitcher} = await import("./switcher.js");
const {pageNav} = await import("./netUtils.js");
const {resetHeldKeyForTests} = await import("./heldKey.js");
const {Localuser} = await import("../localuser.js");
// @ts-expect-error Vite's ?inline CSS import isn't typed in tsconfig
const {default: css} = await import("../public/style.css?inline");
await I18n.done;

let lastShow: ReturnType<InstanceType<typeof AccountSwitcher>["show"]> | undefined;

function openFrom(from: HTMLElement | undefined, ...names: string[]) {
	const base = "http://switcher.test";
	const users = names.map((name) => {
		const user = adduser({
			serverurls: {
				api: base + "/api/v9",
				cdn: base,
				gateway: "ws://switcher.test",
				wellknown: base,
			},
			email: name + "@switcher.test",
			token: "fixture-token",
		});
		user.username = name;
		Localuser.users.users[user.uid] = user;
		return user;
	});
	const before = Localuser.users.currentuser;
	onTestFinished(() => {
		Localuser.users.currentuser = before;
		for (const user of users) delete Localuser.users.users[user.uid];
		for (const el of document.querySelectorAll(".accountSwitcher, .contextmenu")) {
			for (const a of el.getAnimations()) a.finish();
			el.remove();
		}
		while (Contextmenu.currentmenu) Contextmenu.declareMenu();
		lastShow = undefined;
		resetHeldKeyForTests();
	});
	lastShow = new AccountSwitcher((user) => users.includes(user)).show(from);
	return users;
}

const open = (...names: string[]) => openFrom(undefined, ...names);

const row = (name: string) =>
	[...document.querySelectorAll<HTMLElement>(".accountSwitcher .switchtable")].find(
		(el) => el.querySelector(".userinfo")?.firstChild?.textContent === name,
	);

function logOutInMenu(name: string) {
	row(name)!.dispatchEvent(new MouseEvent("contextmenu", {bubbles: true, cancelable: true}));
	const item = [...document.querySelectorAll<HTMLElement>(".contextmenu button")].find(
		(el) => el.textContent === I18n.logout.logoutOfAccount(),
	);
	item!.click();
}

it("logging out in an account's menu takes its row away", async () => {
	const [a] = open("ann", "ben");
	const logout = vi.spyOn(a, "logout").mockResolvedValue(true);
	logOutInMenu("ann");
	await vi.waitFor(() => expect(logout).toHaveBeenCalledOnce());
	await vi.waitFor(() => expect(row("ann")).toBeUndefined());
	expect(row("ben")).toBeDefined();
});

it("logging out of the account in use from its menu leaves the page it ran", async () => {
	const go = vi.spyOn(pageNav, "go").mockImplementation(() => {});
	onTestFinished(() => go.mockRestore());
	const [a] = open("ann", "ben");
	Localuser.users.currentuser = a.uid;
	// The fixture's last sign-in (ben) left this tab's pick on ben: ann is the one in use here.
	sessionStorage.setItem("currentuser", a.uid);
	vi.spyOn(a, "logout").mockResolvedValue(true);
	logOutInMenu("ann");
	await vi.waitFor(() => expect(go).toHaveBeenCalledWith("/channels/@me"));
});

it("logging out of the list's default from a tab that runs its own pick stays on the page", async () => {
	const go = vi.spyOn(pageNav, "go").mockImplementation(() => {});
	const pick = sessionStorage.getItem("currentuser");
	onTestFinished(() => {
		go.mockRestore();
		if (pick === null) sessionStorage.removeItem("currentuser");
		else sessionStorage.setItem("currentuser", pick);
	});
	const [a, b] = open("ann", "ben");
	Localuser.users.currentuser = a.uid;
	sessionStorage.setItem("currentuser", b.uid);
	vi.spyOn(a, "logout").mockResolvedValue(true);
	logOutInMenu("ann");
	await vi.waitFor(() => expect(row("ann")).toBeUndefined());
	expect(go).not.toHaveBeenCalled();
});

it("a log-out that didn't happen keeps the row", async () => {
	const [a] = open("ann");
	const logout = vi.spyOn(a, "logout").mockResolvedValue(false);
	logOutInMenu("ann");
	await vi.waitFor(() => expect(logout).toHaveBeenCalledOnce());
	await Promise.resolve();
	expect(row("ann")).toBeDefined();
});

it("the focus stays in the switcher when the row that had it goes", async () => {
	const [a] = open("ann", "ben");
	vi.spyOn(a, "logout").mockResolvedValue(true);
	const button = row("ann")!.querySelector<HTMLElement>(".logoutButton")!;
	button.focus();
	button.click();
	await vi.waitFor(() => expect(row("ann")).toBeUndefined());
	expect(document.activeElement).toBe(document.querySelector(".accountSwitcher"));
});

it("logging out of the last account goes to the login page", async () => {
	const go = vi.spyOn(pageNav, "go").mockImplementation(() => {});
	const stored = localStorage.getItem("userinfos")!;
	onTestFinished(() => {
		go.mockRestore();
		localStorage.setItem("userinfos", stored);
	});
	const [a] = open("ann");
	Localuser.users.currentuser = a.uid;
	vi.spyOn(a, "logout").mockImplementation(async () => {
		localStorage.setItem("userinfos", JSON.stringify({...JSON.parse(stored), users: {}}));
		return true;
	});
	logOutInMenu("ann");
	await vi.waitFor(() => expect(go).toHaveBeenCalledWith("/login"));
});

/** The server can't be reached: each try at logging out fails, and the dialog asks what to do. */
function failedLogout() {
	const fetch = vi.spyOn(window, "fetch").mockRejectedValue(new TypeError("offline"));
	// What lies over what is the style sheet's to say.
	const style = document.createElement("style");
	style.textContent = css;
	document.head.append(style);
	onTestFinished(() => {
		for (const el of document.querySelectorAll(".background")) {
			for (const a of el.getAnimations()) a.finish();
			el.remove();
		}
		style.remove();
		fetch.mockRestore();
	});
	return fetch;
}

const dialog = () => document.querySelector<HTMLElement>(".background:not(.removeElm, .bgRemove)");

const dialogButton = (label: string) =>
	[...dialog()!.querySelectorAll<HTMLInputElement | HTMLButtonElement>("button, input")].find(
		(el) => (el.value || el.textContent) === label,
	);

const switcher = () => document.querySelector(".accountSwitcher:not(.removeElm, .bgRemove)");

it.each([
	[
		"its row's button",
		(name: string) => row(name)!.querySelector<HTMLElement>(".logoutButton")!.click(),
	],
	["its menu", logOutInMenu],
])("cancelling a failed log-out started from %s leaves the switcher open", async (_, start) => {
	failedLogout();
	// Enough rows that the switcher spans the middle of the page, where the dialog opens.
	open("ann", "ben", "cam", "dan");
	start("ann");
	await vi.waitFor(() => expect(dialog()).not.toBeNull());
	const cancel = dialogButton(I18n.logout.error.cancel());
	// Nothing of the switcher lies over the button.
	const box = cancel!.getBoundingClientRect();
	expect(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)).toBe(cancel);
	dialog()!.dispatchEvent(new WheelEvent("wheel", {bubbles: true}));
	expect(switcher()).not.toBeNull();
	dialog()!.dispatchEvent(new Event("touchmove", {bubbles: true}));
	expect(switcher()).not.toBeNull();
	cancel!.click();
	await vi.waitFor(() => expect(dialog()).toBeNull());
	expect(switcher()).not.toBeNull();
	expect(row("ann")).toBeDefined();
});

it.each([
	[
		"Escape",
		(el: HTMLElement) =>
			(document.activeElement ?? el).dispatchEvent(
				new KeyboardEvent("keydown", {key: "Escape", bubbles: true, cancelable: true}),
			),
	],
	["a click beside it", (el: HTMLElement) => el.click()],
])("the dialog of a failed log-out closed with %s cancels the log-out", async (_, close) => {
	failedLogout();
	const [a] = open("ann");
	let result: boolean | undefined;
	void a.logout().then((ended) => (result = ended));
	await vi.waitFor(() => expect(dialog()).not.toBeNull());
	close(dialog()!);
	await vi.waitFor(() => expect(result).toBe(false));
	expect(switcher()).not.toBeNull();
});

it("Escape closes the failed log-out dialog before a keyboard-opened switcher and returns focus", async () => {
	failedLogout();
	const opener = document.createElement("button");
	document.body.append(opener);
	onTestFinished(() => opener.remove());
	opener.focus();
	openFrom(opener, "ann", "ben");
	const button = row("ann")!.querySelector<HTMLElement>(".logoutButton")!;
	button.focus();
	button.click();
	await vi.waitFor(() => expect(dialog()).not.toBeNull());
	document.activeElement!.dispatchEvent(
		new KeyboardEvent("keydown", {key: "Escape", bubbles: true, cancelable: true}),
	);
	await vi.waitFor(() => expect(dialog()).toBeNull());
	expect(switcher()).not.toBeNull();
	expect(row("ann")).toBeDefined();
	expect(document.activeElement).toBe(button);
	// A second Escape now closes the switcher and hands focus back to its opener.
	document.activeElement!.dispatchEvent(
		new KeyboardEvent("keydown", {key: "Escape", bubbles: true, cancelable: true}),
	);
	expect(switcher()).toBeNull();
	expect(document.activeElement).toBe(opener);
});

it("continuing a failed log-out removes the row, keeps the switcher open, and moves focus", async () => {
	failedLogout();
	open("ann", "ben");
	const button = row("ann")!.querySelector<HTMLElement>(".logoutButton")!;
	button.focus();
	button.click();
	await vi.waitFor(() => expect(dialog()).not.toBeNull());
	dialogButton(I18n.logout.error.cont())!.click();
	await vi.waitFor(() => expect(dialog()).toBeNull());
	await vi.waitFor(() => expect(row("ann")).toBeUndefined());
	expect(row("ben")).toBeDefined();
	expect(switcher()).not.toBeNull();
	expect(document.activeElement).toBe(switcher());
});

it.each([
	[
		"its row's button",
		(name: string) => row(name)!.querySelector<HTMLElement>(".logoutButton")!.click(),
	],
	["its menu", logOutInMenu],
])("a rejection from logging out via %s is caught instead of unhandled", async (_, start) => {
	const boom = new Error("logout failed");
	const err = vi.spyOn(console, "error").mockImplementation(() => {});
	const unhandled: unknown[] = [];
	const onUnhandled = (e: PromiseRejectionEvent) => {
		e.preventDefault();
		unhandled.push(e.reason);
	};
	window.addEventListener("unhandledrejection", onUnhandled);
	onTestFinished(() => {
		window.removeEventListener("unhandledrejection", onUnhandled);
		err.mockRestore();
	});
	const [a] = open("ann");
	vi.spyOn(a, "logout").mockRejectedValue(boom);
	start("ann");
	await vi.waitFor(() => expect(err).toHaveBeenCalledWith(boom));
	expect(unhandled).toEqual([]);
});

it("right-clicking an account row opens its context menu above the switcher", async () => {
	const prevWidth = window.innerWidth;
	const prevHeight = window.innerHeight;
	onTestFinished(() => page.viewport(prevWidth, prevHeight));
	await page.viewport(1280, 800);
	const style = document.createElement("style");
	style.textContent = css;
	document.head.append(style);
	onTestFinished(() => style.remove());

	open("ann", "ben", "cam", "dan");
	const targetRow = row("ann")!;
	const rowBox = targetRow.getBoundingClientRect();
	targetRow.dispatchEvent(
		new MouseEvent("contextmenu", {
			bubbles: true,
			cancelable: true,
			clientX: rowBox.x + rowBox.width / 2,
			clientY: rowBox.y + rowBox.height / 2,
		}),
	);

	const menuEl = document.querySelector<HTMLElement>(".contextmenu")!;
	const item = [...menuEl.querySelectorAll<HTMLElement>("button")].find(
		(el) => el.textContent === I18n.logout.logoutOfAccount(),
	)!;
	const itemBox = item.getBoundingClientRect();
	const switcherBox = switcher()!.getBoundingClientRect();
	const cx = itemBox.x + itemBox.width / 2;
	const cy = itemBox.y + itemBox.height / 2;
	// Confirm the menu actually overlaps the switcher before hit-testing.
	expect(cx).toBeGreaterThan(switcherBox.left);
	expect(cx).toBeLessThan(switcherBox.right);
	expect(cy).toBeGreaterThan(switcherBox.top);
	expect(cy).toBeLessThan(switcherBox.bottom);
	expect(document.elementFromPoint(cx, cy)).toBe(item);
	const menuZ = Number(getComputedStyle(menuEl).zIndex);
	const switcherZ = Number(getComputedStyle(switcher()!).zIndex);
	expect(menuZ).toBeGreaterThan(switcherZ);
	expect(menuZ).toBeLessThan(200);
});

it("ignores repeated log-out clicks and menu triggers while a log-out is in flight, then allows retry", async () => {
	const [a] = open("ann", "ben");
	let resolveFirst!: (ended: boolean) => void;
	let resolveSecond!: (ended: boolean) => void;
	const logout = vi
		.spyOn(a, "logout")
		.mockImplementationOnce(() => new Promise<boolean>((r) => (resolveFirst = r)))
		.mockImplementationOnce(() => new Promise<boolean>((r) => (resolveSecond = r)));

	const button = row("ann")!.querySelector<HTMLButtonElement>(".logoutButton")!;
	button.click();
	button.click();
	logOutInMenu("ann");
	expect(logout).toHaveBeenCalledOnce();
	expect(button.getAttribute("aria-busy")).toBe("true");
	expect(button.disabled).toBe(false);

	resolveFirst(false);
	await vi.waitFor(() => expect(button.getAttribute("aria-busy")).toBeNull());
	expect(row("ann")).toBeDefined();

	button.click();
	expect(logout).toHaveBeenCalledTimes(2);
	resolveSecond(true);
	await vi.waitFor(() => expect(row("ann")).toBeUndefined());
});

it("double-clicking log-out during an offline failure opens only one failed log-out dialog", async () => {
	const fetchSpy = failedLogout();
	open("ann", "ben");
	const button = row("ann")!.querySelector<HTMLButtonElement>(".logoutButton")!;
	button.click();
	button.click();
	await vi.waitFor(() => expect(dialog()).not.toBeNull());
	// Let any duplicate concurrent retry loop settle before asserting dialog and fetch counts.
	await new Promise((r) => setTimeout(r, 0));
	expect(document.querySelectorAll(".background:not(.removeElm, .bgRemove)")).toHaveLength(1);
	// Specialuser.logout() retries the logout fetch up to 3 times before opening the error dialog.
	expect(fetchSpy).toHaveBeenCalledTimes(3);

	dialogButton(I18n.logout.error.cancel())!.click();
	await vi.waitFor(() => expect(dialog()).toBeNull());
	await vi.waitFor(() => expect(button.getAttribute("aria-busy")).toBeNull());

	button.click();
	await vi.waitFor(() => expect(dialog()).not.toBeNull());
	expect(document.querySelectorAll(".background:not(.removeElm, .bgRemove)")).toHaveLength(1);
	// Second offline attempt runs another 3-try loop (6 total).
	expect(fetchSpy).toHaveBeenCalledTimes(6);

	dialogButton(I18n.logout.error.cancel())!.click();
	await vi.waitFor(() => expect(dialog()).toBeNull());
});

it("clears the in-flight guard after a rejected log-out so a retry succeeds", async () => {
	const err = vi.spyOn(console, "error").mockImplementation(() => {});
	onTestFinished(() => err.mockRestore());
	const [a] = open("ann", "ben");
	const boom = new Error("logout failed");
	const logout = vi.spyOn(a, "logout").mockRejectedValueOnce(boom).mockResolvedValueOnce(true);

	const button = row("ann")!.querySelector<HTMLButtonElement>(".logoutButton")!;
	button.click();
	await vi.waitFor(() => expect(err).toHaveBeenCalledWith(boom));
	await vi.waitFor(() => expect(button.getAttribute("aria-busy")).toBeNull());

	button.click();
	await vi.waitFor(() => expect(row("ann")).toBeUndefined());
	expect(logout).toHaveBeenCalledTimes(2);
});

it("ignores a stale context menu log-out after the row was already logged out", async () => {
	const [a] = open("ann", "ben");
	const logout = vi.spyOn(a, "logout").mockResolvedValue(true);

	row("ann")!.dispatchEvent(new MouseEvent("contextmenu", {bubbles: true, cancelable: true}));
	const item = [...document.querySelectorAll<HTMLElement>(".contextmenu button")].find(
		(el) => el.textContent === I18n.logout.logoutOfAccount(),
	)!;
	row("ann")!.querySelector<HTMLButtonElement>(".logoutButton")!.click();
	await vi.waitFor(() => expect(row("ann")).toBeUndefined());

	item.click();
	await Promise.resolve();
	expect(logout).toHaveBeenCalledOnce();
});

it("ignores clicking a row to select it while its log-out is in flight, then allows selecting after cancel", async () => {
	const [a] = open("ann", "ben");
	let picked: unknown;
	expect(lastShow).toBeDefined();
	void lastShow?.then((u) => (picked = u));
	let resolveLogout!: (ended: boolean) => void;
	vi.spyOn(a, "logout").mockImplementationOnce(
		() => new Promise<boolean>((r) => (resolveLogout = r)),
	);

	const targetRow = row("ann")!;
	targetRow.querySelector<HTMLButtonElement>(".logoutButton")!.click();
	targetRow.click();
	await new Promise((r) => setTimeout(r, 0));
	expect(picked).toBeUndefined();
	expect(row("ann")).toBe(targetRow);
	expect(switcher()).not.toBeNull();

	resolveLogout(false);
	await vi.waitFor(() =>
		expect(targetRow.querySelector(".logoutButton")!.getAttribute("aria-busy")).toBeNull(),
	);

	targetRow.click();
	await vi.waitFor(() => expect(picked).toBe(a));
});

it("the switcher's Create account row can be reached and activated with the keyboard", async () => {
	const go = vi.spyOn(pageNav, "go").mockImplementation(() => {});
	const opener = document.createElement("button");
	document.body.append(opener);
	const base = "http://switcher-create.test";
	const user = adduser({
		serverurls: {
			api: base + "/api/v9",
			cdn: base,
			gateway: "ws://switcher-create.test",
			wellknown: base,
		},
		email: "ann@switcher-create.test",
		token: "fixture-token",
	});
	user.username = "ann";
	Localuser.users.users[user.uid] = user;
	onTestFinished(() => {
		go.mockRestore();
		opener.remove();
		delete Localuser.users.users[user.uid];
		for (const el of document.querySelectorAll(".accountSwitcher, .contextmenu")) el.remove();
		while (Contextmenu.currentmenu) Contextmenu.declareMenu();
		resetHeldKeyForTests();
	});

	opener.focus();
	void new AccountSwitcher((u) => u === user, {
		createOpt: true,
		registerurl: "/register?from=invite",
	}).show(opener);

	expect(document.activeElement).toBe(switcher());
	// Walk Tab until Create account row is focused.
	let createRow: Element | null = null;
	for (let i = 0; i < 6; i++) {
		await userEvent.tab();
		if (document.activeElement?.textContent === I18n.createAccount()) {
			createRow = document.activeElement;
			break;
		}
	}
	expect(createRow).not.toBeNull();
	expect(createRow!.getAttribute("role")).toBe("button");

	await userEvent.keyboard("{Enter}");
	expect(go).toHaveBeenCalledWith("/register?from=invite");
});

it("show() settles to undefined when the switcher closes without a pick", async () => {
	const opener = document.createElement("button");
	document.body.append(opener);
	onTestFinished(() => opener.remove());

	openFrom(opener, "ann");
	const pending = lastShow!;
	expect(switcher()).not.toBeNull();

	await userEvent.keyboard("{Escape}");
	await expect(pending).resolves.toBeUndefined();
	expect(document.activeElement).toBe(opener);
});
