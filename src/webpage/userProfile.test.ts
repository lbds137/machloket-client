import {afterEach, expect, it, onTestFinished, vi} from "vitest";
import {captureRequests} from "./test/setup";
import {isolate} from "./utils/bidi";

// The app's modules import each other in cycles that evaluate correctly only in the entry's
// order (index.ts imports localuser first).
const {Localuser} = await import("./localuser");
const {Settings} = await import("./settings");
const {User} = await import("./user");
const {Member} = await import("./member");
const {I18n} = await import("./i18n");
await I18n.done;

const initialLang = I18n.lang;

afterEach(() => {
	I18n.lang = initialLang;
	vi.restoreAllMocks();
});

type Input = {onchange: (value: string) => void; submit(): void};

/**
 * Opens the user's own profile editor and hands back its pronouns box, colour picker and the
 * options the picker opened with. Only the profile tab is under test: the rest of the settings
 * may fail on this stub user, after the profile tab is built.
 */
async function openProfile(user: Record<string, unknown>) {
	const options = Object.getPrototypeOf(new Settings("").addButton("probe"));
	const text = vi.spyOn(options, "addTextInput");
	const color = vi.spyOn(options, "addColorInput");
	const saved: object[] = [];
	const localuser = Object.create(Localuser.prototype);
	// The preview copy of the user the editor draws as fields change.
	const hypo = {pronouns: "", bio: "", buildprofile: async () => document.createElement("div")};
	Object.assign(localuser, {
		user: {pronouns: "", bio: {rawString: ""}, getpfpsrc: () => "", clone: () => hypo, ...user},
		userinfo: {localuserStore: {user: {}}},
		updateProfile: (json: object) => saved.push(json),
	});
	await localuser.showusersettings().catch(() => {});
	const pronouns = text.mock.results[0].value as Input;
	const colorIdx = color.mock.calls.findIndex((c) => c[0] === I18n.profileColor());
	const picker = color.mock.results[colorIdx].value as Input;
	return {saved, pronouns, picker, pickerOpened: color.mock.calls[colorIdx]};
}

it("saving the profile without touching the colour sends no colour", async () => {
	const {saved, pronouns} = await openProfile({});

	pronouns.onchange("she/her");
	pronouns.submit();

	expect(saved).toHaveLength(1);
	expect(saved[0]).not.toHaveProperty("accent_color");
});

it("saving with nothing edited sends nothing", async () => {
	const {saved, pronouns} = await openProfile({});

	pronouns.submit();

	expect(saved).toEqual([]);
});

it("a picked colour is saved as its number (the control)", async () => {
	const {saved, pronouns, picker} = await openProfile({});

	picker.onchange("#00ff00");
	pronouns.submit();

	expect(saved).toEqual([expect.objectContaining({accent_color: 0x00ff00})]);
});

it("a dark accent colour opens as a full colour in the picker", async () => {
	const {pickerOpened} = await openProfile({accent_color: 0x0000ff});

	expect(pickerOpened[2]).toEqual({initColor: "#0000ff"});
});

it("a dark folder colour opens as a full colour in the folder's picker", async () => {
	const {Contextmenu} = await import("./contextmenu");
	const added = vi.spyOn(Contextmenu.prototype, "addButton");
	const color = vi.spyOn(
		Object.getPrototypeOf(new Settings("").addButton("probe")),
		"addColorInput",
	);
	const localuser = Object.create(Localuser.prototype);
	// Folder open states live in the account's stored info; dragging needs the sidebar.
	Object.defineProperty(localuser, "perminfo", {value: {}});
	localuser.makeGuildDragable = () => {};
	localuser.makeFolder({color: 0x0000ff, id: 1, name: "f", guilds: []});

	// The folder's "edit" menu entry opens the dialog holding the picker.
	(added.mock.calls[0][1] as () => void)();

	expect(color.mock.calls[0][2]).toEqual({initColor: "#0000ff"});
	document.querySelectorAll("dialog, .PopUp").forEach((e) => e.remove());
});

