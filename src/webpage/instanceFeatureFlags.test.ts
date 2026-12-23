import {afterEach, describe, expect, it, onTestFinished, vi} from "vitest";
import type {InstanceConfig} from "./utils/instanceConfig";
import {addInstance, captureRequests, drain} from "./test/setup";
import {mountServedPage} from "./test/servedPage";
// @ts-expect-error Vite's ?raw import; its vite/client types aren't loaded here
import templateHtml from "./template.html?raw";
// @ts-expect-error Vite's ?raw import; its vite/client types aren't loaded here
import authorizeHtml from "./oauth2/authorize.html?raw";

await import("./localuser");
const {Localuser} = await import("./localuser");
const {Guild} = await import("./guild");
const {Channel} = await import("./channel");
const {Direct} = await import("./direct");
const {Emoji} = await import("./emoji");
const {Rights} = await import("./rights");
const {Contextmenu} = await import("./contextmenu");
const {I18n} = await import("./i18n");
const {instancefetch, getDefaultInstanceUrl, setDefaults} = await import("./utils/utils");
const {initAuthorizePage} = await import("./oauth2/auth");
const {fetchInstanceConfig, isInstanceFeatureEnabled, INSTANCE_FEATURE_KEYS} =
	await import("./utils/instanceConfig");

await I18n.done;

const API = "http://flags.test/api/v9";
// Use location.origin for CDN so <img src="${CDN}/emojis/..."> hits Vite's in-memory 1x1 PNG
// stub instead of triggering real DNS/proxy lookups to a non-existent host.
const CDN = location.origin;
const WELLKNOWN = "http://flags.test";
const startPath = location.pathname + location.search;

function makeLocaluser(config?: InstanceConfig, rights?: string) {
	const u = Object.create(Localuser.prototype) as InstanceType<typeof Localuser>;
	Object.assign(u, {
		info: {api: API, cdn: CDN, wellknown: WELLKNOWN, gateway: "ws://flags.test/gateway"},
		headers: {Authorization: "tok"},
		userinfo: {
			uid: "u1@flags.test",
			email: "u1@flags.test",
			username: "u1",
			serverurls: {api: API, cdn: CDN, wellknown: WELLKNOWN, gateway: "ws://flags.test/gateway"},
			localuserStore: {user: {decorations: true}, localuser: {}, guilds: {}},
		},
		user: {
			id: "u1",
			username: "u1",
			pronouns: "",
			bio: {rawString: ""},
			getpfpsrc: () => "",
			clone: () => ({
				pronouns: "",
				bio: "",
				buildprofile: async () => document.createElement("div"),
			}),
		},
		rights: new Rights(rights ?? "875069521787904"),
		instanceConfig: config,
		guilds: [],
		guildids: new Map(),
		guildhtml: new Map(),
		dragMap: new WeakMap(),
		guildFolders: [],
		channelids: new Map(),
		userMap: new Map(),
		botTokens: new Map(),
		inrelation: new Set(),
		presences: new Map(),
		trace: [],
		mfa_enabled: false,
		readysup: true,
		mute: true,
		deaf: false,
		updateOtherMic: () => {},
		regenVoiceIcons: () => {},
		fileExtange: () => [[], new WeakMap()],
		pageTitle: () => {},
		memberListUpdate: () => {},
		getAudioDeviceList: async () => [],
		getDefaultAudio: () => "default",
		clearChannelFocus: () => {},
		clearPendingUrlGuild: () => {},
		unreads: () => {},
	});
	return u;
}

function makeGuild(localuser: InstanceType<typeof Localuser>, perms: string[] = ["MANAGE_GUILD"]) {
	const g = Object.create(Guild.prototype) as InstanceType<typeof Guild>;
	Object.assign(g, {
		id: "g1",
		owner: localuser,
		properties: {
			id: "g1",
			name: "Test Guild",
			icon: null,
			banner: null,
			discovery_splash: null,
			description: null,
			features: [],
			system_channel_flags: 0,
			system_channel_id: null,
			rules_channel_id: null,
			default_message_notifications: 0,
			explicit_content_filter: 0,
			verification_level: 0,
		},
		channels: [],
		headchannels: [],
		roles: [],
		roleids: new Map(),
		emojis: [],
		stickers: [],
		members: new Set(),
		member: {
			id: "u1",
			hasPermission: (p: string) => perms.includes(p),
			commuicationDisabledLeft: () => 0,
		},
	});
	g.perminfo = {channels: {}};
	return g;
}

