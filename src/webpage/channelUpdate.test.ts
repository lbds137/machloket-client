import {afterEach, expect, it, vi} from "vitest";

// The app's modules import each other in cycles that evaluate correctly only in the entry's
// order (index.ts imports localuser first).
await import("./localuser");
const {Channel} = await import("./channel");
const {Member} = await import("./member");
const {Message} = await import("./message");
const {User} = await import("./user");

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

it("updateVoiceUsers renders valid voice members when one lookup rejects, with no unhandled rejection (PR #279 pre-commit(1))", async () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	const unhandled = vi.fn((e: PromiseRejectionEvent) => e.preventDefault());
	window.addEventListener("unhandledrejection", unhandled);
	try {
		const voiceUsers = document.createElement("div");
		const channel = updatableChannel();
		Object.assign(channel, {
			voiceUsers: new WeakRef(voiceUsers),
			voiceTray: new Map(),
			voice: {
				userids: new Map([
					["u-bad-user", {muted: false}],
					["u-good", {muted: false}],
					["u-bad-member", {muted: false}],
				]),
			},
			boxChange: () => {},
		});
		const goodUser = {
			id: "u-good",
			buildpfp: () => document.createElement("img"),
			bind: () => {},
		};
		const goodMember = {
			id: "u-good",
			name: "Alice",
			user: goodUser,
			guild: channel.guild,
			subName: () => {},
		};
		vi.spyOn(User, "resolve").mockImplementation(async (id) => {
			if (id === "u-bad-user") throw new Error("user lookup failed");
			if (id === "u-good") return goodUser as never;
			return {id: "u-bad-member"} as never;
		});
		vi.spyOn(Member, "resolveMember").mockImplementation(async (user) => {
			if (user.id === "u-bad-member") throw new Error("member lookup failed");
			return goodMember as never;
		});

		await channel.updateVoiceUsers();
		await new Promise((r) => setTimeout(r, 0));

		expect(voiceUsers.querySelectorAll(".voiceuser")).toHaveLength(1);
		expect(voiceUsers.textContent).toContain("Alice");
		expect(unhandled).not.toHaveBeenCalled();
	} finally {
		window.removeEventListener("unhandledrejection", unhandled);
	}
});

it("messageCreate normalizes numeric nonces to strings and skips null nonces (PR #317(4))", async () => {
	vi.useFakeTimers();
	try {
		const me = {id: "me", username: "Me"};
		const channel = Object.assign(Object.create(Channel.prototype), {
			id: "c1",
			guild_id: "g1",
			messages: new Map(),
			nonces: new Set<string>(),
			idToNext: new Map(),
			idToPrev: new Map(),
			typingmap: new Map(),
			infinite: {snapBottom: () => () => {}, atBottom: () => false},
			lastmessageid: "100",
			owner: {
				id: "g1",
				properties: {name: "Guild"},
				roleids: new Map(),
				unreads: () => {},
				localuser: {
					user: me,
					userMap: new Map([["me", me]]),
					guilds: [],
					channelfocus: undefined,
					lookingguild: undefined,
				},
			},
			hasPermission: () => true,
			isChatViewActive: () => false,
			unreads: () => {},
			slowmode: () => {},
			fireEvents: () => {},
			notify: () => {},
			rendertyping: () => {},
			setLastMessageId(id: string) {
				this.lastmessageid = id;
			},
		}) as InstanceType<typeof Channel>;
		vi.spyOn(Member, "resolveMember").mockResolvedValue(undefined);
		const created: InstanceType<typeof Message>[] = [];
		const origGiveData = Message.prototype.giveData;
		vi.spyOn(Message.prototype, "giveData").mockImplementation(function (
			this: InstanceType<typeof Message>,
			data,
		) {
			created.push(this);
			return origGiveData.call(this, data);
		});

		const base = {
			channel_id: "c1",
			author: {id: "u1", username: "Alice", discriminator: "0001"},
			content: "hi",
			timestamp: "2026-12-20T00:00:00.000Z",
			tts: false,
			mention_everyone: false,
			mentions: [],
			mention_roles: [],
			attachments: [],
			embeds: [],
			pinned: false,
			type: 0,
		};

		await channel.messageCreate({
			op: 0,
			t: "MESSAGE_CREATE",
			s: 1,
			d: {...base, id: "101", nonce: 123456},
		} as never);
		await channel.messageCreate({
			op: 0,
			t: "MESSAGE_CREATE",
			s: 2,
			d: {...base, id: "102", nonce: 0},
		} as never);
		await channel.messageCreate({
			op: 0,
			t: "MESSAGE_CREATE",
			s: 3,
			d: {...base, id: "103", nonce: null},
		} as never);

		expect([...channel.nonces]).toEqual(["123456", "0"]);
		expect(created.map((m) => m.nonce)).toEqual(["123456", "0", ""]);
	} finally {
		vi.useRealTimers();
	}
});

it("the composer's lock is worked out from what the update brings, in an open thread too", () => {
	const channel = updatableChannel();
	channel.nsfw = true;
	const seen: unknown[] = [];
	const see = (who: string) => () => {
		seen.push([who, channel.permission_overwrites.has("r1"), channel.nsfw]);
	};
	const thread = {
		isThread: () => true,
		parent: channel,
		slowmode: () => {},
		refreshComposerLock: see("thread"),
	};
	const localuser = {...channel.owner.localuser, channelfocus: thread};
	const owner = {...channel.owner, localuser, roleids: new Map([["r1", {}]])};
	Object.assign(channel, {
		croleUpdate: () => {},
		owner,
		refreshComposerLock: see("channel"),
	});

	channel.updateChannel({
		type: 0,
		nsfw: false,
		permission_overwrites: [{id: "r1", type: 0, allow: "0", deny: "2048"}],
	} as never);

	expect(seen).toEqual([
		["channel", true, false],
		["thread", true, false],
	]);
});
