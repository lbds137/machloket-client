import {expect, it, onTestFinished, vi} from "vitest";

// The app's modules import each other in cycles that evaluate correctly only in the entry's order.
await import("../localuser.js");
const {I18n} = await import("../i18n.js");
const {adduser} = await import("./utils.js");
const {AccountSwitcher} = await import("./switcher.js");
const {pageNav} = await import("./netUtils.js");
const {Localuser} = await import("../localuser.js");
await I18n.done;

function open(...names: string[]) {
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
		document.querySelectorAll(".accountSwitcher, .contextmenu").forEach((el) => el.remove());
	});
	void new AccountSwitcher((user) => users.includes(user)).show();
	return users;
}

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
	vi.spyOn(a, "logout").mockResolvedValue(true);
	logOutInMenu("ann");
	await vi.waitFor(() => expect(go).toHaveBeenCalledWith("/channels/@me"));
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