function stubUserSettingsRoutes() {
	captureRequests(API + "/users/@me/connections", () => Response.json([]));
	captureRequests(API + "/connections", () => Response.json({}));
	captureRequests(API + "/teams", () => Response.json([]));
	captureRequests(API + "/applications", () => Response.json([]));
	captureRequests(API + "/policies/instance/", () => Response.json({instanceName: "Flags"}));
	captureRequests(API + "/auth/sessions", () => Response.json({user_sessions: []}));
	captureRequests(API + "/oauth2/tokens", () => Response.json([]));
}

afterEach(async () => {
	Contextmenu.declareMenu();
	history.replaceState(null, "", startPath);
	document.body.replaceChildren();
	window.scrollTo(0, 0);
	// Flush any deferred scroll/layout events queued by tearing down tall Settings overlays
	// so Contextmenu's window scroll listener never dismisses the next test's popup.
	await drain();
	localStorage.removeItem("userinfos");
	sessionStorage.removeItem("currentuser");
	vi.restoreAllMocks();
});

describe("fetchInstanceConfig and isInstanceFeatureEnabled", () => {
	it("parses message limit and all 9 boolean flags, ignoring non-boolean values", async () => {
		captureRequests(API + "/policies/instance/config", () =>
			Response.json({
				limits_message_maxCharacters: 4000,
				voice_enabled: false,
				voice_screenShare_enabled: true,
				guild_widget_enabled: false,
				guild_discovery_enabled: false,
				templates_enabled: false,
				oauth2_enabled: false,
				guild_vanityUrl_enabled: false,
				user_avatarDecorations_enabled: false,
				security_statsWorldReadable: false,
				ignored_key: true,
			}),
		);

		const cfg = await fetchInstanceConfig(API);
		expect(cfg).toEqual({
			limits_message_maxCharacters: 4000,
			voice_enabled: false,
			voice_screenShare_enabled: true,
			guild_widget_enabled: false,
			guild_discovery_enabled: false,
			templates_enabled: false,
			oauth2_enabled: false,
			guild_vanityUrl_enabled: false,
			user_avatarDecorations_enabled: false,
			security_statsWorldReadable: false,
		});
		// Screen share requires voice_enabled even when voice_screenShare_enabled is true.
		expect(isInstanceFeatureEnabled(cfg, "voice_enabled")).toBe(false);
		expect(isInstanceFeatureEnabled(cfg, "voice_screenShare_enabled")).toBe(false);
	});

	it("defaults every flag to true when config is undefined or omits the flag", () => {
		for (const key of INSTANCE_FEATURE_KEYS) {
			expect(isInstanceFeatureEnabled(undefined, key)).toBe(true);
			expect(isInstanceFeatureEnabled({}, key)).toBe(true);
		}
		expect(
			isInstanceFeatureEnabled(
				{voice_enabled: true, voice_screenShare_enabled: false},
				"voice_screenShare_enabled",
			),
		).toBe(false);
	});

	it("returns undefined on 404, non-object JSON, or network error", async () => {
		captureRequests(API + "/policies/instance/config", () => new Response("nope", {status: 404}));
		expect(await fetchInstanceConfig(API)).toBeUndefined();

		captureRequests(API + "/policies/instance/config", () => Response.json(["not", "object"]));
		expect(await fetchInstanceConfig(API)).toBeUndefined();

		captureRequests(API + "/policies/instance/config", () =>
			Promise.reject(new TypeError("offline")),
		);
		expect(await fetchInstanceConfig(API)).toBeUndefined();
	});
});

