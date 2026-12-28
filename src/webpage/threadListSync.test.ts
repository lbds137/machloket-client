import {afterEach, describe, expect, it, vi} from "vitest";

// The app's modules import each other in cycles that evaluate correctly only in the entry's
// order (index.ts imports localuser first).
const {Localuser} = await import("./localuser");
const {Channel} = await import("./channel");
const {Direct} = await import("./direct");
const {Guild} = await import("./guild");
const {I18n} = await import("./i18n");
await I18n.done;

afterEach(() => {
	vi.restoreAllMocks();
	document.body.replaceChildren();
});

function threadJson(id: string, parentId: string, overrides: Record<string, unknown> = {}) {
	return {
		id,
		name: `thread-${id}`,
		type: 11,
		guild_id: "g1",
		parent_id: parentId,
		owner_id: "u1",
		thread_metadata: {
			archived: false,
			auto_archive_duration: 1440,
			archive_timestamp: "2026-12-27T00:00:00.000Z",
			locked: false,
		},
		...overrides,
	};
}

function membership(id: string, userId = "me") {
	return {
		id,
		user_id: userId,
		join_timestamp: "2026-12-27T00:00:00.000Z",
		flags: 0,
		muted: false,
	};
}

function makeGuildSession(opts: {initialized?: boolean} = {}) {
	const redrawChannelList = vi.fn();
	const loadChannel = vi.fn(async () => {});
	const lu = Object.assign(Object.create(Localuser.prototype), {
		initialized: opts.initialized ?? true,
		user: {id: "me"},
		info: {api: "http://thread-sync.test/api/v9"},
		channelids: new Map(),
		guildids: new Map(),
		messages: new Map(),
		userinfo: {localuserStore: {guilds: {g1: {channels: {}}}}},
		unknownRead: new Map(),
		takeKeptFiles: () => undefined,
		getMember: vi.fn(async () => ({name: "Ann"})),
		unreads: () => {},
		generateFavicon: () => {},
		refreshInboxBadge: () => {},
		refreshInboxMenu: () => {},
	}) as InstanceType<typeof Localuser>;

	const guild = Object.assign(Object.create(Guild.prototype), {
		id: "g1",
		owner: lu,
		headers: {},
		channels: [],
		headchannels: [],
		sortchannels: () => {},
		redrawChannelList,
		loadChannel,
	}) as InstanceType<typeof Guild>;
	lu.guildids.set("g1", guild);
	lu.lookingguild = guild;

	const addParent = (id: string, type = 0, name = id, parentId?: string) => {
		const ch = new Channel(
			{
				id,
				type,
				guild_id: "g1",
				name,
				...(parentId ? {parent_id: parentId} : {}),
			} as never,
			guild,
		);
		lu.channelids.set(id, ch);
		guild.channels.push(ch);
		if (!ch.resolveparent(guild)) guild.headchannels.push(ch);
		return ch;
	};

	// Simulates how GUILD_CREATE attaches initial threads (channelids + parent.children, not guild.channels).
	const addBootThread = (json: ReturnType<typeof threadJson>) => {
		const ch = new Channel(json as never, guild);
		lu.channelids.set(ch.id, ch);
		ch.resolveparent(guild);
		return ch;
	};

	const send = (t: string, d: unknown) => lu.handleEvent({op: 0, t, d} as never);

	return {lu, guild, redrawChannelList, loadChannel, addParent, addBootThread, send};
}