it("a full profile formats account creation and server join dates with I18n.locale", async () => {
	vi.spyOn(navigator, "languages", "get").mockReturnValue(["en-GB"]);
	I18n.lang = "en";
	vi.spyOn(User.prototype, "highInfo").mockResolvedValue({
		mutual_guilds: [],
		connected_accounts: [],
	} as never);
	const localuser = Object.assign(Object.create(Localuser.prototype), {
		info: {
			api: "http://profile.test/api/v9",
			cdn: "http://profile.test",
			wellknown: "http://profile.test",
		},
		headers: {},
		user: {id: "me"},
		userMap: new Map(),
		guilds: [],
	});
	const user = new User(
		{
			id: "1553128655016763450",
			username: "alice",
			discriminator: "0001",
			avatar: null,
			bot: false,
			public_flags: 0,
			badge_ids: [],
			accent_color: 0,
			bio: "",
			premium_type: 0,
			premium_since: "",
			theme_colors: null,
		},
		localuser,
		true,
	);
	const member = Object.assign(Object.create(Member.prototype), {
		id: user.id,
		user,
		owner: {id: "g1", roles: [], properties: {name: "Wonderland"}, localuser},
		roleIds: new Set<string>(),
		joined_at: "2026-10-04T00:00:00Z",
		subName: () => {},
		hasPermission: () => false,
	});

	const profile = await user.fullProfile(member);
	await vi.waitFor(() => expect(profile.querySelector(".settingsHTMLArea p")).not.toBeNull());
	const joinedP = profile.querySelector(".settingsHTMLArea p")!;

	expect(joinedP.parentElement?.childNodes[0]?.textContent).toBe(
		I18n.profile.joined(new Date(user.getUnixTime()).toLocaleString("en-GB")),
	);
	expect(joinedP.textContent).toBe(
		I18n.profile.joinedMember(
			isolate("Wonderland"),
			new Date("2026-10-04T00:00:00Z").toLocaleString("en-GB"),
		),
	);
	profile.remove();
});

/**
 * A full profile whose /profile GET answers `respond`, with the mutual-guilds tab opened (the
 * tab's content mounts on click). highInfo is the real one here.
 */
async function openMutualGuilds(
	respond: () => Response | Promise<Response>,
	guildids: Map<string, unknown> = new Map(),
	beforeOpen?: (localuser: InstanceType<typeof Localuser>) => void,
) {
	captureRequests("http://profile.test/api/v9/users/1553128655016763450/profile", respond);
	const localuser = Object.assign(Object.create(Localuser.prototype), {
		info: {
			api: "http://profile.test/api/v9",
			cdn: "http://profile.test",
			wellknown: "http://profile.test",
		},
		headers: {},
		user: {id: "me"},
		// Decorations on, as Localuser defaults them (`decorations ??= true`), so buildpfp reads
		// avatar_decoration_data the way a real session does.
		userinfo: {localuserStore: {user: {decorations: true}}},
		userMap: new Map(),
		guilds: [],
		guildids,
	});
	beforeOpen?.(localuser);
	const user = new User(
		{
			id: "1553128655016763450",
			username: "alice",
			discriminator: "0001",
			avatar: null,
			bot: false,
			public_flags: 0,
			badge_ids: [],
			accent_color: 0,
			bio: "",
			premium_type: 0,
			premium_since: "",
			theme_colors: null,
		},
		localuser,
		true,
	);
	const member = Object.assign(Object.create(Member.prototype), {
		id: user.id,
		user,
		owner: {id: "g1", roles: [], properties: {name: "Wonderland"}, localuser},
		roleIds: new Set<string>(),
		joined_at: "2026-10-04T00:00:00Z",
		subName: () => {},
		hasPermission: () => false,
	});

	const profile = await user.fullProfile(member);
	onTestFinished(() => profile.remove());
	const tab = await vi.waitFor(() => {
		const button = [...profile.querySelectorAll("button")].find(
			(b) => b.textContent === I18n.profile.mut(),
		);
		expect(button).not.toBeUndefined();
		return button!;
	});
	tab.click();
	return profile;
}

/** Clicks the open profile's tab labelled `label`; fails the test if there is none. */
function clickTab(profile: HTMLElement, label: string) {
	const tab = [...profile.querySelectorAll("button")].find((b) => b.textContent === label);
	expect(tab, `no "${label}" tab`).not.toBeUndefined();
	tab!.click();
}

it("an accepted profile GET opens the mutual-guilds tab without a note (the control)", async () => {
	const guildids = new Map([
		[
			"g1",
			{generateGuildIcon: () => document.createElement("img"), properties: {name: "Wonderland"}},
		],
	]);
	const profile = await openMutualGuilds(
		() => Response.json({mutual_guilds: [{id: "g1"}], connected_accounts: []}),
		guildids,
	);

	await vi.waitFor(() => expect(profile.querySelector(".mutGuildBox")).not.toBeNull());
	expect(profile.textContent).not.toContain(I18n.requestFailed("HTTP 200"));
});