describe("voice_enabled gating", () => {
	it("disables voiceAllowed and hides #mic wrapper when voice_enabled is false", () => {
		document.body.innerHTML = `<div id="user-actions"><div id="micWrap"><span id="mic" class="svgicon svg-mic"></span></div></div>`;
		const u = makeLocaluser({voice_enabled: false});
		expect(u.voiceAllowed).toBe(false);
		u.updateMic();
		expect((document.getElementById("micWrap") as HTMLElement).hidden).toBe(true);
	});

	it("omits voice option in Guild.createchannels() when voice_enabled is false", () => {
		const u = makeLocaluser({voice_enabled: false});
		const g = makeGuild(u, ["MANAGE_CHANNELS"]);
		g.createchannels();
		const labels = [...document.querySelectorAll("label")].map((l) => l.textContent?.trim());
		expect(labels).not.toContain(I18n.channel.voice());
		expect(labels).toContain(I18n.channel.text());
	});

	it("omits voice option in Channel.generateSettings() for text channels when voice_enabled is false, but keeps it for existing voice channels", () => {
		const u = makeLocaluser({voice_enabled: false});
		const g = makeGuild(u, ["MANAGE_CHANNELS"]);

		const textCh = Object.create(Channel.prototype) as InstanceType<typeof Channel>;
		Object.assign(textCh, {
			id: "c1",
			name: "general",
			type: 0,
			topic: "",
			nsfw: false,
			rate_limit_per_user: 0,
			owner: g,
			permissions: [],
			permission_overwritesar: [],
			getOverwrites: async () => [],
			isThread: () => false,
			isForum: () => false,
		});
		textCh.generateSettings();
		const textOptions = [...document.querySelectorAll("select option")].map((o) => o.textContent);
		expect(textOptions).not.toContain(I18n.channel.voice());
		document.body.replaceChildren();

		const voiceCh = Object.create(Channel.prototype) as InstanceType<typeof Channel>;
		Object.assign(voiceCh, {
			id: "c2",
			name: "lounge",
			type: 2,
			topic: "",
			nsfw: false,
			rate_limit_per_user: 0,
			owner: g,
			permissions: [],
			permission_overwritesar: [],
			getOverwrites: async () => [],
			isThread: () => false,
			isForum: () => false,
		});
		voiceCh.generateSettings();
		const voiceOptions = [...document.querySelectorAll("select option")].map((o) => o.textContent);
		expect(voiceOptions).toContain(I18n.channel.voice());
	});

	it("opens existing voice channels as text-only without setUpVoiceArea when voice_enabled is false", async () => {
		document.body.innerHTML = `
			<div id="channelname"></div>
			<span id="channelTopic"></span>
			<div id="typebox"></div>
			<div id="realbox"></div>
			<div id="typediv"></div>
			<button id="upload"></button>
			<div id="replybox"></div>
			<div id="scrollWrap"></div>
			<div id="chatArea" style="display: none"></div>
			<div id="voiceArea"></div>
			<button id="pinnedMDiv"></button>
			<div id="loadingdiv"></div>
			<div id="sideDiv"></div>
		`;
		const typebox = document.getElementById("typebox") as unknown as {
			markdown: {txt: string; boxupdate: () => void};
		};
		typebox.markdown = {txt: "", boxupdate: () => {}};

		const u = makeLocaluser({voice_enabled: false});
		const g = makeGuild(u);
		u.lookingguild = g;

		const voiceCh = Object.create(Channel.prototype) as InstanceType<typeof Channel>;
		const setupSpy = vi.fn();
		Object.assign(voiceCh, {
			id: "vc1",
			guild_id: "g1",
			name: "lounge",
			type: 2,
			voiceMode: "VoiceOnly",
			owner: g,
			files: [],
			htmls: new WeakMap(),
			perminfo: {},
			nsfw: false,
			children: [],
			isForum: () => false,
			isThread: () => false,
			hasPermission: () => true,
			unreadPins: () => false,
			nsfwGated: () => false,
			setUpVoiceArea: setupSpy,
			openMessages: vi.fn(async () => {}),
			getStoredDraft: () => "",
			syncComposer: () => {},
			infinite: {delete: async () => {}, focus: () => {}},
		});

		await voiceCh.getHTML(false);
		expect(setupSpy).not.toHaveBeenCalled();
		expect(document.getElementById("voiceArea")!.innerHTML).toBe("");
		expect((document.getElementById("chatArea") as HTMLElement).style.display).toBe("");
	});

	it("omits Voice & video tab in User Settings when voice_enabled is false (and shows it when enabled)", async () => {
		stubUserSettingsRoutes();
		const uOn = makeLocaluser({voice_enabled: true});
		await uOn.showusersettings();
		expect([...document.querySelectorAll(".SettingsButton")].map((b) => b.textContent)).toContain(
			I18n.localuser.voiceAndVideo(),
		);
		document.body.replaceChildren();

		const uOff = makeLocaluser({voice_enabled: false});
		await uOff.showusersettings();
		expect(
			[...document.querySelectorAll(".SettingsButton")].map((b) => b.textContent),
		).not.toContain(I18n.localuser.voiceAndVideo());
	});

	it("returns early from joinVoice when voice_enabled is false", () => {
		const u = makeLocaluser({voice_enabled: false});
		const join = vi.fn();
		const ch = Object.create(Channel.prototype) as InstanceType<typeof Channel>;
		Object.assign(ch, {id: "vc1", voice: {join}});
		u.joinVoice(ch);
		expect(join).not.toHaveBeenCalled();
	});
});

