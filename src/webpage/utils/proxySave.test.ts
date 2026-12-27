import {afterEach, expect, it, vi} from "vitest";

// The app's modules import each other in cycles that evaluate correctly only in the entry's
// order (index.ts imports localuser first).
const {Localuser} = await import("../localuser");
const {Guild} = await import("../guild");
const {Channel} = await import("../channel");
const {Favorites} = await import("../favorites");
const {Specialuser} = await import("./utils.js");

const quota = () => new DOMException("The quota has been exceeded.", "QuotaExceededError");

function makeUser() {
	const json = {
		serverurls: {
			api: "https://proxy-save.test/api",
			cdn: "https://proxy-save.test/cdn",
			gateway: "wss://proxy-save.test/gateway",
			wellknown: "https://proxy-save.test",
		},
		email: "proxy-save@example.test",
		token: "fixture-token",
	};
	// Stored, as adduser leaves it: a session never runs on an account the store (or the
	// overlay) doesn't hold, and a save no longer stores an account that isn't there.
	localStorage.setItem(
		"userinfos",
		JSON.stringify({
			currentuser: null,
			users: {[json.email + json.serverurls.wellknown]: json},
		}),
	);
	return new Specialuser(json);
}

function storedUser(uid: string) {
	return JSON.parse(localStorage.getItem("userinfos")!).users[uid];
}

const {resetSettingOverlayForTests} = await import("./storage/settingOverlay.js");

// Each test leaves the accounts as it found them: in the store (removed if there were none)
// and in the session overlay a refused write fills.
const stored = localStorage.getItem("userinfos");
afterEach(() => {
	vi.restoreAllMocks();
	delete (Object.prototype as Record<string, unknown>).state;
	delete (Object.prototype as Record<string, unknown>).prevchannel;
	delete (Object.prototype as Record<string, unknown>).nsfwOk;
	delete (Object.prototype as Record<string, unknown>).totalUses;
	delete (Object.prototype.toString as unknown as Record<string, unknown>).state;
	delete (Object.prototype.toString as unknown as Record<string, unknown>).prevchannel;
	delete (Object.prototype.toString as unknown as Record<string, unknown>).nsfwOk;
	delete (Object.prototype.toString as unknown as Record<string, unknown>).totalUses;
	delete (Object as unknown as Record<string, unknown>).state;
	delete (Object as unknown as Record<string, unknown>).prevchannel;
	delete (Object as unknown as Record<string, unknown>).nsfwOk;
	delete (Object as unknown as Record<string, unknown>).totalUses;
	if (stored !== null) localStorage.setItem("userinfos", stored);
	else localStorage.removeItem("userinfos");
	resetSettingOverlayForTests();
});

it("drops a value too big to store, so the account's later saves still land", () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	const user = makeUser();
	const store = user.localuserStore;
	store.kept = {note: "small"};
	const realSetItem = Storage.prototype.setItem;
	vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, key, value) {
		if (this === localStorage && value.includes("OVERSIZED")) throw quota();
		return realSetItem.call(this, key, value);
	});

	const oversized = "OVERSIZED".padEnd(20_000, "x");
	store.kept = {note: oversized};

	// The previous value comes back instead of the one that can't fit...
	expect(user.localuserStore.kept).toEqual({note: "small"});
	// ...so it no longer rides along in every save of this account.
	user.username = "after";
	expect(storedUser(user.uid).username).toBe("after");
});

it("keeps a small value for this session when the store is at its edge", () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	const user = makeUser();
	user.localuserStore.guilds ??= {};
	// Nearly full: the account as it stands still saves, but nothing may grow it.
	const fits = localStorage.getItem("userinfos")!.length;
	const realSetItem = Storage.prototype.setItem;
	vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, key, value) {
		if (this === localStorage && value.length > fits) throw quota();
		return realSetItem.call(this, key, value);
	});

	// A guild's first `perminfo ??= {channels: {}}`: dropping it would hand the guild's next
	// read an undefined, the boot failure this guards against.
	user.localuserStore.guilds["700"] ??= {channels: {}};
	expect(user.localuserStore.guilds["700"]).toEqual({channels: {}});
});

it("doesn't throw out of the save when a value can't be serialised at all", () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	const user = makeUser();
	// JSON.stringify throws on a BigInt: the account's save fails, and sizing the value
	// mustn't throw a second time from inside the set trap.
	expect(() => {
		user.localuserStore.odd = 1n as never;
	}).not.toThrow();
});