it("a refused profile GET puts the reason where the mutual guilds would sit", async () => {
	const profile = await openMutualGuilds(() => Response.json({message: "boom"}, {status: 403}));

	await vi.waitFor(() => expect(profile.textContent).toContain(I18n.requestFailed("boom")));
});

it("a profile GET that never arrived says the network failed where the mutual guilds would sit", async () => {
	const profile = await openMutualGuilds(() => Promise.reject(new TypeError("offline")));

	await vi.waitFor(() => expect(profile.textContent).toContain(I18n.requestFailed("offline")));
});

it("a profile answer that isn't JSON says why where the mutual guilds would sit", async () => {
	const profile = await openMutualGuilds(() => new Response("<html>"));

	// Not JSON, so refusalText gives the status.
	await vi.waitFor(() => expect(profile.textContent).toContain(I18n.requestFailed("HTTP 200")));
});

it("a profile answer without a mutual-guilds list says why instead of throwing", async () => {
	const unhandled = vi.fn();
	window.addEventListener("unhandledrejection", unhandled);
	onTestFinished(() => window.removeEventListener("unhandledrejection", unhandled));
	const profile = await openMutualGuilds(() => Response.json({message: "hidden"}));

	// Cloning before json() leaves the body for refusalText to read the server's message.
	await vi.waitFor(() => expect(profile.textContent).toContain(I18n.requestFailed("hidden")));
	expect(unhandled).not.toHaveBeenCalled();
});

it("a connected-account type matching only an inherited key draws no profile row", async () => {
	const unhandled = vi.fn((e: PromiseRejectionEvent) => e.preventDefault());
	window.addEventListener("unhandledrejection", unhandled);
	onTestFinished(() => window.removeEventListener("unhandledrejection", unhandled));
	onTestFinished(() =>
		document.querySelectorAll("dialog, .PopUp, .background").forEach((e) => e.remove()),
	);
	captureRequests("http://profile.test/api/v9/connections", () =>
		Response.json({github: {enabled: true}, 42: {enabled: true}}),
	);
	const guildids = new Map([
		[
			"g1",
			{generateGuildIcon: () => document.createElement("img"), properties: {name: "Wonderland"}},
		],
	]);
	const profile = await openMutualGuilds(
		() =>
			Response.json({
				mutual_guilds: [{id: "g1"}],
				connected_accounts: [
					// Hostile shape classes the draw must skip without dropping the rows
					// after them: a bare null element (reading .type of it used to throw
					// and kill the uncaught IIFE), a non-string type whose ToPropertyKey
					// ("42") is an own key of the connections map, the inherited-key class
					// ("toString" with no such own key), and — the positive control — a
					// well-formed github entry that must still draw.
					null,
					{type: 42, name: "evil", external_id: "1"},
					{type: "toString", name: "sneak", external_id: "3"},
					{type: "github", name: "octocat", external_id: "2"},
				],
			}),
		guildids,
	);

	await vi.waitFor(() => expect(profile.querySelector(".mutGuildBox")).not.toBeNull());
	// The connections rows mount in the User info pane, not the mutual-guilds one.
	clickTab(profile, I18n.profile.userInfo());
	await vi.waitFor(() => expect(profile.textContent).toContain(I18n.profile.bio()));
	// The rows draw once the connections fetch resolves; wait for the first row
	// instead of trusting ticks to cover that chain, then pin "exactly one" —
	// the trailing ticks still catch a hostile row drawing late.
	await vi.waitFor(() => expect(profile.querySelectorAll(".conProfDiv").length).toBeGreaterThan(0));
	for (let tick = 0; tick < 5; tick++) await new Promise((done) => setTimeout(done, 0));
	const rows = profile.querySelectorAll(".conProfDiv");
	expect(rows).toHaveLength(1);
	expect(rows[0]?.textContent).toContain("octocat");
	expect(unhandled).not.toHaveBeenCalled();
});