describe("voice_screenShare_enabled gating", () => {
	it("omits screen-share button in Channel.setUpVoiceArea() and Localuser.changeVCStatus() when voice_screenShare_enabled is false", async () => {
		document.body.innerHTML = `
			<div id="voiceArea"></div>
			<div id="VoiceStatus"></div>
			<div id="VoiceGuild"></div>
			<div id="VoiceButtons"></div>
		`;
		const u = makeLocaluser({voice_enabled: true, voice_screenShare_enabled: false});
		const g = makeGuild(u);

		const ch = Object.create(Channel.prototype) as InstanceType<typeof Channel>;
		Object.assign(ch, {
			id: "vc1",
			name: "lounge",
			type: 2,
			owner: g,
			liveMap: new Map(),
			boxMap: new Map(),
			voiceTray: new Map(),
			voice: {
				open: true,
				userids: new Map(),
				users: new Map(),
				videos: new Map(),
				isLive: () => false,
				getLive: () => undefined,
			},
		});

		await ch.setUpVoiceArea();
		expect(document.querySelector("#voiceArea .svg-stream")).toBeNull();
		expect(document.querySelector("#voiceArea .svg-stopstream")).toBeNull();
		expect(document.querySelector("#voiceArea .svg-call, #voiceArea .svg-hangup")).not.toBeNull();

		// Incoming stream state does not render a stream tile or Watch/Join button.
		const userBox = document.createElement("div");
		document.getElementById("voiceArea")!.append(userBox);
		ch.boxMap.set("u2", userBox);
		ch.boxChange("u2", {deaf: false, muted: false, video: false, live: true});
		expect(ch.liveMap.size).toBe(0);

		u.changeVCStatus("done", ch);
		expect(document.querySelector("#VoiceButtons .svg-stream")).toBeNull();
		expect(document.querySelector("#VoiceButtons .svg-stopstream")).toBeNull();
		expect(document.querySelector("#VoiceButtons .svg-hangup")).not.toBeNull();
	});
});

describe("guild_widget_enabled gating", () => {
	it("omits Widget tab and skips /widget fetch in Guild Settings when guild_widget_enabled is false (and shows it when enabled)", async () => {
		const widgetAsked = captureRequests(API + "/guilds/g1/widget", () =>
			Response.json({enabled: false, channel_id: null}),
		);
		captureRequests(API + "/guilds/g1/templates", () => Response.json([]));
		captureRequests(API + "/guilds/g1/invites", () => Response.json([]));
		captureRequests(API + "/guilds/g1/welcome-screen", () => Response.json({enabled: false}));

		const uOn = makeLocaluser({guild_widget_enabled: true});
		makeGuild(uOn, ["MANAGE_GUILD"]).generateSettings();
		await drain();
		expect([...document.querySelectorAll(".SettingsButton")].map((b) => b.textContent)).toContain(
			I18n.widget(),
		);
		document.body.replaceChildren();
		widgetAsked.length = 0;

		const uOff = makeLocaluser({guild_widget_enabled: false});
		makeGuild(uOff, ["MANAGE_GUILD"]).generateSettings();
		await drain();

		const tabs = [...document.querySelectorAll(".SettingsButton")].map((b) => b.textContent);
		expect(tabs).not.toContain(I18n.widget());
		expect(widgetAsked).toHaveLength(0);
	});
});