it("keeps a value for this session when the store refuses every write", () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	const user = makeUser();
	vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
		throw quota();
	});

	// A full store: nothing fits, so a rollback would only hand the next read an undefined.
	user.localuserStore.guilds ??= {};
	expect(user.localuserStore.guilds).toEqual({});
});

it("a large value kept on a full store is in the session's accounts too, not only in memory", async () => {
	const {readItem} = await import("./storage/settingOverlay.js");
	vi.spyOn(console, "error").mockImplementation(() => {});
	const user = makeUser();
	vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
		throw quota();
	});
	const large = "LARGE".padEnd(20_000, "x");
	user.localuserStore.kept = {note: large};
	expect(user.localuserStore.kept).toEqual({note: large});
	// The session's accounts (what a navigation hands on, and what other readers see) must
	// hold what memory holds, not the copy from before the value was put back.
	const session = JSON.parse(readItem("userinfos")!);
	expect(session.users[user.uid].localuserStore.kept).toEqual({note: large});
});

it("TASK-66: rolling back a refused large array push leaves no sparse hole or bumped length", () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	const user = makeUser();
	user.localuserStore.items = [] as unknown as Record<string, unknown>;
	const realSetItem = Storage.prototype.setItem;
	vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, key, value) {
		if (this === localStorage && value.includes("OVERSIZED")) throw quota();
		return realSetItem.call(this, key, value);
	});

	const items = user.localuserStore.items as unknown as string[];
	items.push("OVERSIZED".padEnd(20_000, "x"));

	expect(items.length).toBe(0);
	expect(0 in items).toBe(false);

	// A subsequent small push still lands normally at index 0.
	items.push("small");
	expect(items.length).toBe(1);
	expect(items[0]).toBe("small");
});

it("TASK-66: a large write kept on a completely full store does not run a third updateLocal pass", async () => {
	const {readItem} = await import("./storage/settingOverlay.js");
	vi.spyOn(console, "error").mockImplementation(() => {});
	vi.spyOn(console, "warn").mockImplementation(() => {});
	const user = makeUser();
	user.tryUpdateLocal();
	const setItemSpy = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
		throw quota();
	});

	const large = "LARGE".padEnd(20_000, "x");
	user.localuserStore.kept = {note: large};

	// Pass 1: tryUpdateLocal (full) + saveFieldsQuietly (partial) = 2 calls; Pass 2: rollback probe = 1 call.
	// No 4th call (previously a 3rd updateLocalQuietly ran solely to restore the overlay).
	expect(setItemSpy).toHaveBeenCalledTimes(3);
	const session = JSON.parse(readItem("userinfos")!);
	expect(session.users[user.uid].localuserStore.kept).toEqual({note: large});
});

it("PR #316(2): rolling back a direct indexed write does not swallow a later unrelated array length write", async () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	const user = makeUser();
	user.localuserStore.items = [] as unknown as Record<string, unknown>;
	const realSetItem = Storage.prototype.setItem;
	vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, key, value) {
		if (this === localStorage && value.includes("OVERSIZED")) throw quota();
		return realSetItem.call(this, key, value);
	});

	const items = user.localuserStore.items as unknown as string[];
	// Direct indexed write (not Array.prototype.push) rolls back index 0 and restores length 0.
	items[0] = "OVERSIZED".padEnd(20_000, "x");
	expect(items.length).toBe(0);

	// After the microtask clears the rollback guard, an explicit length write on the same proxy applies.
	await Promise.resolve();
	items.length = 1;
	expect(items.length).toBe(1);
});

it("proxySave never exposes Object.prototype via __proto__ or lets __proto__ re-prototype the store", () => {
	const user = makeUser();
	const store = user.localuserStore;

	expect(store["__proto__"]).toBeUndefined();
	store["__proto__"] = {polluted: true};
	expect(Object.getPrototypeOf(user.json.localuserStore)).toBe(Object.prototype);
});