it("a profile answer without a connected-accounts list renders the mutual guilds", async () => {
	const unhandled = vi.fn();
	window.addEventListener("unhandledrejection", unhandled);
	onTestFinished(() => window.removeEventListener("unhandledrejection", unhandled));
	const guildids = new Map([
		[
			"g1",
			{generateGuildIcon: () => document.createElement("img"), properties: {name: "Wonderland"}},
		],
	]);
	const profile = await openMutualGuilds(
		() => Response.json({mutual_guilds: [{id: "g1"}]}),
		guildids,
	);

	await vi.waitFor(() => expect(profile.querySelector(".mutGuildBox")).not.toBeNull());
	expect(profile.textContent).not.toContain(I18n.requestFailed("HTTP 200"));
	expect(unhandled).not.toHaveBeenCalled();
});

it("a profile answer with a non-array mutual-friends field still renders the mutual guilds", async () => {
	const unhandled = vi.fn((e: PromiseRejectionEvent) => e.preventDefault());
	window.addEventListener("unhandledrejection", unhandled);
	onTestFinished(() => window.removeEventListener("unhandledrejection", unhandled));
	const guildids = new Map([
		[
			"g1",
			{generateGuildIcon: () => document.createElement("img"), properties: {name: "Wonderland"}},
		],
	]);
	const profile = await openMutualGuilds(
		() =>
			Response.json({
				mutual_guilds: [{id: "g1"}],
				mutual_friends: "x",
				connected_accounts: [],
			}),
		guildids,
	);

	await vi.waitFor(() => expect(profile.querySelector(".mutGuildBox")).not.toBeNull());
	for (let tick = 0; tick < 5; tick++) await new Promise((done) => setTimeout(done, 0));
	expect(unhandled).not.toHaveBeenCalled();
});

it("a refused /connections GET while opening a profile stays quiet and renders mutual guilds", async () => {
	onTestFinished(() =>
		document.querySelectorAll("dialog, .PopUp, .background").forEach((e) => e.remove()),
	);
	const connections = captureRequests("http://profile.test/api/v9/connections", () =>
		Response.json({message: "boom"}, {status: 500}),
	);
	const guildids = new Map([
		[
			"g1",
			{generateGuildIcon: () => document.createElement("img"), properties: {name: "Wonderland"}},
		],
	]);
	const profile = await openMutualGuilds(
		() =>
			Response.json({
				mutual_guilds: [{id: "g1"}],
				connected_accounts: [{type: "github", name: "x", external_id: "1"}],
			}),
		guildids,
	);

	await vi.waitFor(() => expect(connections).toHaveLength(1));
	await vi.waitFor(() => expect(profile.querySelector(".mutGuildBox")).not.toBeNull());
	for (let tick = 0; tick < 5; tick++) await new Promise((done) => setTimeout(done, 0));
	expect(document.body.textContent).not.toContain(I18n.requestFailed("boom"));
});

const bob = {
	id: "1553128655016763451",
	username: "bob",
	discriminator: "0002",
	avatar: null,
	bot: false,
	public_flags: 0,
	badge_ids: [],
	accent_color: 0,
	bio: "",
	premium_type: 0,
	premium_since: "",
	theme_colors: null,
};

const friendGuildIds = new Map<string, unknown>([
	["@me", {id: "@me"}],
	[
		"g1",
		{generateGuildIcon: () => document.createElement("img"), properties: {name: "Wonderland"}},
	],
]);

it("a null mutual-friends entry is skipped so the valid friend and connection row still draw", async () => {
	const unhandled = vi.fn((e: PromiseRejectionEvent) => e.preventDefault());
	window.addEventListener("unhandledrejection", unhandled);
	onTestFinished(() => window.removeEventListener("unhandledrejection", unhandled));
	onTestFinished(() =>
		document.querySelectorAll("dialog, .PopUp, .background").forEach((e) => e.remove()),
	);
	captureRequests("http://profile.test/api/v9/connections", () =>
		Response.json({github: {enabled: true}}),
	);
	const profile = await openMutualGuilds(
		() =>
			Response.json({
				mutual_guilds: [{id: "g1"}],
				mutual_friends: [null, bob],
				connected_accounts: [{type: "github", name: "octocat", external_id: "2"}],
			}),
		friendGuildIds,
	);

	await vi.waitFor(() => expect(profile.querySelector(".mutGuildBox")).not.toBeNull());
	for (let tick = 0; tick < 5; tick++) await new Promise((done) => setTimeout(done, 0));
	clickTab(profile, I18n.profile.mutFriends());
	const widgets = [...profile.querySelectorAll(".mutFriends .createdWebhook b")].map(
		(b) => b.textContent,
	);
	clickTab(profile, I18n.profile.userInfo());
	// The connections draw after their own fetch: wait for a row, not for ticks.
	await vi.waitFor(() => expect(profile.querySelectorAll(".conProfDiv").length).toBeGreaterThan(0));
	const rows = [...profile.querySelectorAll(".conProfDiv span")].map((s) => s.textContent);
	expect({widgets, rows}).toEqual({widgets: ["bob"], rows: ["octocat"]});
	expect(unhandled).not.toHaveBeenCalled();
});