describe("THREAD_LIST_SYNC gateway event", () => {
	it("drops unarchived threads absent from threads under channel_ids, keeps archived and other-channel threads, and creates/updates synced threads with memberships", async () => {
		const {lu, guild, redrawChannelList, addParent, addBootThread, send} = makeGuildSession();
		const c1 = addParent("c1", 0, "general");
		const c2 = addParent("c2", 0, "random");

		const tGoneBoot = addBootThread(threadJson("t-gone-boot", "c1"));
		const tGoneLive = guild.createChannelpac(threadJson("t-gone-live", "c1") as never);
		const tStay = guild.createChannelpac(threadJson("t-stay", "c1", {name: "old-name"}) as never);
		const tArch = addBootThread(
			threadJson("t-arch", "c1", {
				thread_metadata: {
					archived: true,
					auto_archive_duration: 1440,
					archive_timestamp: "2026-12-26T00:00:00.000Z",
					locked: false,
				},
			}),
		);
		const tOther = addBootThread(threadJson("t-other", "c2"));
		guild.prevchannel = tGoneLive;
		redrawChannelList.mockClear();

		await send("THREAD_LIST_SYNC", {
			guild_id: "g1",
			channel_ids: ["c1"],
			threads: [
				threadJson("t-stay", "c1", {name: "renamed"}),
				threadJson("t-new", "c1", {name: "brand-new"}),
			],
			members: [membership("t-new")],
		});

		expect(lu.channelids.has(tGoneBoot.id)).toBe(false);
		expect(lu.channelids.has(tGoneLive.id)).toBe(false);
		expect(guild.channels.includes(tGoneLive)).toBe(false);
		expect(c1.children.includes(tGoneBoot)).toBe(false);
		expect(c1.children.includes(tGoneLive)).toBe(false);
		expect(guild.prevchannel).toBeUndefined();

		// Archived thread under c1 and active thread under c2 (not in channel_ids) survive.
		expect(lu.channelids.get("t-arch")).toBe(tArch);
		expect(c1.children.includes(tArch)).toBe(true);
		expect(lu.channelids.get("t-other")).toBe(tOther);
		expect(c2.children.includes(tOther)).toBe(true);

		// Existing thread updated in place without duplication.
		expect(lu.channelids.get("t-stay")).toBe(tStay);
		expect(tStay.name).toBe("renamed");
		expect(c1.children.filter((c) => c.id === "t-stay")).toHaveLength(1);

		// New thread created under c1 with user's membership applied.
		const tNew = lu.channelids.get("t-new");
		expect(tNew).toBeDefined();
		expect(tNew?.parent).toBe(c1);
		expect(c1.children.includes(tNew!)).toBe(true);
		expect(tNew?.member).toEqual(membership("t-new"));
		expect(tNew?.threadVis()).toBe(true);
		expect(redrawChannelList).toHaveBeenCalledOnce();
	});

	it("works without a preceding CHANNEL_UPDATE and lets a revoked thread reappear when re-synced", async () => {
		const {lu, addParent, send} = makeGuildSession();
		const forum = addParent("f1", 15, "forum");
		const postsChanged = vi.fn();
		forum.postsChanged = postsChanged;

		// Role change grants MANAGE_THREADS on already-visible forum: only THREAD_LIST_SYNC arrives.
		await send("THREAD_LIST_SYNC", {
			guild_id: "g1",
			channel_ids: ["f1"],
			threads: [threadJson("t-priv", "f1", {type: 12, name: "private-post"})],
			members: [],
		});
		expect(lu.channelids.get("t-priv")?.name).toBe("private-post");
		expect(forum.children.map((c) => c.id)).toEqual(["t-priv"]);
		expect(postsChanged).toHaveBeenCalledTimes(1);

		// Role revoked: THREAD_LIST_SYNC omits t-priv, dropping it without marking it permanently deleted.
		await send("THREAD_LIST_SYNC", {
			guild_id: "g1",
			channel_ids: ["f1"],
			threads: [],
			members: [],
		});
		expect(lu.channelids.has("t-priv")).toBe(false);
		expect(forum.children).toHaveLength(0);
		expect(forum.wasDeleted("t-priv")).toBe(false);
		expect(postsChanged).toHaveBeenCalledTimes(2);

		// Role granted again: t-priv reappears cleanly.
		await send("THREAD_LIST_SYNC", {
			guild_id: "g1",
			channel_ids: ["f1"],
			threads: [threadJson("t-priv", "f1", {type: 12, name: "private-post-2"})],
			members: [],
		});
		expect(lu.channelids.get("t-priv")?.name).toBe("private-post-2");
		expect(forum.children.map((c) => c.id)).toEqual(["t-priv"]);
		expect(postsChanged).toHaveBeenCalledTimes(3);
	});

	it("applies own membership from members, clears stale membership when absent, and ignores other users", async () => {
		const {guild, addParent, send} = makeGuildSession();
		addParent("c1", 0, "general");
		const t1 = guild.createChannelpac(threadJson("t1", "c1", {member: membership("t1")}) as never);
		const t2 = guild.createChannelpac(threadJson("t2", "c1") as never);

		await send("THREAD_LIST_SYNC", {
			guild_id: "g1",
			channel_ids: ["c1"],
			threads: [threadJson("t1", "c1"), threadJson("t2", "c1")],
			members: [membership("t1", "someone-else"), membership("t2", "me")],
		});

		expect(t1.member).toBeUndefined();
		expect(t2.member).toEqual(membership("t2", "me"));
		expect(t2.threadVis()).toBe(true);
	});

	it("handles a follow-up THREAD_CREATE for an already-synced thread without duplicating it", async () => {
		const {lu, guild, redrawChannelList, addParent, send} = makeGuildSession();
		const c1 = addParent("c1", 0, "general");

		await send("THREAD_LIST_SYNC", {
			guild_id: "g1",
			channel_ids: ["c1"],
			threads: [threadJson("t1", "c1", {name: "from-sync"})],
			members: [],
		});
		const synced = lu.channelids.get("t1")!;
		expect(synced.member).toBeUndefined();
		redrawChannelList.mockClear();

		await send(
			"THREAD_CREATE",
			threadJson("t1", "c1", {
				name: "from-create",
				member: membership("t1", "me"),
			}),
		);

		expect(lu.channelids.get("t1")).toBe(synced);
		expect(synced.name).toBe("from-create");
		expect(synced.member).toEqual(membership("t1", "me"));
		expect(c1.children.filter((c) => c.id === "t1")).toHaveLength(1);
		expect(guild.channels.filter((c) => c.id === "t1")).toHaveLength(1);
		expect(redrawChannelList).toHaveBeenCalledOnce();
	});

	it("navigates away when the currently focused thread is dropped by THREAD_LIST_SYNC", async () => {
		const {lu, loadChannel, addParent, addBootThread, send} = makeGuildSession();
		addParent("c1", 0, "general");
		const tFocused = addBootThread(threadJson("t-focused", "c1"));
		lu.channelfocus = tFocused;

		await send("THREAD_LIST_SYNC", {
			guild_id: "g1",
			channel_ids: ["c1"],
			threads: [],
			members: [],
		});

		expect(lu.channelids.has("t-focused")).toBe(false);
		expect(loadChannel).toHaveBeenCalledOnce();
	});

	it("never drops non-thread child channels, respects empty channel_ids, and ignores pre-init or unknown guild", async () => {
		const {lu, guild, addParent, addBootThread, send} = makeGuildSession();
		const cat = addParent("cat1", 4, "Category");
		const textChild = addParent("c1", 0, "text", "cat1");
		const tActive = addBootThread(threadJson("t1", "c1"));

		// Empty channel_ids: nothing dropped.
		await send("THREAD_LIST_SYNC", {
			guild_id: "g1",
			channel_ids: [],
			threads: [],
			members: [],
		});
		expect(lu.channelids.get("t1")).toBe(tActive);

		// Syncing a category id never drops its non-thread child channels.
		await send("THREAD_LIST_SYNC", {
			guild_id: "g1",
			channel_ids: ["cat1"],
			threads: [],
			members: [],
		});
		expect(lu.channelids.get("c1")).toBe(textChild);
		expect(cat.children.includes(textChild)).toBe(true);

		// Unknown guild ignored.
		await send("THREAD_LIST_SYNC", {
			guild_id: "unknown-guild",
			channel_ids: ["c1"],
			threads: [],
			members: [],
		});
		expect(lu.channelids.get("t1")).toBe(tActive);

		// Pre-init ignored.
		lu.initialized = false;
		await send("THREAD_LIST_SYNC", {
			guild_id: "g1",
			channel_ids: ["c1"],
			threads: [],
			members: [],
		});
		expect(lu.channelids.get("t1")).toBe(tActive);
		expect(guild.channels.includes(textChild)).toBe(true);
	});

	it("syncs all guild channels when channel_ids is omitted", async () => {
		const {lu, addParent, addBootThread, send} = makeGuildSession();
		const c1 = addParent("c1", 0, "one");
		const c2 = addParent("c2", 0, "two");
		addBootThread(threadJson("t1", "c1"));
		addBootThread(threadJson("t2", "c2"));
		const tArch = addBootThread(
			threadJson("t-arch", "c2", {
				thread_metadata: {
					archived: true,
					auto_archive_duration: 1440,
					archive_timestamp: "2026-12-26T00:00:00.000Z",
					locked: false,
				},
			}),
		);

		await send("THREAD_LIST_SYNC", {
			guild_id: "g1",
			threads: [threadJson("t3", "c1")],
			members: [],
		});

		expect(lu.channelids.has("t1")).toBe(false);
		expect(lu.channelids.has("t2")).toBe(false);
		expect(lu.channelids.get("t-arch")).toBe(tArch);
		expect(lu.channelids.get("t3")?.parent).toBe(c1);
		expect(c2.children).toEqual([tArch]);
	});

	it("handles threads without guild_id, member-only updates for archived threads, unknown parents, and tombstoned forum posts", async () => {
		const {lu, guild, addParent, addBootThread, send} = makeGuildSession();
		const forum = addParent("f1", 15, "forum");
		const tArch = addBootThread(
			threadJson("t-arch", "f1", {
				thread_metadata: {
					archived: true,
					auto_archive_duration: 1440,
					archive_timestamp: "2026-12-26T00:00:00.000Z",
					locked: false,
				},
			}),
		);
		// Tombstone a deleted post via THREAD_DELETE.
		await send("THREAD_DELETE", {id: "t-dead", guild_id: "g1", parent_id: "f1", type: 11});
		expect(forum.wasDeleted("t-dead")).toBe(true);

		const noGuildThread = {...threadJson("t-noguild", "f1", {name: "no-guild"})};
		delete (noGuildThread as {guild_id?: string}).guild_id;

		await send("THREAD_LIST_SYNC", {
			guild_id: "g1",
			channel_ids: ["f1"],
			threads: [
				noGuildThread,
				threadJson("t-orphan", "missing-parent", {name: "orphan"}),
				threadJson("t-dead", "f1", {name: "resurrected"}),
			],
			members: [membership("t-arch", "me")],
		});

		// Thread without guild_id falls back to the event's guild_id.
		const noGuild = lu.channelids.get("t-noguild");
		expect(noGuild?.guild).toBe(guild);
		expect(noGuild?.parent).toBe(forum);

		// Member-only update applies to an already-known archived thread not in `threads`.
		expect(tArch.member).toEqual(membership("t-arch", "me"));

		// Thread whose parent is unknown is stored on the guild, never promoted to headchannels.
		const orphan = lu.channelids.get("t-orphan");
		expect(orphan).toBeDefined();
		expect(orphan?.parent).toBeUndefined();
		expect(guild.headchannels.includes(orphan!)).toBe(false);

		// Tombstoned forum post is not re-created.
		expect(lu.channelids.has("t-dead")).toBe(false);
	});

	it("removes a known thread from channelids, guild.channels, and parent.children on THREAD_DELETE", async () => {
		const {lu, guild, addParent, send} = makeGuildSession();
		const forum = addParent("f1", 15, "forum");
		const thread = guild.createChannelpac(
			threadJson("t-del", "f1", {newly_created: true}) as never,
		);
		guild.prevchannel = thread;

		expect(lu.channelids.get("t-del")).toBe(thread);
		expect(guild.channels).toContain(thread);
		expect(forum.children).toContain(thread);

		await send("THREAD_DELETE", {id: "t-del", guild_id: "g1", parent_id: "f1", type: 11});

		expect(lu.channelids.has("t-del")).toBe(false);
		expect(guild.channels).not.toContain(thread);
		expect(forum.children).not.toContain(thread);
		expect(guild.prevchannel).toBeUndefined();
		expect(forum.wasDeleted("t-del")).toBe(true);
	});

	it("does not bump forum archiveLosses for threads newly introduced by THREAD_LIST_SYNC", async () => {
		const {guild, addParent, send} = makeGuildSession();
		const forum = addParent("f1", 15, "forum");
		const archivedPostLeft = vi.spyOn(forum, "archivedPostLeft");

		await send("THREAD_LIST_SYNC", {
			guild_id: "g1",
			channel_ids: ["f1"],
			threads: [threadJson("t-sync-post", "f1")],
			members: [],
		});

		expect(guild.localuser.channelids.has("t-sync-post")).toBe(true);
		expect(archivedPostLeft).not.toHaveBeenCalled();
	});

	it("preserves Direct headchannels === channels alias across detachChannels / delChannel", () => {
		const {lu} = makeGuildSession();
		const dm1 = {id: "100001", type: 1, recipients: []};
		const dm2 = {id: "100002", type: 1, recipients: []};
		const direct = Object.assign(Object.create(Direct.prototype), {
			id: "@me",
			owner: lu,
			headers: {},
			channels: [],
			headchannels: [],
			sortchannels: () => {},
		}) as InstanceType<typeof Direct>;
		direct.headchannels = direct.channels;

		const c1 = direct.createChannelpac(dm1);
		expect(direct.headchannels).toBe(direct.channels);
		expect(direct.headchannels).toEqual([c1]);

		direct.delChannel(dm1 as never);
		expect(direct.headchannels).toBe(direct.channels);
		expect(direct.headchannels).toEqual([]);

		const c2 = direct.createChannelpac(dm2);
		expect(direct.channels).toEqual([c2]);
		expect(direct.headchannels).toEqual([c2]);
	});
});
