import {afterEach, describe, expect, it} from "vitest";

await import("./localuser");
const {Specialuser} = await import("./utils/utils");

function account(email: string) {
	const base = "http://acct.test";
	return {
		serverurls: {api: base + "/api/v9", cdn: base, gateway: "ws://acct.test", wellknown: base},
		email,
		token: "t-" + email,
		loggedin: true,
	};
}

const saved = localStorage.getItem("userinfos");
afterEach(() => {
	if (saved === null) localStorage.removeItem("userinfos");
	else localStorage.setItem("userinfos", saved);
});

describe("logging out of one of two accounts", () => {
	it("switches to the remaining account instead of none", () => {
		const a = new Specialuser(account("a@x"));
		const b = new Specialuser(account("b@x"));
		localStorage.setItem(
			"userinfos",
			JSON.stringify({users: {[a.uid]: a.toJSON(), [b.uid]: b.toJSON()}, currentuser: a.uid}),
		);

		a.remove();

		expect(JSON.parse(localStorage.getItem("userinfos")!).currentuser).toBe(b.uid);
	});

	it("re-derivation keeps looking when a remaining record's serverurls object has no URL field", () => {
		// The junk shape one step past the null-record case: a record whose serverurls IS an
		// object but carries no URL field defeats the constructor. It sits at another key
		// ahead of the real account, so the re-derivation must skip it and keep looking —
		// the real account behind it gets the pointer, not unset.
		const a = new Specialuser(account("a@x"));
		const junkKey = "junk@xhttp://acct.test";
		const b = new Specialuser(account("b@x"));
		localStorage.setItem(
			"userinfos",
			JSON.stringify({
				users: {
					[a.uid]: a.toJSON(),
					[junkKey]: {email: "junk@x", serverurls: {}},
					[b.uid]: b.toJSON(),
				},
				currentuser: a.uid,
			}),
		);

		a.remove();

		expect(JSON.parse(localStorage.getItem("userinfos")!).currentuser).toBe(b.uid);
	});
});