it("a mutual friend whose widget can't be built is skipped; the valid friend and connection row still draw", async () => {
	const unhandled = vi.fn((e: PromiseRejectionEvent) => e.preventDefault());
	window.addEventListener("unhandledrejection", unhandled);
	onTestFinished(() => window.removeEventListener("unhandledrejection", unhandled));
	onTestFinished(() =>
		document.querySelectorAll("dialog, .PopUp, .background").forEach((e) => e.remove()),
	);
	captureRequests("http://profile.test/api/v9/connections", () =>
		Response.json({github: {enabled: true}}),
	);
	const origCreateWidget = User.prototype.createWidget;
	const createWidgetSpy = vi.spyOn(User.prototype, "createWidget").mockImplementation(function (
		this: InstanceType<typeof User>,
		...args
	) {
		if (this.id === "x") throw new Error("widget boom");
		return origCreateWidget.apply(this, args);
	});
	onTestFinished(() => createWidgetSpy.mockRestore());
	const profile = await openMutualGuilds(
		() =>
			Response.json({
				mutual_guilds: [{id: "g1"}],
				// A mutual friend whose widget throws must be skipped, not the whole profile.
				mutual_friends: [{...bob, id: "x", username: "mallory"}, bob],
				connected_accounts: [{type: "github", name: "octocat", external_id: "2"}],
			}),
		friendGuildIds,
	);

	await vi.waitFor(() => expect(profile.querySelector(".mutGuildBox")).not.toBeNull());
	for (let tick = 0; tick < 5; tick++) await new Promise((done) => setTimeout(done, 0));
	clickTab(profile, I18n.profile.mutFriends());
	const widgets = [...profile.querySelectorAll(".mutFriends .createdWebhook b")].map(
		(b) => b.textContent,
	);
	clickTab(profile, I18n.profile.userInfo());
	await vi.waitFor(() => expect(profile.querySelectorAll(".conProfDiv").length).toBeGreaterThan(0));
	const rows = [...profile.querySelectorAll(".conProfDiv span")].map((s) => s.textContent);
	expect(createWidgetSpy).toHaveBeenCalledTimes(2);
	expect({widgets, rows}).toEqual({widgets: ["bob"], rows: ["octocat"]});
	expect(unhandled).not.toHaveBeenCalled();
});

it("a mutual friend that throws while drawing leaves no new userMap entry, while a pre-existing cached user stays", async () => {
	onTestFinished(() =>
		document.querySelectorAll("dialog, .PopUp, .background").forEach((e) => e.remove()),
	);
	let localuser!: InstanceType<typeof Localuser>;
	let cached!: InstanceType<typeof User>;
	const origCreateWidget = User.prototype.createWidget;
	const createWidgetSpy = vi.spyOn(User.prototype, "createWidget").mockImplementation(function (
		this: InstanceType<typeof User>,
		...args
	) {
		if (this === cached || this.id === "x") throw new Error("widget boom");
		return origCreateWidget.apply(this, args);
	});
	onTestFinished(() => createWidgetSpy.mockRestore());
	const profile = await openMutualGuilds(
		() =>
			Response.json({
				mutual_guilds: [{id: "g1"}],
				mutual_friends: [
					{...bob, id: "x", username: "mallory"},
					{
						...bob,
						id: cached.id,
						username: "carol",
					},
					bob,
				],
				connected_accounts: [],
			}),
		friendGuildIds,
		(lu) => {
			localuser = lu;
			cached = new User({...bob, id: "1553128655016763452", username: "carol"}, lu);
		},
	);

	await vi.waitFor(() => expect(profile.querySelector(".mutGuildBox")).not.toBeNull());
	clickTab(profile, I18n.profile.mutFriends());
	const widgets = [...profile.querySelectorAll(".mutFriends .createdWebhook b")].map(
		(b) => b.textContent,
	);
	expect(widgets).toEqual(["bob"]);
	expect(localuser.userMap.has("x")).toBe(false);
	expect(localuser.userMap.get(cached.id)).toBe(cached);
});

