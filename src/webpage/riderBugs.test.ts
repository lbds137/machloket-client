import {afterEach, describe, expect, it, vi} from "vitest";

// The app's modules import each other in cycles that evaluate correctly only in the entry's
// order (index.ts imports localuser first).
await import("./localuser");
const {Channel} = await import("./channel");
const {Guild, stickerTagEmoji} = await import("./guild");
const {Localuser} = await import("./localuser");
const {User} = await import("./user");
const {sameApi} = await import("./utils/instanceMatch");
const {Emoji} = await import("./emoji");
const {slashCommandQuery} = await import("./slashQuery");

afterEach(() => {
	vi.restoreAllMocks();
	document.body.innerHTML = "";
});

const TEST_SERVER_URLS = {
	api: "https://api.test/api/v9",
	cdn: "https://cdn.test",
	gateway: "wss://api.test",
	wellknown: "https://api.test",
};

function setupReadyStub(extra: Record<string, unknown> = {}) {
	document.body.innerHTML = `<button><span id="mic"></span></button>`;
	return Object.assign(Object.create(Localuser.prototype), {
		presences: new Map(),
		channelids: new Map(),
		inrelation: new Set(),
		userMap: new Map(),
		userNotFoundMap: new Map(),
		guilds: [],
		guildids: new Map(),
		headers: {},
		serverurls: TEST_SERVER_URLS,
		info: TEST_SERVER_URLS,
		userinfo: {
			uid: "u-me",
			email: "me@test",
			serverurls: TEST_SERVER_URLS,
			localuserStore: {guilds: {}, channels: {}},
		},
		pingEndpoint: vi.fn(),
		refreshGifProviders: vi.fn(),
		refreshInstanceConfig: vi.fn(),
		clearChannelFocus: vi.fn(),
		keepWaitingFiles: vi.fn(),
		revokeChannelFakeUrls: vi.fn(),
		clearPendingUrlGuild: vi.fn(),
		mdBox: vi.fn(),
		updateMic: vi.fn(),
		applySavedStatus: vi.fn(),
		isFeatureEnabled: () => false,
		swapped: true,
		...extra,
	}) as InstanceType<typeof Localuser>;
}

describe("sameApi URL normalization (TASK-61e)", () => {
	it("treats uppercase host and explicit default ports as the same API URL", () => {
		expect(sameApi("https://API.Example.TEST:443/api/v9/", "https://api.example.test/api/v9")).toBe(
			true,
		);
		expect(sameApi("http://EXAMPLE.TEST:80/api/v9", "http://example.test/api/v9/")).toBe(true);
		expect(sameApi("https://api.example.test:8443/api/v9", "https://api.example.test/api/v9")).toBe(
			false,
		);
	});
});

describe("redrawChannelList preserves scrollTop (TASK-65)", () => {
	it("keeps #channels scrollTop across redrawChannelList", () => {
		const scroller = document.createElement("div");
		scroller.id = "channels";
		scroller.style.height = "50px";
		scroller.style.overflow = "auto";
		const fill = () => {
			const wrap = document.createElement("div");
			wrap.style.height = "400px";
			return wrap;
		};
		scroller.append(fill());
		document.body.append(scroller);
		scroller.scrollTop = 120;
		expect(scroller.scrollTop).toBe(120);

		const localuser = {} as InstanceType<typeof Localuser>;
		const guild = Object.assign(Object.create(Guild.prototype), {
			owner: localuser,
			buildChannelList: () => fill(),
		}) as InstanceType<typeof Guild>;
		localuser.lookingguild = guild;

		guild.redrawChannelList();
		expect(scroller.scrollTop).toBe(120);
	});
});

describe("markAsRead includes threads in ack-bulk (TASK-65)", () => {
	it("acks unread child threads alongside guild.channels", () => {
		const fetchSpy = vi
			.spyOn(globalThis, "fetch")
			.mockResolvedValue(new Response(null, {status: 204}));
		const thread = {
			id: "t1",
			hasunreads: true,
			trueLastMessageid: "900",
			lastreadmessageid: "100",
			myhtml: document.createElement("div"),
			children: [],
		};
		thread.myhtml.classList.add("cunread");
		const parent = {
			id: "c1",
			hasunreads: false,
			trueLastMessageid: "500",
			lastreadmessageid: "500",
			myhtml: document.createElement("div"),
			children: [thread],
		};
		const guild = Object.assign(Object.create(Guild.prototype), {
			id: "g1",
			channels: [parent],
			owner: {info: {api: "https://api.test/api/v9"}},
			headers: {},
			unreads: vi.fn(),
		}) as InstanceType<typeof Guild>;

		guild.markAsRead();

		expect(thread.lastreadmessageid).toBe("900");
		expect(thread.myhtml.classList.contains("cunread")).toBe(false);
		expect(fetchSpy).toHaveBeenCalledTimes(1);
		const body = JSON.parse(String(fetchSpy.mock.calls[0][1]?.body)) as {
			read_states: {channel_id: string; message_id: string}[];
		};
		expect(body.read_states).toEqual([{channel_id: "t1", message_id: "900", read_state_type: 0}]);
	});
});

