import {afterEach, beforeEach, expect, it, vi} from "vitest";

// The app's modules import each other in cycles that evaluate correctly only in the entry's
// order (index.ts imports localuser first).
await import("./localuser");
const {Embed} = await import("./embed");
const {adduser} = await import("./utils/utils");
const {resetSettingOverlayForTests} = await import("./utils/storage/settingOverlay");

const HOST = "http://gettype.test";

function account(email: string) {
	return {
		serverurls: {
			api: HOST + "/api/v9",
			cdn: HOST,
			gateway: "ws://gettype.test",
			wellknown: HOST,
		},
		email,
		token: "fake-token-" + email,
		loggedin: true,
	};
}

const initialUserinfos = localStorage.getItem("userinfos");

function restoreStore() {
	if (initialUserinfos !== null) localStorage.setItem("userinfos", initialUserinfos);
	else localStorage.removeItem("userinfos");
	sessionStorage.removeItem("currentuser");
	resetSettingOverlayForTests();
}

beforeEach(restoreStore);
afterEach(() => {
	vi.restoreAllMocks();
	restoreStore();
});

it("a link to a STORED account's instance still becomes an invite (the control)", () => {
	adduser(account("gettype@example.test"));
	const json = {type: "link", url: HOST + "/invite/xyz"} as never;

	const embed = new Embed(json, {} as never);

	expect(embed.type).toBe("invite");
	expect(json).toMatchObject({invite: {url: HOST, code: "xyz"}});
});

it("building a non-link embed never reads the account store", () => {
	const getItem = vi.spyOn(Storage.prototype, "getItem");

	new Embed({type: "image", url: HOST + "/a.png"} as never, {} as never);

	expect(getItem).not.toHaveBeenCalledWith("userinfos");
});

it("a link embed reads stored instances without folding or writing the account store", () => {
	// A foldable ledger entry (anchor matches the record at its from-key): getBulkUsers would
	// fold it and write the store. The embed path must only read.
	const oldUid = "fold@example.testhttps://old.gettype.test";
	const newUid = "fold@example.testhttps://new.gettype.test";
	const urls = (host: string) => ({
		api: `https://${host}/v9`,
		cdn: `https://${host}/cdn`,
		gateway: `wss://${host}/gateway`,
		wellknown: `https://${host}`,
	});
	const seeded = JSON.stringify({
		currentuser: oldUid,
		users: {
			[oldUid]: {
				serverurls: urls("old.gettype.test"),
				email: "fold@example.test",
				token: "t1",
				id: "fold-1",
				loggedin: true,
			},
		},
		rekeys: {
			[oldUid]: {
				to: newUid,
				serverurls: urls("new.gettype.test"),
				id: "fold-1",
				token: null,
				at: 1,
			},
		},
	});
	localStorage.setItem("userinfos", seeded);
	const setItem = vi.spyOn(Storage.prototype, "setItem");
	const json = {type: "link", url: "https://old.gettype.test/invite/abc"} as never;

	const embed = new Embed(json, {} as never);

	// Nothing was written: the record stays unfolded at its old key...
	expect(setItem).not.toHaveBeenCalled();
	expect(localStorage.getItem("userinfos")).toBe(seeded);
	// ...and the stored wellknown was still read (the link became an invite).
	expect(embed.type).toBe("invite");
});

it("building a link embed without a parseable url never reads the account store", () => {
	const getItem = vi.spyOn(Storage.prototype, "getItem");

	new Embed({type: "link", url: "not a url"} as never, {} as never);

	expect(getItem).not.toHaveBeenCalledWith("userinfos");
});

it("a link embed with an ?instance= query param matches a stored account by the param's host", () => {
	adduser(account("param@example.test"));
	const json = {
		type: "link",
		url: `https://other.example/invite/code99?instance=${encodeURIComponent(HOST)}`,
	} as never;

	const embed = new Embed(json, {} as never);

	expect(embed.type).toBe("invite");
	expect(json).toMatchObject({invite: {url: HOST, code: "code99"}});
});