describe("guild_discovery_enabled gating", () => {
	it("omits server-rail Explore button when guild_discovery_enabled is false", () => {
		document.body.innerHTML = `<div id="servers"></div>`;
		const u = makeLocaluser({guild_discovery_enabled: false});
		const direct = Object.create(Direct.prototype) as InstanceType<typeof Direct>;
		Object.assign(direct, {id: "@me", owner: u, unreaddms: () => {}});
		u.guilds = [direct];
		u.guildids.set("@me", direct);

		u.buildservers();
		expect(document.querySelector("#servers .svg-explore")).toBeNull();
	});

	it("blocks Direct.loadChannel('discover') from opening Discovery or calling /discoverable-guilds", async () => {
		const asked = captureRequests(API + "/discoverable-guilds", () => Response.json({guilds: []}));
		const u = makeLocaluser({guild_discovery_enabled: false});
		const direct = Object.create(Direct.prototype) as InstanceType<typeof Direct>;
		const makeMenu = vi.fn();
		const fallback = vi.spyOn(Guild.prototype, "loadChannel").mockResolvedValue(undefined);
		Object.assign(direct, {
			id: "@me",
			owner: u,
			discovery: {makeMenu},
			removePrevChannel: vi.fn(),
		});

		await direct.loadChannel("discover", true);
		expect(makeMenu).not.toHaveBeenCalled();
		expect(fallback).toHaveBeenCalledWith(undefined, true, undefined);
		expect(asked).toHaveLength(0);
	});

	it("omits discovery_splash and DISCOVERABLE option in Guild Overview when guild_discovery_enabled is false", async () => {
		captureRequests(API + "/guilds/g1/widget", () => Response.json({enabled: false}));
		captureRequests(API + "/guilds/g1/templates", () => Response.json([]));
		captureRequests(API + "/guilds/g1/invites", () => Response.json([]));
		captureRequests(API + "/guilds/g1/welcome-screen", () => Response.json({enabled: false}));

		const u = makeLocaluser({guild_discovery_enabled: false});
		const g = makeGuild(u, ["MANAGE_GUILD"]);
		g.generateSettings();

		// Open Overview tab (default first tab)
		const labels = [...document.querySelectorAll("label, span, p")].map((el) => el.textContent);
		expect(labels).not.toContain(I18n.guild.splash());
		const optionTexts = [...document.querySelectorAll("select option")].map((o) => o.textContent);
		expect(optionTexts).not.toContain(I18n.guild.DISCOVERABLE());
		expect(optionTexts).toContain(I18n.guild.COMMUNITY());
		// Verify defaultIndex wasn't out-of-bounds (select must have a valid selected option)
		const howJoinSelect = [...document.querySelectorAll("select")].find((s) =>
			[...s.options].some((o) => o.textContent === I18n.guild.COMMUNITY()),
		);
		expect(howJoinSelect).toBeDefined();
		expect(howJoinSelect!.selectedIndex).toBeGreaterThanOrEqual(0);

		// Existing DISCOVERABLE guild keeps the option so editing Overview doesn't silently flip it
		document.body.replaceChildren();
		const gExisting = makeGuild(u, ["MANAGE_GUILD"]);
		gExisting.properties.features = ["DISCOVERABLE"];
		gExisting.generateSettings();
		const existingOptions = [...document.querySelectorAll("select option")].map(
			(o) => o.textContent,
		);
		expect(existingOptions).toContain(I18n.guild.DISCOVERABLE());
		await drain();
	});

	it("omits the Join button in Emoji lookup popup when guild_discovery_enabled is false (and shows it when enabled)", async () => {
		captureRequests(API + "/emojis/e1/source", () =>
			Response.json({
				type: "GUILD",
				guild: {
					id: "other-g",
					name: "Public Guild",
					description: "Come join",
					features: ["DISCOVERABLE"],
					icon: null,
				},
			}),
		);

		// Positive control: discovery enabled shows the Join button
		const uOn = makeLocaluser({guild_discovery_enabled: true});
		const gOn = makeGuild(uOn);
		const emojiOn = new Emoji({id: "e1", name: "wave", animated: false} as never, gOn);
		const elOn = emojiOn.getHTML(false, true);
		document.body.append(elOn);
		elOn.dispatchEvent(new MouseEvent("click", {bubbles: true, clientX: 10, clientY: 10}));
		await vi.waitFor(
			() => {
				expect(document.querySelector(".EmojiGuildMenu .emojiJoin")).not.toBeNull();
			},
			{timeout: 5000},
		);
		Contextmenu.declareMenu();
		document.body.replaceChildren();

		// Gated: discovery disabled hides the Join button and shows private-guild copy
		const uOff = makeLocaluser({guild_discovery_enabled: false});
		const gOff = makeGuild(uOff);
		const emojiOff = new Emoji({id: "e1", name: "wave", animated: false} as never, gOff);
		const elOff = emojiOff.getHTML(false, true);
		document.body.append(elOff);
		elOff.dispatchEvent(new MouseEvent("click", {bubbles: true, clientX: 10, clientY: 10}));

		await vi.waitFor(
			() => {
				expect(document.querySelector(".EmojiGuildMenu")).not.toBeNull();
			},
			{timeout: 5000},
		);
		expect(document.querySelector(".EmojiGuildMenu .emojiJoin")).toBeNull();
		expect(document.querySelector(".EmojiGuildMenu")!.textContent).toContain(
			I18n.emoji.privateGuild(),
		);
	});

	it("applies instanceConfig dynamically, clears rendered voiceUsers, and preserves disabled flags on transient refresh failure", async () => {
		document.body.innerHTML = `
			<div id="servers"></div>
			<div id="VoiceBox"></div>
			<div id="user-actions"><div id="micWrap"><span id="mic" class="svgicon svg-mic"></span></div></div>
		`;
		let failNext = false;
		captureRequests(API + "/policies/instance/config", () =>
			failNext
				? new Response("unavailable", {status: 503})
				: Response.json({
						limits_message_maxCharacters: 1234,
						limits_message_maxAttachmentSize: 5678,
						voice_enabled: false,
						guild_discovery_enabled: false,
					}),
		);
		const u = makeLocaluser(undefined);
		const teardown = vi.fn();
		u.voiceFactory = {teardown} as never;
		const direct = Object.create(Direct.prototype) as InstanceType<typeof Direct>;
		Object.assign(direct, {id: "@me", owner: u, unreaddms: () => {}});
		const voiceUsersDiv = document.createElement("div");
		voiceUsersDiv.innerHTML = `<div class="voiceUser">Alice</div>`;
		const g = makeGuild(u);
		const voiceCh = Object.create(Channel.prototype) as InstanceType<typeof Channel>;
		Object.assign(voiceCh, {
			id: "vc1",
			owner: g,
			voice: {userids: new Map()},
			voiceUsers: new WeakRef(voiceUsersDiv),
		});
		g.channels = [voiceCh];
		u.guilds = [direct, g];
		u.guildids.set("@me", direct);

		u.buildservers();
		u.updateMic();
		expect(document.querySelector("#servers .svg-explore")).not.toBeNull();
		expect((document.getElementById("micWrap") as HTMLElement).hidden).toBe(false);

		const refresh = (u as unknown as {refreshInstanceConfig: () => Promise<void>})
			.refreshInstanceConfig;
		await refresh.call(u);

		expect(u.messageLimit).toBe(1234);
		expect(u.attachmentLimit).toBe(5678);
		expect(teardown).toHaveBeenCalledTimes(1);
		expect(u.voiceFactory).toBeUndefined();
		expect(voiceCh.voice).toBeUndefined();
		expect(voiceUsersDiv.innerHTML).toBe("");
		expect((document.getElementById("micWrap") as HTMLElement).hidden).toBe(true);
		expect((document.getElementById("VoiceBox") as HTMLElement).hidden).toBe(true);
		expect(document.querySelector("#servers .svg-explore")).toBeNull();

		// Transient failure on a later READY drops messageLimit but preserves disabled feature flags.
		failNext = true;
		await refresh.call(u);
		expect(u.messageLimit).toBeUndefined();
		expect(u.attachmentLimit).toBeUndefined();
		expect(u.isFeatureEnabled("voice_enabled")).toBe(false);
		expect(u.isFeatureEnabled("guild_discovery_enabled")).toBe(false);
		expect(document.querySelector("#servers .svg-explore")).toBeNull();

		// Swapped session ignores late refresh response.
		failNext = false;
		u.swapped = true;
		await refresh.call(u);
		expect(u.messageLimit).toBeUndefined();
	});
});