it("makeFolder with hostile folder ids cannot pollute Object.prototype or inherited methods", async () => {
	const user = makeUser();
	const lu = Object.assign(Object.create(Localuser.prototype), {
		userinfo: user,
		makeGuildDragable: () => {},
		makeGuildIcon: () => document.createElement("div"),
	}) as InstanceType<typeof Localuser>;
	vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => {
		cb(0);
		return 0;
	});

	for (const id of ["__proto__", "toString", "constructor"] as unknown as number[]) {
		const el = lu.makeFolder({id, name: "evil", guilds: []});
		const iconDiv = el.querySelector(".folder-icon-div") as HTMLDivElement;
		iconDiv.click();
		await Promise.resolve();
	}

	expect(Object.hasOwn(Object.prototype, "state")).toBe(false);
	expect(Object.hasOwn(Object.prototype.toString, "state")).toBe(false);
	expect(Object.hasOwn(Object, "state")).toBe(false);
});

it("Guild.perminfo with hostile guild ids cannot pollute Object.prototype or inherited methods", () => {
	const user = makeUser();
	user.localuserStore.guilds ??= {};
	const lu = Object.assign(Object.create(Localuser.prototype), {
		userinfo: user,
	}) as InstanceType<typeof Localuser>;

	for (const id of ["__proto__", "toString", "constructor"]) {
		const g = Object.assign(Object.create(Guild.prototype), {
			id,
			owner: lu,
		}) as InstanceType<typeof Guild>;
		g.perminfo ??= {channels: {}};
		g.perminfo.prevchannel = "c1";
	}

	expect(Object.hasOwn(Object.prototype, "prevchannel")).toBe(false);
	expect(Object.hasOwn(Object.prototype.toString, "prevchannel")).toBe(false);
	expect(Object.hasOwn(Object, "prevchannel")).toBe(false);
});

it("Channel.perminfo with hostile channel ids cannot pollute Object.prototype or inherited methods", () => {
	const user = makeUser();
	user.localuserStore.guilds = {g1: {channels: {}}};
	const lu = Object.assign(Object.create(Localuser.prototype), {
		userinfo: user,
	}) as InstanceType<typeof Localuser>;
	const g = Object.assign(Object.create(Guild.prototype), {
		id: "g1",
		owner: lu,
	}) as InstanceType<typeof Guild>;

	for (const id of ["__proto__", "toString", "constructor"]) {
		const c = Object.assign(Object.create(Channel.prototype), {
			id,
			owner: g,
		}) as InstanceType<typeof Channel>;
		c.perminfo ??= {};
		c.perminfo.nsfwOk = true;
	}

	expect(Object.hasOwn(Object.prototype, "nsfwOk")).toBe(false);
	expect(Object.hasOwn(Object.prototype.toString, "nsfwOk")).toBe(false);
	expect(Object.hasOwn(Object, "nsfwOk")).toBe(false);
});

it("getUserAudio / setUserAudio ignore inherited prototype keys", () => {
	const user = makeUser();
	const lu = Object.assign(Object.create(Localuser.prototype), {
		userinfo: user,
	}) as InstanceType<typeof Localuser>;

	expect(lu.getUserAudio("toString")).toBe(100);
	expect(lu.getUserAudio("__proto__")).toBe(100);
	lu.setUserAudio("toString", 42);
	lu.setUserAudio("__proto__", 42);
	expect(Object.hasOwn(user.json.localuserStore.userAudio, "toString")).toBe(false);
	expect(Object.getPrototypeOf(user.json.localuserStore.userAudio)).toBe(Object.prototype);
});

it("Favorites frecency and gif writes ignore inherited prototype keys", async () => {
	const gifs: Record<string, unknown> = {};
	const fav = Object.assign(Object.create(Favorites.prototype), {
		emojiFrecency: {},
		sticker_frecency: {},
		emojiReactionFrecency: {},
		guildAndChannelFrecency: {},
		gifs,
		save: vi.fn(async () => {}),
	}) as InstanceType<typeof Favorites>;

	expect(fav.hasGif("toString")).toBe(false);
	for (const id of ["__proto__", "toString", "constructor"]) {
		await fav.addEmoji(id);
		await fav.addStickerFreq(id);
		await fav.addReactEmoji(id);
		await fav.addChannelGuild(id);
		await fav.favoriteGif(id, {src: "https://cdn.test/a.gif", width: 10, height: 10});
	}

	expect(Object.hasOwn(Object.prototype, "totalUses")).toBe(false);
	expect(Object.hasOwn(Object.prototype.toString, "totalUses")).toBe(false);
	expect(Object.hasOwn(Object, "totalUses")).toBe(false);
	expect(Object.getPrototypeOf(gifs)).toBe(Object.prototype);
	expect(Object.hasOwn(gifs, "toString")).toBe(false);
});
