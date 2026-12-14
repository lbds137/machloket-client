import {afterEach, expect, it, vi} from "vitest";

// The app's modules import each other in cycles that evaluate correctly only in the entry's
// order (index.ts imports localuser first).
await import("./localuser");
const {Channel} = await import("./channel");
const {Member} = await import("./member");

afterEach(() => {
	vi.restoreAllMocks();
});

/** A channel with only what updateChannel reads: the previous position is set, as after a
 * READY payload. */
function updatableChannel() {
	return Object.assign(Object.create(Channel.prototype), {
		id: "c1",
		guild_id: "g1",
		name: "general",
		position: 3,
		permission_overwrites: new Map(),
		permission_overwritesar: [],
		messages: new Map(),
		idToNext: new Map(),
		boxMap: new Map(),
		nameSpan: {deref: () => undefined},
		// `localuser` and `guild` are getters on the prototype: they read through the owner.
		owner: {localuser: {channelids: new Map()}, guild: {roleids: new Map()}},
		renderIcon: () => {},
		slowmode: () => {},
		refreshComposerLock: () => {},
		fireEvents: () => {},
	}) as InstanceType<typeof Channel>;
}

it("a CHANNEL_UPDATE's position moves the channel", () => {
	const channel = updatableChannel();

	channel.updateChannel({type: 0, name: "general", position: 9} as never);

	expect(channel.position).toBe(9);
});

it("a partial PublicChannel CHANNEL_UPDATE preserves omitted fields and normalizes null name", () => {
	const channel = updatableChannel();
	channel.topic = "rules";
	channel.nsfw = true;
	channel.rate_limit_per_user = 10;
	const existingOverwrites = new Map([["r1", {allow: "0", deny: "1024"}]]);
	channel.permission_overwrites = existingOverwrites as never;

	channel.updateChannel({id: "c1", type: 0, name: null} as never);

	expect(channel.guild_id).toBe("g1");
	expect(channel.name).toBe("");
	expect(channel.position).toBe(3);
	expect(channel.topic).toBe("rules");
	expect(channel.nsfw).toBe(true);
	expect(channel.rate_limit_per_user).toBe(10);
	expect(channel.permission_overwrites.has("r1")).toBe(true);
});

it("readStateInfo normalizes null last_message_id to '0'", () => {
	const channel = updatableChannel();

	channel.readStateInfo({
		id: "c1",
		channel_id: "c1",
		last_message_id: null,
		last_pin_timestamp: null,
		mention_count: 0,
	} as never);

	expect(channel.lastreadmessageid).toBe("0");
});

it("makeUserBox tolerates null member accent_color without unhandled rejection", async () => {
	const unhandled = vi.fn((e: PromiseRejectionEvent) => e.preventDefault());
	window.addEventListener("unhandledrejection", unhandled);
	try {
		const channel = updatableChannel();
		vi.spyOn(Member, "resolveMember").mockResolvedValue({
			accent_color: null,
			name: "bob",
			subName: () => {},
		} as never);
		const user = {
			id: "u1",
			name: "bob",
			accent_color: null,
			buildpfp: () => document.createElement("div"),
			subName: () => {},
		} as never;
		const container = document.createElement("div");

		await channel.makeUserBox(user, container);
		await new Promise((r) => setTimeout(r, 0));

		expect(unhandled).not.toHaveBeenCalled();
	} finally {
		window.removeEventListener("unhandledrejection", unhandled);
	}
});
