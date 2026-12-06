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

it("building a link embed without a parseable url never reads the account store", () => {
	const getItem = vi.spyOn(Storage.prototype, "getItem");

	new Embed({type: "link", url: "not a url"} as never, {} as never);

	expect(getItem).not.toHaveBeenCalledWith("userinfos");
});