describe("templates_enabled gating", () => {
	it("omits Templates tab in Guild Settings and skips /templates fetch when templates_enabled is false (and shows it when enabled)", async () => {
		const templatesAsked = captureRequests(API + "/guilds/g1/templates", () => Response.json([]));
		captureRequests(API + "/guilds/g1/widget", () => Response.json({enabled: false}));
		captureRequests(API + "/guilds/g1/invites", () => Response.json([]));
		captureRequests(API + "/guilds/g1/welcome-screen", () => Response.json({enabled: false}));

		const uOn = makeLocaluser({templates_enabled: true});
		makeGuild(uOn, ["MANAGE_GUILD"]).generateSettings();
		await drain();
		expect([...document.querySelectorAll(".SettingsButton")].map((b) => b.textContent)).toContain(
			I18n.guild.templates(),
		);
		document.body.replaceChildren();
		templatesAsked.length = 0;

		const uOff = makeLocaluser({templates_enabled: false});
		makeGuild(uOff, ["MANAGE_GUILD"]).generateSettings();
		await drain();

		const tabs = [...document.querySelectorAll(".SettingsButton")].map((b) => b.textContent);
		expect(tabs).not.toContain(I18n.guild.templates());
		expect(templatesAsked).toHaveLength(0);
	});

	it("omits Create server from template in createGuild() and passTemplateID() awaits in-flight config before deciding", async () => {
		const u = makeLocaluser({templates_enabled: false});
		u.createGuild();
		const btnTexts = [...document.querySelectorAll("button")].map((b) => b.textContent);
		expect(btnTexts).not.toContain(I18n.guild.createFromTemplate());
		expect(btnTexts).toContain(I18n.guild.create());

		// Pending config resolves with templates_enabled: false before passTemplateID decides.
		let resolveCfg!: () => void;
		const uPending = makeLocaluser(undefined);
		uPending.instanceConfigPromise = new Promise<void>((resolve) => {
			resolveCfg = () => {
				uPending.instanceConfig = {templates_enabled: false};
				resolve();
			};
		});
		const createSpy = vi.spyOn(uPending, "createGuild");
		const passDone = uPending.passTemplateID("abc123");
		resolveCfg();
		await passDone;
		expect(createSpy).not.toHaveBeenCalled();
	});

	it("shows disabled message on standalone /template/:code without calling /guilds/templates/:code", async () => {
		const saved = localStorage.getItem("userinfos");
		onTestFinished(() => {
			if (saved) localStorage.setItem("userinfos", saved);
			else localStorage.removeItem("userinfos");
		});
		const page = new DOMParser().parseFromString(templateHtml as string, "text/html");
		document.body.append(document.importNode(page.getElementById("invitebody")!, true));
		await instancefetch;
		localStorage.removeItem("userinfos");
		setDefaults();
		const origin = new URL(getDefaultInstanceUrl()!).origin;
		addInstance(origin);
		captureRequests(origin + "/api/v9/policies/instance/config", () =>
			Response.json({templates_enabled: false}),
		);
		const tplAsked = captureRequests(origin + "/api/v9/guilds/templates/abc", () =>
			Response.json({name: "Should Not Load"}),
		);

		history.replaceState(null, "", "/template/abc");
		const runId = "flags-disabled";
		await import(/* @vite-ignore */ "./templatePage.ts?run=" + runId);

		await vi.waitFor(() => {
			expect(document.getElementById("templatedescription")!.textContent).toBe(
				I18n.templateDisabled(),
			);
		});
		expect(document.getElementById("templatename")!.textContent).toBe(I18n.templateHeading());
		expect(getComputedStyle(document.getElementById("usetemplate")!).visibility).toBe("hidden");
		expect(tplAsked).toHaveLength(0);
	});
});