it("a throwing mutual friend whose payload carries its own uid is still evicted under the key the cache used", async () => {
	onTestFinished(() =>
		document.querySelectorAll("dialog, .PopUp, .background").forEach((e) => e.remove()),
	);
	let localuser!: InstanceType<typeof Localuser>;
	const origCreateWidget = User.prototype.createWidget;
	const createWidgetSpy = vi.spyOn(User.prototype, "createWidget").mockImplementation(function (
		this: InstanceType<typeof User>,
		...args
	) {
		if (this.id === "y") throw new Error("widget boom");
		return origCreateWidget.apply(this, args);
	});
	onTestFinished(() => createWidgetSpy.mockRestore());
	const profile = await openMutualGuilds(
		() =>
			Response.json({
				mutual_guilds: [{id: "g1"}],
				// A throwing widget evicts under the constructor's cache key, not the wire `uid`.
				mutual_friends: [{...bob, id: "y", uid: "other", username: "eve"}, bob],
				connected_accounts: [],
			}),
		friendGuildIds,
		(lu) => {
			localuser = lu;
		},
	);

	await vi.waitFor(() => expect(profile.querySelector(".mutGuildBox")).not.toBeNull());
	clickTab(profile, I18n.profile.mutFriends());
	const widgets = [...profile.querySelectorAll(".mutFriends .createdWebhook b")].map(
		(b) => b.textContent,
	);
	expect(widgets).toEqual(["bob"]);
	expect(localuser.userMap.has("y"), "the thrower stayed cached").toBe(false);
});

it("a null mutual-guilds entry is skipped so the known guild and connection row still draw", async () => {
	const unhandled = vi.fn((e: PromiseRejectionEvent) => e.preventDefault());
	window.addEventListener("unhandledrejection", unhandled);
	onTestFinished(() => window.removeEventListener("unhandledrejection", unhandled));
	onTestFinished(() =>
		document.querySelectorAll("dialog, .PopUp, .background").forEach((e) => e.remove()),
	);
	captureRequests("http://profile.test/api/v9/connections", () =>
		Response.json({github: {enabled: true}}),
	);
	const guildids = new Map([
		[
			"g1",
			{generateGuildIcon: () => document.createElement("img"), properties: {name: "Wonderland"}},
		],
	]);
	const profile = await openMutualGuilds(
		() =>
			Response.json({
				mutual_guilds: [null, {id: "g1"}],
				connected_accounts: [{type: "github", name: "octocat", external_id: "2"}],
			}),
		guildids,
	);

	await vi.waitFor(() => expect(profile.querySelector(".mutGuildBox")).not.toBeNull());
	for (let tick = 0; tick < 5; tick++) await new Promise((done) => setTimeout(done, 0));
	const guilds = [...profile.querySelectorAll(".mutGuildBox")].map((g) => g.textContent);
	clickTab(profile, I18n.profile.userInfo());
	// The connections draw after their own fetch: wait for a row, not for ticks.
	await vi.waitFor(() => expect(profile.querySelectorAll(".conProfDiv").length).toBeGreaterThan(0));
	const rows = [...profile.querySelectorAll(".conProfDiv span")].map((s) => s.textContent);
	expect({guilds, rows}).toEqual({guilds: ["Wonderland"], rows: ["octocat"]});
	expect(unhandled).not.toHaveBeenCalled();
});

it("buildpfp skips a non-string avatar_decoration_data.asset instead of throwing (TASK-33)", () => {
	const lu = Object.assign(Object.create(Localuser.prototype), {
		info: {api: "http://profile.test/api/v9", cdn: "http://cdn.test"},
		headers: {},
		userMap: new Map(),
		guilds: [],
		userinfo: {localuserStore: {user: {decorations: true}}},
	}) as InstanceType<typeof Localuser>;
	const user = new User({...bob, avatar_decoration_data: null} as never, lu);
	// Direct field corruption (e.g. Object.create fixture or stale object) must still be safe in buildpfp.
	user.avatar_decoration_data = {asset: 1 as unknown as string, sku_id: "s"};

	const pfp = user.buildpfp(undefined, undefined);
	expect(pfp.querySelector(".pfp")).not.toBeNull();
	expect(pfp.querySelector(".avDec")).toBeNull();
});