describe("PRESENCE_UPDATE and READY_SUPPLEMENTAL refresh Friends list, READY clears presences (TASK-65)", () => {
	it("calls relationshipsUpdate when a related user's presence updates", async () => {
		const relationshipsUpdate = vi.fn();
		const user = Object.assign(Object.create(Localuser.prototype), {
			presences: new Map(),
			inrelation: new Set(),
			userMap: new Map(),
			guilds: [],
			serverurls: TEST_SERVER_URLS,
			userinfo: {uid: "u-me", email: "me@test", serverurls: TEST_SERVER_URLS},
			generateFavicon: vi.fn(),
			relationshipsUpdate,
			user: {id: "u-me"},
		}) as InstanceType<typeof Localuser>;
		const friend = new User(
			{id: "u-friend", username: "friend", discriminator: "0001"} as never,
			user,
		);
		user.inrelation.add(friend);

		await user.handleEvent(
			{
				op: 0,
				t: "PRESENCE_UPDATE",
				d: {user: {id: "u-friend"}, status: "online"},
			} as never,
			{} as WebSocket,
		);

		expect(relationshipsUpdate).toHaveBeenCalledTimes(1);
	});

	it("calls relationshipsUpdate once after READY_SUPPLEMENTAL updates friend presences", async () => {
		const relationshipsUpdate = vi.fn();
		const user = Object.assign(Object.create(Localuser.prototype), {
			presences: new Map(),
			inrelation: new Set(),
			userMap: new Map(),
			guilds: [],
			serverurls: TEST_SERVER_URLS,
			userinfo: {uid: "u-me", email: "me@test", serverurls: TEST_SERVER_URLS},
			generateFavicon: vi.fn(),
			relationshipsUpdate,
			user: {id: "u-me"},
		}) as InstanceType<typeof Localuser>;
		const friend = new User(
			{id: "u-friend", username: "friend", discriminator: "0001"} as never,
			user,
		);
		user.inrelation.add(friend);

		await user.handleEvent(
			{
				op: 0,
				t: "READY_SUPPLEMENTAL",
				d: {
					guilds: [],
					merged_presences: {
						friends: [{user: {id: "u-friend"}, status: "online"}],
					},
				},
			} as never,
			{} as WebSocket,
		);

		expect(relationshipsUpdate).toHaveBeenCalledTimes(1);
	});

	it("clears stale presences map on READY", async () => {
		const user = setupReadyStub({
			presences: new Map([["u-stale", {status: "online"}]]),
		});

		await user.gottenReady({
			op: 0,
			t: "READY",
			d: {
				user: {id: "u-me", username: "me", discriminator: "0001"},
				user_settings: {guild_folders: []},
				guilds: [],
				private_channels: [],
				relationships: [],
				merged_members: [],
				read_state: {entries: []},
				session_id: "s1",
			},
		} as never);

		expect(user.presences.size).toBe(0);
	});
});