describe("oauth2_enabled gating", () => {
	it("omits Authorized Apps tab in User Settings and skips /oauth2/tokens when oauth2_enabled is false (and shows it when enabled)", async () => {
		stubUserSettingsRoutes();
		const tokensAsked = captureRequests(API + "/oauth2/tokens", () => Response.json([]));

		const uOn = makeLocaluser({oauth2_enabled: true});
		await uOn.showusersettings();
		await drain();
		expect([...document.querySelectorAll(".SettingsButton")].map((b) => b.textContent)).toContain(
			I18n.oauth2.authorizedAppsTitle(),
		);
		document.body.replaceChildren();
		tokensAsked.length = 0;

		const uOff = makeLocaluser({oauth2_enabled: false});
		await uOff.showusersettings();
		await drain();

		const tabs = [...document.querySelectorAll(".SettingsButton")].map((b) => b.textContent);
		expect(tabs).not.toContain(I18n.oauth2.authorizedAppsTitle());
		expect(tokensAsked).toHaveLength(0);
	});

	it("blocks /oauth2/authorize?response_type=code when oauth2_enabled is false, while keeping bot-install visible", async () => {
		addInstance(WELLKNOWN);
		captureRequests(API + "/policies/instance/config", () =>
			Response.json({oauth2_enabled: false}),
		);
		const authAsked = captureRequests(API + "/oauth2/authorize", () => Response.json({}));

		// 1. Code flow is disabled
		history.replaceState(
			null,
			"",
			`/oauth2/authorize?response_type=code&client_id=9&redirect_uri=${encodeURIComponent("https://app.example/cb")}&scope=identify&instance=${encodeURIComponent(WELLKNOWN)}`,
		);
		mountServedPage(authorizeHtml);
		await initAuthorizePage();

		expect(document.getElementById("invitename")?.textContent).toBe(I18n.oauth2.heading());
		expect(document.getElementById("invitedescription")?.textContent).toBe(I18n.oauth2.disabled());
		expect(getComputedStyle(document.getElementById("AcceptInvite")!).visibility).toBe("hidden");
		expect(authAsked).toHaveLength(0);

		// 2. Bot-install (no response_type) stays visible and still fetches bot info
		document.body.replaceChildren();
		const botAsked = captureRequests(API + "/oauth2/authorize/", () =>
			Response.json({
				guilds: [],
				user: {id: "u1", username: "u1"},
				application: {id: "9", name: "Helper Bot", description: "Helpful"},
				bot: {id: "9", username: "Helper Bot", avatar: null},
			}),
		);
		localStorage.setItem(
			"userinfos",
			JSON.stringify({
				users: {
					["u1@flags.test" + WELLKNOWN]: {
						email: "u1@flags.test",
						token: "tok",
						serverurls: {api: API, cdn: CDN, wellknown: WELLKNOWN, gateway: "ws://flags.test/gw"},
					},
				},
				currentuser: null,
			}),
		);
		history.replaceState(
			null,
			"",
			`/oauth2/authorize?client_id=9&permissions=0&scope=bot&instance=${encodeURIComponent(WELLKNOWN)}`,
		);
		mountServedPage(authorizeHtml);
		await initAuthorizePage();

		await vi.waitFor(() => {
			expect(botAsked.length).toBeGreaterThan(0);
			expect(document.body.textContent).toContain("Helper Bot");
		});
		await drain();
		expect(document.getElementById("invitedescription")?.textContent).not.toBe(
			I18n.oauth2.disabled(),
		);
		expect(getComputedStyle(document.getElementById("AcceptInvite")!).visibility).not.toBe(
			"hidden",
		);
	});
});

