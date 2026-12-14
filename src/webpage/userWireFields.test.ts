import {expect, it, onTestFinished, vi} from "vitest";

// The app's modules import each other in cycles that evaluate correctly only in the entry's
// order (index.ts imports localuser first).
await import("./localuser");
const {User} = await import("./user");

// The @me wire carries fields (nsfw_allowed and friends) that only mainuserjson types and only
// the self user receives. The class never assigns them in a constructor: userupdate's dynamic
// copy is the whole mechanism. These pins guard that mechanism — if the copy ever forwards only
// an explicit key list (one derived from the base userjson, which lacks the key) or normalizes
// null away, the typed reads (channel.ts nsfwPannel/nsfwGated) would silently read undefined
// while the gate stays green.
it("userupdate's dynamic copy lands a wire-only @me field on the instance", () => {
	// No username anywhere in the payload: a username "change" fires nameChange, which walks
	// localuser.guilds — constructor-less fakes don't survive that (the badge pins avoid it too).
	const user = Object.assign(Object.create(User.prototype), {
		id: "u9",
		owner: {info: {api: "http://wire.test/api/v9"}, headers: {}, badges: new Map()},
	}) as InstanceType<typeof User>;

	// Tri-state honesty first: an unattested account's null must not collapse to undefined.
	user.userupdate({id: "u9", nsfw_allowed: null} as never);
	expect(user.nsfw_allowed).toBe(null);

	user.userupdate({id: "u9", nsfw_allowed: true} as never);
	expect(user.nsfw_allowed).toBe(true);
});

it("the constructor path lands wire-only @me fields too", async () => {
	// The pin above drives userupdate directly — blind to a constructor that stops calling
	// it (say, a field-initializer rewrite with an explicit key list). A real construction
	// with dontclone=true takes the production entry.
	const {Localuser} = await import("./localuser");
	const owner = Object.assign(Object.create(Localuser.prototype), {
		info: {api: "http://wire.test/api/v9"},
		headers: {},
		userMap: new Map(),
		guilds: [],
	}) as InstanceType<typeof Localuser>;
	const user = new User({id: "u9", nsfw_allowed: null} as never, owner, true);
	expect(user.nsfw_allowed).toBe(null);

	const bad = new User({id: "u10", nsfw_allowed: "true"} as never, owner, true);
	expect(bad.nsfw_allowed).toBeUndefined();
});

it("userupdate accepts true, false and null for nsfw_allowed and drops other values", () => {
	const user = Object.assign(Object.create(User.prototype), {
		id: "u9",
		owner: {info: {api: "http://wire.test/api/v9"}, headers: {}, badges: new Map()},
	}) as InstanceType<typeof User>;

	user.userupdate({id: "u9", nsfw_allowed: "true"} as never);
	expect(user.nsfw_allowed).toBeUndefined();

	user.userupdate({id: "u9", nsfw_allowed: false} as never);
	expect(user.nsfw_allowed).toBe(false);

	for (const bad of ["false", 1, 0, undefined, {}, []]) {
		user.userupdate({id: "u9", nsfw_allowed: bad} as never);
		expect(user.nsfw_allowed).toBe(false);
	}

	user.userupdate({id: "u9", nsfw_allowed: null} as never);
	expect(user.nsfw_allowed).toBe(null);

	user.userupdate({id: "u9", nsfw_allowed: true} as never);
	expect(user.nsfw_allowed).toBe(true);
});