describe("READY consults joinedGuild after reconnect (TASK-65)", () => {
	it("opens a guild joined mid-reconnect in resolveUrl instead of the stale URL", async () => {
		const prevUrl = location.pathname + location.search + location.hash;
		history.replaceState(null, "", "/channels/g-old/c-old");
		const openResolvedGuild = vi.fn().mockResolvedValue(undefined);
		const user = setupReadyStub({
			joinedGuild: {id: "g-join", until: Date.now() + 15_000, focus: undefined},
			buildservers: vi.fn(),
			generateFavicon: vi.fn(),
			openResolvedGuild,
		});
		vi.spyOn(user, "makeGuildIcon").mockReturnValue(document.createElement("div"));
		vi.spyOn(Guild.prototype, "showWelcome").mockResolvedValue(undefined);

		try {
			await user.gottenReady({
				op: 0,
				t: "READY",
				d: {
					user: {id: "u-me", username: "me", discriminator: "0001"},
					user_settings: {guild_folders: []},
					guilds: [
						{
							id: "g-join",
							properties: {name: "Joined", owner_id: "u-me"},
							channels: [],
							roles: [],
							emojis: [],
							stickers: [],
							threads: [],
						},
					],
					private_channels: [],
					relationships: [],
					merged_members: [[{guild_id: "g-join", user_id: "u-me", roles: []}]],
					read_state: {entries: []},
					session_id: "s1",
				},
			} as never);

			expect(openResolvedGuild).not.toHaveBeenCalled();

			await (user as unknown as {resolveUrl: (landing: boolean) => Promise<void>}).resolveUrl(
				false,
			);

			expect(openResolvedGuild).toHaveBeenCalledTimes(1);
			expect(openResolvedGuild).toHaveBeenCalledWith("g-join", undefined, undefined, false);
		} finally {
			history.replaceState(null, "", prevUrl);
		}
	});

	it("keeps joinedGuild alive across Spacebar guilds:[] READY until GUILD_CREATE arrives", async () => {
		const fallbackGuild = {loadChannel: vi.fn().mockResolvedValue(undefined)};
		const loadGuildAndOpenChannel = vi.fn();
		const user = setupReadyStub({
			joinedGuild: {id: "g-join", until: Date.now() + 15_000, focus: undefined},
			buildservers: vi.fn(),
			generateFavicon: vi.fn(),
			openResolvedGuild: vi.fn().mockResolvedValue(undefined),
			loadGuild: vi.fn(() => fallbackGuild),
			lookingguild: fallbackGuild,
			channelfocus: undefined,
			loadGuildAndOpenChannel,
		});

		await user.gottenReady({
			op: 0,
			t: "READY",
			d: {
				user: {id: "u-me", username: "me", discriminator: "0001"},
				user_settings: {guild_folders: []},
				guilds: [],
				private_channels: [],
				relationships: [],
				merged_members: [],
				read_state: {entries: []},
				session_id: "s1",
			},
		} as never);

		await (user as unknown as {resolveUrl: (landing: boolean) => Promise<void>}).resolveUrl(false);

		expect(loadGuildAndOpenChannel).not.toHaveBeenCalled();

		user.guildArrived("g-join");

		expect(loadGuildAndOpenChannel).toHaveBeenCalledTimes(1);
		expect(loadGuildAndOpenChannel).toHaveBeenCalledWith("g-join");
	});
});