describe("user_avatarDecorations_enabled and security_statsWorldReadable gating", () => {
	it("omits avatar decorations checkbox in Accessibility when user_avatarDecorations_enabled is false (and shows it when enabled)", async () => {
		stubUserSettingsRoutes();
		const uOn = makeLocaluser({user_avatarDecorations_enabled: true});
		await uOn.showusersettings();
		const tabOn = [...document.querySelectorAll<HTMLButtonElement>(".SettingsButton")].find(
			(b) => b.textContent === I18n.accessibility.name(),
		);
		expect(tabOn).toBeDefined();
		tabOn!.click();
		await vi.waitFor(() => {
			expect(document.body.textContent).toContain(I18n.accessibility.playGif());
		});
		expect(document.body.textContent).toContain(I18n.accessibility.decorations());
		document.body.replaceChildren();

		const uOff = makeLocaluser({user_avatarDecorations_enabled: false});
		await uOff.showusersettings();
		const tabOff = [...document.querySelectorAll<HTMLButtonElement>(".SettingsButton")].find(
			(b) => b.textContent === I18n.accessibility.name(),
		);
		expect(tabOff).toBeDefined();
		tabOff!.click();
		await vi.waitFor(() => {
			expect(document.body.textContent).toContain(I18n.accessibility.playGif());
		});
		expect(document.body.textContent).not.toContain(I18n.accessibility.decorations());
	});

	it("omits Instance stats button for non-operators when security_statsWorldReadable is false, but keeps it for operators", async () => {
		stubUserSettingsRoutes();
		const regular = makeLocaluser({security_statsWorldReadable: false}, "875069521787904");
		await regular.showusersettings();
		const regTab = [...document.querySelectorAll<HTMLButtonElement>(".SettingsButton")].find(
			(b) => b.textContent === I18n.instanceInfo.name(),
		);
		expect(regTab).toBeDefined();
		regTab!.click();
		await vi.waitFor(() => {
			expect(document.body.textContent).toContain("Flags");
		});
		const regBtns = [...document.querySelectorAll("button")].map((b) => b.textContent);
		expect(regBtns).not.toContain(I18n.instInfo());

		document.body.replaceChildren();
		const operator = makeLocaluser({security_statsWorldReadable: false}, "1"); // bit 0 = OPERATOR
		await operator.showusersettings();
		const opTab = [...document.querySelectorAll<HTMLButtonElement>(".SettingsButton")].find(
			(b) => b.textContent === I18n.instanceInfo.name(),
		);
		expect(opTab).toBeDefined();
		opTab!.click();
		await vi.waitFor(() => {
			const opBtns = [...document.querySelectorAll("button")].map((b) => b.textContent);
			expect(opBtns).toContain(I18n.instInfo());
		});
	});
});