it("userupdate ignores wrong-typed fields and internal keys so cached users stay drawable (TASK-33)", () => {
	const lu = Object.assign(Object.create(Localuser.prototype), {
		info: {api: "http://profile.test/api/v9", cdn: "http://cdn.test"},
		headers: {},
		userMap: new Map(),
		guilds: [],
		guildids: new Map([["@me", {id: "@me"}]]),
		userinfo: {localuserStore: {user: {decorations: true}}},
		memberLookupFailed: () => true,
	}) as InstanceType<typeof Localuser>;
	const cached = new User(
		{
			...bob,
			avatar: "goodhash",
			bio: "hello",
			accent_color: 0x112233,
			badge_ids: ["staff"],
			avatar_decoration_data: {asset: "a_sparkle", sku_id: "s1"},
		} as never,
		lu,
	);
	const badToString = {toString: 0};

	expect(() =>
		cached.userupdate({
			id: cached.id,
			uid: "hijacked",
			owner: null,
			members: null,
			_botAvatar: "https://evil.test/a.png",
			username: badToString,
			discriminator: badToString,
			avatar: badToString,
			bio: badToString,
			accent_color: badToString,
			badge_ids: "not-an-array",
			avatar_decoration_data: {asset: badToString, sku_id: "s2"},
		} as never),
	).not.toThrow();

	expect(cached.owner).toBe(lu);
	expect(cached.uid).toBe(cached.id);
	expect((cached as any)._botAvatar).toBeUndefined();
	expect(cached.username).toBe("bob");
	expect(cached.discriminator).toBe("0002");
	expect(cached.avatar).toBe("goodhash");
	expect(cached.bio.rawString).toBe("hello");
	expect(cached.accent_color).toBe(0x112233);
	expect(cached.badge_ids).toEqual(["staff"]);
	expect(cached.avatar_decoration_data).toEqual({asset: "a_sparkle", sku_id: "s1"});
	expect(() => cached.createWidget()).not.toThrow();
});

it("hostile {toString: 0} fields in mutual_guilds nick and connected_accounts do not break profile drawing (TASK-33)", async () => {
	const unhandled = vi.fn((e: PromiseRejectionEvent) => e.preventDefault());
	window.addEventListener("unhandledrejection", unhandled);
	onTestFinished(() => window.removeEventListener("unhandledrejection", unhandled));
	onTestFinished(() =>
		document.querySelectorAll("dialog, .PopUp, .background").forEach((e) => e.remove()),
	);
	captureRequests("http://profile.test/api/v9/connections", () =>
		Response.json({steam: {enabled: true}, github: {enabled: true}}),
	);
	const badToString = {toString: 0};
	const profile = await openMutualGuilds(
		() =>
			Response.json({
				mutual_guilds: [{id: "g1", nick: badToString}],
				connected_accounts: [
					{
						type: "steam",
						name: badToString,
						external_id: badToString,
						metadata: {created_at: badToString},
					},
					{type: "github", name: "octocat", external_id: "2"},
				],
			}),
		friendGuildIds,
	);

	await vi.waitFor(() => expect(profile.querySelector(".mutGuildBox")).not.toBeNull());
	const guildText = profile.querySelector(".mutGuildBox")?.textContent;
	clickTab(profile, I18n.profile.userInfo());
	await vi.waitFor(() => expect(profile.querySelectorAll(".conProfDiv").length).toBe(2));
	const rows = [...profile.querySelectorAll(".conProfDiv span")].map((s) => s.textContent);
	expect(rows).toContain("octocat");
	expect(guildText).toBe("Wonderland");
	expect(unhandled).not.toHaveBeenCalled();
});