describe("channel getHTML: duplicate pushState and throw window (TASK-65)", () => {
	function setupMinimalDom() {
		document.body.innerHTML = `
			<div id="typebox"></div>
			<div id="pasteimage"></div>
			<div id="scrollWrap"></div>
			<div id="chatArea"></div>
			<div id="voiceArea"></div>
			<span id="channelTopic"></span>
			<div id="loadingdiv"></div>
		`;
		const typebox = document.getElementById("typebox") as HTMLElement & {
			markdown: {
				owner: unknown;
				txt: string;
				boxEnabled: boolean;
				boxupdate: ReturnType<typeof vi.fn>;
			};
		};
		typebox.markdown = {owner: undefined, txt: "", boxEnabled: true, boxupdate: vi.fn()};
		return typebox;
	}

	it("does not push a duplicate history entry when re-tapping the open channel", async () => {
		setupMinimalDom();
		const prevUrl = location.pathname + location.search + location.hash;
		const pushSpy = vi.spyOn(history, "pushState");
		history.replaceState(null, "", "/channels/g1/c1");
		const fileExtange = vi.fn((): [Blob[], WeakMap<Blob, HTMLElement>] => [[], new WeakMap()]);
		const localuser = {
			channelfocus: undefined as unknown,
			lookingguild: undefined as unknown,
			userinfo: {uid: "u-me"},
			instanceConfig: {},
			voiceAllowed: false,
			fileExtange,
			clearChannelFocus: vi.fn(),
			pageTitle: vi.fn(),
			getSidePannel: vi.fn(),
		};
		const guild = {
			id: "g1",
			properties: {name: "Guild"},
			perminfo: {prevchannel: ""},
			prevchannel: undefined as unknown,
			localuser,
			loadGuild: vi.fn(),
		};
		const channel = Object.assign(Object.create(Channel.prototype), {
			id: "c1",
			guild_id: "g1",
			name: "general",
			type: 0,
			files: [],
			htmls: new WeakMap(),
			owner: guild,
			hasPermission: () => true,
			unreadPins: () => false,
			isForum: () => false,
			isThread: () => false,
			nsfwGated: () => false,
			getStoredDraft: () => "",
			collectBox: Channel.prototype.collectBox,
			slowmode: vi.fn(),
			lastmessageid: undefined,
			infinite: {focus: vi.fn(), delete: vi.fn().mockResolvedValue(undefined)},
			openMessages: vi.fn().mockResolvedValue(undefined),
		}) as InstanceType<typeof Channel>;
		localuser.lookingguild = guild;

		try {
			await channel.getHTML(true);
			expect(pushSpy).toHaveBeenCalledTimes(1);

			await channel.getHTML(true);
			expect(pushSpy).toHaveBeenCalledTimes(1);

			await channel.getHTML(true, undefined, "m-99");
			expect(pushSpy).toHaveBeenCalledTimes(2);
		} finally {
			history.replaceState(null, "", prevUrl);
		}
	});

	it("does not install this channel's files into fileExtange if getHTML throws before taking focus", async () => {
		setupMinimalDom();
		const installed: Blob[][] = [];
		const file = new Blob(["secret"], {type: "text/plain"});
		const fileExtange = vi.fn((files: Blob[]) => {
			installed.push(files);
			return [[], new WeakMap<Blob, HTMLElement>()] as [Blob[], WeakMap<Blob, HTMLElement>];
		});
		const localuser = {
			channelfocus: undefined as unknown,
			lookingguild: undefined as unknown,
			userinfo: {uid: "u-me"},
			instanceConfig: {},
			voiceAllowed: false,
			fileExtange,
			clearChannelFocus: vi.fn(),
			pageTitle: () => {
				throw new Error("boom before focus");
			},
			getSidePannel: vi.fn(),
		};
		const guild = {id: "g1", properties: {name: "Guild"}, localuser, loadGuild: vi.fn()};
		const channel = Object.assign(Object.create(Channel.prototype), {
			id: "c2",
			guild_id: "g1",
			name: "other",
			type: 0,
			files: [file],
			htmls: new WeakMap(),
			owner: guild,
			hasPermission: () => true,
			unreadPins: () => false,
			isForum: () => false,
			isThread: () => false,
			getStoredDraft: () => "",
		}) as InstanceType<typeof Channel>;

		await expect(channel.getHTML(false)).rejects.toThrow("boom before focus");
		expect(installed).toEqual([]);
	});
});

describe("archived thread flips refresh an open slash popup (TASK-65)", () => {
	it("re-runs findCommands when archived changes while the slash popup is open", () => {
		const box = document.createElement("div");
		box.id = "searchOptions";
		const panel = document.createElement("div");
		panel.className = "searchPanel";
		box.append(panel);
		const typebox = document.createElement("div") as HTMLDivElement & {
			markdown: {rawString: string};
		};
		typebox.id = "typebox";
		typebox.markdown = {rawString: "/he"};
		document.body.append(box, typebox);

		const findCommands = vi.fn().mockResolvedValue(undefined);
		const localuser = {channelfocus: undefined as unknown, findCommands, user: {id: "u1"}};
		const guild = {id: "g1", roleids: new Map(), properties: {}, localuser};
		const channel = Object.assign(Object.create(Channel.prototype), {
			id: "t1",
			type: 11,
			name: "thread",
			threadData: {archived: false},
			messages: new Map(),
			owner: guild,
			nameSpan: new WeakRef(document.createElement("span")),
			updateEvents: [],
			renderIcon: vi.fn(),
			nsfwGated: () => false,
			refreshComposerLock: vi.fn(),
			slowmode: vi.fn(),
		}) as InstanceType<typeof Channel>;
		localuser.channelfocus = channel;

		expect(slashCommandQuery("/he")).toBe("he");
		channel.updateChannel({id: "t1", type: 11, thread_metadata: {archived: true}} as never);

		expect(findCommands).toHaveBeenCalledWith("he", box, typebox.markdown);
	});
});

describe("sticker free-text tag guard (TASK-64g)", () => {
	it("ignores arbitrary free-text tags instead of wrapping them as emoji", () => {
		const lu = {info: {cdn: "https://cdn.test"}, guilds: []} as unknown as InstanceType<
			typeof Localuser
		>;
		expect(stickerTagEmoji("cat, happy, vibes", lu)).toBeUndefined();
		expect(stickerTagEmoji("123456789012345678", lu)?.id).toBe("123456789012345678");
		expect(stickerTagEmoji("<a:party:123456789012345678>", lu)?.id).toBe("123456789012345678");
		expect(Emoji.getEmojiFromIDOrString("cat, happy, vibes", lu)?.emoji).toBe("cat, happy, vibes");
	});
});