it("partial userupdate fires no spurious rename or avatar refresh", () => {
	const nameChange = vi.fn();
	const user = Object.assign(Object.create(User.prototype), {
		id: "u_partial",
		username: "alice",
		avatar: "oldhash",
		owner: {info: {api: "http://wire.test/api/v9", cdn: "http://cdn.test"}, headers: {}},
		nameChange,
	}) as InstanceType<typeof User>;
	const setSrcs = vi.fn();
	const pfp = Object.assign(document.createElement("img"), {setSrcs});
	pfp.classList.add("userid:u_partial");
	document.body.append(pfp);
	onTestFinished(() => pfp.remove());

	user.userupdate({id: "u_partial", status: "dnd"} as never);
	user.userupdate({id: "u_partial", username: "alice", avatar: "oldhash"} as never);
	user.userupdate({id: "u_partial", username: 123, avatar: 456} as never);

	expect(nameChange).not.toHaveBeenCalled();
	expect(setSrcs).not.toHaveBeenCalled();
	expect(user.status).toBe("dnd");
	expect(user.username).toBe("alice");
	expect(user.avatar).toBe("oldhash");

	// Positive control: real username and avatar changes fire both hooks.
	user.userupdate({id: "u_partial", username: "bob", avatar: "newhash"} as never);
	expect(nameChange).toHaveBeenCalledTimes(1);
	expect(setSrcs).toHaveBeenCalledTimes(1);
});

it("userupdate clears webhook: null to undefined and ignores non-object webhook values", () => {
	const user = Object.assign(Object.create(User.prototype), {
		id: "u_webhook",
		owner: {info: {api: "http://wire.test/api/v9"}, headers: {}},
	}) as InstanceType<typeof User>;

	user.userupdate({id: "u_webhook", webhook: {id: "w1", name: "Hook"}} as never);
	expect(user.webhook).toEqual({id: "w1", name: "Hook"});

	for (const bad of ["bad", 42, true, ["w1"]]) {
		user.userupdate({id: "u_webhook", webhook: bad} as never);
		expect(user.webhook).toEqual({id: "w1", name: "Hook"});
	}

	user.userupdate({id: "u_webhook", webhook: null} as never);
	expect(user.webhook).toBeUndefined();
});

it("userupdate validates theme_colors tuples and accepts null", () => {
	const user = Object.assign(Object.create(User.prototype), {
		id: "u_theme",
		theme_colors: null,
		owner: {info: {api: "http://wire.test/api/v9"}, headers: {}},
	}) as InstanceType<typeof User>;

	user.userupdate({id: "u_theme", theme_colors: [0x112233, 0x445566]} as never);
	expect(user.theme_colors).toEqual([0x112233, 0x445566]);

	// Longer numeric arrays keep the first two entries.
	user.userupdate({id: "u_theme", theme_colors: [0x010203, 0x040506, 0x070809]} as never);
	expect(user.theme_colors).toEqual([0x010203, 0x040506]);

	for (const bad of [
		"red",
		123,
		{},
		[],
		[0x112233],
		["1", 2],
		[1, null],
		[Number.NaN, 0],
		[0, Number.POSITIVE_INFINITY],
		[Number.NEGATIVE_INFINITY, 1],
	]) {
		user.userupdate({id: "u_theme", theme_colors: bad} as never);
		expect(user.theme_colors).toEqual([0x010203, 0x040506]);
	}

	user.userupdate({id: "u_theme", theme_colors: null} as never);
	expect(user.theme_colors).toBeNull();
});

it("userupdate normalizes pronouns and banner null to undefined and drops wrong types", () => {
	const user = Object.assign(Object.create(User.prototype), {
		id: "u_pb",
		owner: {info: {api: "http://wire.test/api/v9"}, headers: {}},
	}) as InstanceType<typeof User>;

	user.userupdate({id: "u_pb", pronouns: "they/them", banner: "banner_hash"} as never);
	expect(user.pronouns).toBe("they/them");
	expect(user.banner).toBe("banner_hash");

	user.userupdate({id: "u_pb", pronouns: 123, banner: {toString: 0}} as never);
	expect(user.pronouns).toBe("they/them");
	expect(user.banner).toBe("banner_hash");

	user.userupdate({id: "u_pb", pronouns: null, banner: null} as never);
	expect(user.pronouns).toBeUndefined();
	expect(user.banner).toBeUndefined();
});