it("hostile badge entries and member {toString: 0} fields do not break fullProfile rendering (TASK-33)", async () => {
	const unhandled = vi.fn((e: PromiseRejectionEvent) => e.preventDefault());
	window.addEventListener("unhandledrejection", unhandled);
	onTestFinished(() => window.removeEventListener("unhandledrejection", unhandled));
	onTestFinished(() =>
		document.querySelectorAll("dialog, .PopUp, .background").forEach((e) => e.remove()),
	);
	const badToString = {toString: 0};
	captureRequests("http://profile.test/api/v9/users/1553128655016763451/profile", () =>
		Response.json({
			mutual_guilds: [],
			connected_accounts: [],
			badges: [
				null,
				{id: "bad-icon", icon: badToString, description: "ignored"},
				{
					id: "bad-meta",
					icon: "spark",
					description: badToString,
					translate: true,
					link: badToString,
				},
				{id: "good", icon: "star", description: "Good badge", link: "https://example.test"},
			],
		}),
	);
	const lu = Object.assign(Object.create(Localuser.prototype), {
		info: {
			api: "http://profile.test/api/v9",
			cdn: "http://cdn.test",
			wellknown: "http://profile.test",
		},
		headers: {},
		userMap: new Map(),
		guilds: [],
		guildids: new Map(),
		badges: new Map(),
		userinfo: {localuserStore: {user: {decorations: false}}},
		user: {id: "me"},
		getConnections: async () => ({}),
		memberLookupFailed: () => true,
	}) as InstanceType<typeof Localuser>;
	const user = new User({...bob, badge_ids: ["bad-icon", "bad-meta", "good"]} as never, lu);
	const hostileMember = Object.assign(Object.create(Member.prototype), {
		id: user.id,
		user,
		owner: {id: "g1", roles: [], properties: {name: "Wonderland"}, localuser: lu},
		roleIds: new Set<string>(),
		nick: "BobNick",
		accent_color: 0,
		pronouns: badToString,
		bio: badToString,
		joined_at: badToString,
		subName: () => {},
		hasPermission: () => false,
	});

	const bg = await user.fullProfile(hostileMember as never);
	await vi.waitFor(() => expect(bg.querySelectorAll(".badges .badge").length).toBe(2));
	expect(bg.querySelector("h2")?.textContent).toBe("BobNick");
	const badgeAnchor = bg.querySelector<HTMLAnchorElement>(".badges a.badge");
	expect(badgeAnchor?.href).toBe("https://example.test/");
	expect(badgeAnchor?.target).toBe("_blank");
	expect(badgeAnchor?.rel).toBe("noopener noreferrer");
	expect(unhandled).not.toHaveBeenCalled();
});

it("defaultAvatarSrc falls back to index 0 for non-numeric ids instead of throwing", () => {
	const makeUser = (id: unknown) =>
		Object.assign(Object.create(User.prototype), {
			id,
			owner: {info: {cdn: "http://cdn.test"}},
		}) as InstanceType<typeof User>;

	for (const id of [
		"x",
		"u9",
		"u9#clone",
		"",
		"-1",
		"0x10",
		"123abc",
		` ${bob.id} `,
		undefined,
		null,
		{toString: 0},
	]) {
		expect(makeUser(id).defaultAvatarSrc()).toBe("http://cdn.test/embed/avatars/0.png");
	}

	// Positive control: numeric snowflakes (with or without #clone) keep a non-zero computed index.
	const expected = Number((BigInt(bob.id) >> 22n) % 6n);
	expect(expected).toBe(3);
	expect(makeUser(bob.id).defaultAvatarSrc()).toBe(`http://cdn.test/embed/avatars/${expected}.png`);
	expect(makeUser(`${bob.id}#clone`).defaultAvatarSrc()).toBe(
		`http://cdn.test/embed/avatars/${expected}.png`,
	);
});

it("an OpenAPI UserProfileResponse omitting optional mutual_guilds still renders connected accounts", async () => {
	const unhandled = vi.fn((e: PromiseRejectionEvent) => e.preventDefault());
	window.addEventListener("unhandledrejection", unhandled);
	onTestFinished(() => window.removeEventListener("unhandledrejection", unhandled));
	onTestFinished(() =>
		document.querySelectorAll("dialog, .PopUp, .background").forEach((e) => e.remove()),
	);
	captureRequests("http://profile.test/api/v9/connections", () =>
		Response.json({github: {enabled: true}}),
	);
	const profile = await openMutualGuilds(() =>
		Response.json({
			user: {
				id: bob.id,
				username: bob.username,
				discriminator: bob.discriminator,
				avatar: null,
				public_flags: 0,
				bot: false,
				premium_type: 0,
			},
			user_profile: {pronouns: ""},
			badges: [],
			connected_accounts: [{type: "github", name: "octocat"}],
			premium_since: null,
			premium_type: 0,
			profile_themes_experiment_bucket: 0,
		}),
	);

	clickTab(profile, I18n.profile.userInfo());
	await vi.waitFor(() => expect(profile.querySelectorAll(".conProfDiv")).toHaveLength(1));
	expect(profile.querySelector(".conProfDiv")?.textContent).toContain("octocat");
	expect(profile.textContent).not.toContain(I18n.requestFailed("HTTP 200"));
	expect(unhandled).not.toHaveBeenCalled();
});
