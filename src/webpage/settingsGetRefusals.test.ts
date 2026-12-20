import {afterEach, expect, it, onTestFinished, vi} from "vitest";
import {captureRequests, drain} from "./test/setup";

// The app's modules import each other in cycles that evaluate correctly only in the entry's
// order (index.ts imports localuser first).
const {Localuser} = await import("./localuser");
const {Guild} = await import("./guild");
const {Dialog, Options, Settings} = await import("./settings");
const {I18n} = await import("./i18n");
const {isolate} = await import("./utils/bidi");
await I18n.done;

const API = "http://settingsget.test/api/v9";
const refused = () => Response.json({message: "boom"}, {status: 500});

afterEach(() => {
	vi.restoreAllMocks();
	document.body.replaceChildren();
});

/** A Localuser with only the fields the settings builders read. */
function settingsUser(rights: string[] = []) {
	return Object.assign(Object.create(Localuser.prototype), {
		info: {api: API, cdn: "", wellknown: "http://settingsget.test"},
		headers: {Authorization: "t"},
		// The account's own user, as the profile editor reads it (see userProfile.test.ts).
		user: {
			id: "me",
			pronouns: "",
			bio: {rawString: ""},
			getpfpsrc: () => "",
			clone: () => ({
				pronouns: "",
				bio: "",
				buildprofile: async () => document.createElement("div"),
			}),
		},
		rights: {allow: 0, hasPermission: (perm: string) => rights.includes(perm)},
		inrelation: new Set(),
		channelids: new Map(),
		// perminfo walks userinfo.localuserStore; its .user holds the account's own switches.
		userinfo: {localuserStore: {guilds: {}, channels: {}, user: {}}},
		userMap: new Map(),
		guilds: [],
		trace: [],
	}) as unknown as InstanceType<typeof Localuser>;
}

function guild(memberPerms: string[] = []) {
	const g = Object.assign(Object.create(Guild.prototype), {
		id: "g1",
		headers: {Authorization: "t"},
		channels: [],
		headchannels: [],
		properties: {name: "G", features: []},
		member: {hasPermission: (perm: string) => memberPerms.includes(perm)},
		owner: settingsUser(),
	}) as unknown as InstanceType<typeof Guild>;
	// The real constructor seeds this; Channel's constructor reads it.
	g.perminfo = {channels: {}};
	return g;
}

/** An owner account, as manageApplication/manageBot read it (see ownerCode.test.ts). */
function appUser() {
	return Object.assign(Object.create(Localuser.prototype), {
		info: {api: API},
		headers: {Authorization: "t"},
		mfa_enabled: true,
		userinfo: {localuserStore: {applications: {}}},
		botTokens: new Map(),
		userMap: new Map(),
		guilds: [],
	}) as InstanceType<typeof Localuser>;
}

/** Stubs every build-time GET of showusersettings except the one under test. */
function stubUserSettings() {
	captureRequests(API + "/users/@me/connections", () => Response.json([]));
	captureRequests(API + "/connections", () => Response.json({github: {enabled: true}}));
	captureRequests(API + "/teams", () => Response.json([]));
	captureRequests(API + "/applications", () => Response.json([]));
	captureRequests(API + "/policies/instance/", () => Response.json({instanceName: "T"}));
	// The sessions section is fetched during the build; unstubbed, fetchSessions hands the
	// builder its refusal string and the pane dies half-built (see sessionList.test.ts).
	captureRequests(API + "/auth/sessions", () => Response.json({user_sessions: []}));
	captureRequests(API + "/oauth2/tokens", () => Response.json([]));
}

/** Records each settings button's callback by label, keeping the real button working. */
function captureButtons() {
	const buttons = new Map<string, () => void>();
	const real = Options.prototype.addButtonInput;
	vi.spyOn(Options.prototype, "addButtonInput").mockImplementation(function (
		this: InstanceType<typeof Options>,
		...args: [string, string, () => void]
	) {
		buttons.set(args[1], args[2]);
		return real.apply(this, args);
	});
	return buttons;
}

/** Opens the user settings and mounts the connections section (sections mount on click). */
async function openConnections() {
	const u = settingsUser();
	await u.showusersettings().catch(() => {});
	const tab = [...document.querySelectorAll<HTMLButtonElement>(".SettingsButton")].find(
		(b) => b.textContent === I18n.localuser.connections(),
	);
	expect(tab).not.toBeUndefined();
	tab!.click();
	return u;
}

/** Opens the connections section and returns its first row, with window.open spied. */
async function connectionRow() {
	await openConnections();
	const open = vi.spyOn(window, "open").mockReturnValue(null);
	const row = await vi.waitFor(() => {
		const el = document.querySelector<HTMLElement>(".connection-container > div");
		expect(el).not.toBeNull();
		return el;
	});
	return {open, row: row!};
}

it("a refused welcome-screen GET in showWelcome stays quiet and opens no welcome dialog", async () => {
	const shown = vi.spyOn(Dialog.prototype, "show");
	captureRequests(API + "/guilds/g1/welcome-screen", refused);
	const g = guild();

	await g.showWelcome().catch(() => {});

	expect(g.welcomeScreen).toBeUndefined();
	expect(shown).not.toHaveBeenCalled();
	expect(document.body.textContent).not.toContain(I18n.requestFailed("boom"));
	expect(document.body.textContent).not.toContain(I18n.onboarding.title(isolate("G")));
});

it("a welcome-screen GET in showWelcome that never arrived stays quiet and opens no welcome dialog", async () => {
	const shown = vi.spyOn(Dialog.prototype, "show");
	captureRequests(API + "/guilds/g1/welcome-screen", () =>
		Promise.reject(new TypeError("offline")),
	);
	const g = guild();

	await g.showWelcome().catch(() => {});

	expect(g.welcomeScreen).toBeUndefined();
	expect(shown).not.toHaveBeenCalled();
	expect(document.body.textContent).not.toContain(I18n.requestFailed("offline"));
	expect(document.body.textContent).not.toContain(I18n.onboarding.title(isolate("G")));
});

it("a refused welcome-screen GET in guild settings says why and keeps the onboarding section", async () => {
	const shown = vi.spyOn(Dialog.prototype, "show");
	captureRequests(API + "/guilds/g1/welcome-screen", refused);
	captureRequests(API + "/guilds/g1/invites", () => Response.json([]));
	captureRequests(API + "/guilds/g1/widget", () =>
		Response.json({enabled: false, channel_id: null}),
	);
	captureRequests(API + "/guilds/g1/templates", () => Response.json([]));
	const g = guild(["MANAGE_GUILD"]);
	let onboard: InstanceType<typeof Options> | undefined;
	const realAddButton = Settings.prototype.addButton;
	vi.spyOn(Settings.prototype, "addButton").mockImplementation(function (
		this: InstanceType<typeof Settings>,
		...args: Parameters<typeof realAddButton>
	) {
		const options = realAddButton.apply(this, args);
		if (args[0] === I18n.onboarding.name()) onboard = options;
		return options;
	});

	g.generateSettings();
	// genOnboard() runs during the build but its fetch settles after it returns.
	const removeAll = vi.spyOn(onboard!, "removeAll");
	[...document.querySelectorAll("button")]
		.find((b) => b.textContent === I18n.onboarding.name())!
		.click();

	await vi.waitFor(() => expect(document.body.textContent).toContain(I18n.requestFailed("boom")));
	expect(g.welcomeScreen).toBeUndefined();
	expect(removeAll).not.toHaveBeenCalled();
	expect(shown).not.toHaveBeenCalled();
});

it("a refused connections GET says why and still lists the instance's connection types", async () => {
	const shown = vi.spyOn(Dialog.prototype, "show");
	stubUserSettings();
	captureRequests(API + "/users/@me/connections", refused);
	await openConnections();
	await vi.waitFor(() => {
		expect(document.body.textContent).toContain(I18n.requestFailed("boom"));
		expect(document.querySelector(".connection-container")?.children.length).toBe(1);
	});
	expect(shown).not.toHaveBeenCalled();
});

it("both connection legs refused say why once", async () => {
	const shown = vi.spyOn(Dialog.prototype, "show");
	stubUserSettings();
	captureRequests(API + "/users/@me/connections", refused);
	captureRequests(API + "/connections", refused);
	await openConnections();

	await vi.waitFor(() => expect(document.body.textContent).toContain(I18n.requestFailed("boom")));
	expect(document.body.textContent!.split(I18n.requestFailed("boom")).length - 1).toBe(1);
	expect(shown).not.toHaveBeenCalled();
});

it("a connections 200 of the wrong shape says the server's reason", async () => {
	stubUserSettings();
	captureRequests(API + "/users/@me/connections", () => Response.json({message: "capped"}));
	await openConnections();

	await vi.waitFor(() => expect(document.body.textContent).toContain(I18n.requestFailed("capped")));
});

it("a connections list with a null entry still lists the instance's types", async () => {
	stubUserSettings();
	captureRequests(API + "/users/@me/connections", () => Response.json([null]));
	await openConnections();

	await vi.waitFor(() =>
		expect(document.querySelector(".connection-container")?.children.length).toBe(1),
	);
});

it("a connections map with a null value doesn't stop the other types from listing", async () => {
	stubUserSettings();
	captureRequests(API + "/connections", () =>
		Response.json({github: {enabled: true}, tumblr: null}),
	);
	await openConnections();

	await vi.waitFor(() =>
		expect(document.querySelector(".connection-container")?.children.length).toBe(1),
	);
});

it("a connections entry with a non-string icon_url doesn't stop the other types from listing", async () => {
	stubUserSettings();
	// Pre-fix tumblr's draw throws at cssUrl (url.replace on 42) and aborts the draw
	// mid-list, so the container never reaches both rows.
	captureRequests(API + "/connections", () =>
		Response.json({tumblr: {enabled: true, icon_url: 42}, github: {enabled: true}}),
	);
	await openConnections();

	await vi.waitFor(() =>
		expect(document.querySelector(".connection-container")?.children.length).toBe(2),
	);
});

it("connections entries keyed like inherited members don't draw rows", async () => {
	stubUserSettings();
	captureRequests(API + "/connections", () =>
		Response.json({
			github: {enabled: true},
			constructor: {enabled: true},
			toString: {enabled: true},
		}),
	);
	await openConnections();

	await vi.waitFor(() =>
		expect(document.querySelector(".connection-container")?.children.length).toBe(1),
	);
});

it("a truthy non-boolean enabled doesn't draw a clickable row", async () => {
	stubUserSettings();
	captureRequests(API + "/connections", () =>
		Response.json({ebay: {enabled: "false"}, github: {enabled: true}}),
	);
	await openConnections();

	const rows = await vi.waitFor(() => {
		const els = [...document.querySelectorAll<HTMLElement>(".connection-container > div")];
		expect(els).toHaveLength(2);
		return els;
	});
	const disabled = new Map(rows.map((r) => [r.textContent, r.classList.contains("disabled")]));
	expect(disabled.get("Ebay")).toBe(true);
	expect(disabled.get("Github")).toBe(false);
});

it("enabled connections list before disabled ones, insertion order within each class", async () => {
	stubUserSettings();
	captureRequests(API + "/connections", () =>
		Response.json({
			tumblr: {enabled: true},
			reddit: {enabled: false},
			github: {enabled: true},
		}),
	);
	await openConnections();

	const rows = await vi.waitFor(() => {
		const els = [...document.querySelectorAll<HTMLElement>(".connection-container > div")];
		expect(els).toHaveLength(3);
		return els;
	});
	expect(rows.map((r) => r.textContent)).toEqual(["Tumblr", "Github", "Reddit"]);
});

it("a later good connections answer clears the note", async () => {
	stubUserSettings();
	captureRequests(API + "/users/@me/connections", refused);
	const u = await openConnections();
	await vi.waitFor(() => expect(document.body.textContent).toContain(I18n.requestFailed("boom")));

	let reread = false;
	captureRequests(API + "/users/@me/connections", () => {
		reread = true;
		return Response.json([]);
	});
	u.conectionChange();

	// The re-read empties the panel first, so wait for its answer to be drawn: only then
	// does the note's absence say anything.
	await vi.waitFor(() => {
		expect(reread).toBe(true);
		expect(document.querySelector(".connection-container")?.children.length).toBe(1);
	});
	await new Promise((r) => setTimeout(r, 50));
	expect(document.body.textContent).not.toContain(I18n.requestFailed("boom"));
});

it("an older connections read arriving late doesn't draw its rows twice", async () => {
	stubUserSettings();
	let answerFirst!: (res: Response) => void;
	let reads = 0;
	captureRequests(API + "/users/@me/connections", () => {
		++reads;
		return reads === 1 ? new Promise<Response>((r) => (answerFirst = r)) : Response.json([]);
	});
	const u = await openConnections();
	await vi.waitFor(() => expect(reads).toBe(1));
	u.conectionChange();
	await vi.waitFor(() =>
		expect(document.querySelector(".connection-container")?.children.length).toBe(1),
	);
	answerFirst(Response.json([]));
	await drain();
	expect(document.querySelector(".connection-container")?.children.length).toBe(1);
});

it("a refused connection authorize click says why and opens no window", async () => {
	stubUserSettings();
	captureRequests(API + "/connections/github/authorize", refused);
	const {open, row} = await connectionRow();

	row.click();
	await new Promise((r) => setTimeout(r, 50));

	expect(open).not.toHaveBeenCalled();
	expect(document.body.textContent).toContain(I18n.requestFailed("boom"));
});

it("an offline connection authorize click says the network failed and opens no window", async () => {
	stubUserSettings();
	captureRequests(API + "/connections/github/authorize", () =>
		Promise.reject(new TypeError("offline")),
	);
	const {open, row} = await connectionRow();

	row.click();
	await new Promise((r) => setTimeout(r, 50));

	expect(open).not.toHaveBeenCalled();
	expect(document.body.textContent).toContain(I18n.requestFailed("offline"));
});

it("an accepted connection authorize click opens the external authorize URL", async () => {
	stubUserSettings();
	captureRequests(API + "/connections/github/authorize", () =>
		Response.json({url: "https://x.test/a"}),
	);
	const {open, row} = await connectionRow();

	row.click();
	await new Promise((r) => setTimeout(r, 50));

	expect(open).toHaveBeenCalledTimes(1);
	expect(open).toHaveBeenCalledWith("https://x.test/a", "_blank", "noopener noreferrer");
});

it("a refused registration-token creation says why and leaves the output empty", async () => {
	const buttons = captureButtons();
	// The output pre mounts with the instance-management suboptions, not the document:
	// catch it where the pane hands it over.
	const pres: HTMLPreElement[] = [];
	const realArea = Options.prototype.addHTMLArea;
	vi.spyOn(Options.prototype, "addHTMLArea").mockImplementation(function (
		this: InstanceType<typeof Options>,
		...args: [HTMLElement | (() => HTMLElement), ...unknown[]]
	) {
		if (args[0] instanceof HTMLPreElement) pres.push(args[0]);
		return realArea.apply(this, args as never);
	});
	stubUserSettings();
	// captureRequests keys origin+pathname only - the query string never matches.
	captureRequests(API + "/auth/generate-registration-tokens", refused);
	const u = settingsUser(["CREATE_REGISTRATION_TOKENS"]);

	await u.showusersettings().catch(() => {});
	buttons.get(I18n.manageInstance.createTokens())!();
	const create = buttons.get(I18n.manageInstance.create())!;
	await Promise.resolve(create()).catch(() => {});

	expect(document.body.textContent).toContain(I18n.requestFailed("boom"));
	expect(pres.map((p) => p.textContent)).toEqual([""]);
});

it("a refused instance-policy GET says why", async () => {
	const shown = vi.spyOn(Dialog.prototype, "show");
	stubUserSettings();
	captureRequests(API + "/policies/instance/", refused);
	const u = settingsUser();

	await u.showusersettings().catch(() => {});
	[...document.querySelectorAll<HTMLButtonElement>(".SettingsButton")]
		.find((b) => b.textContent === I18n.instanceInfo.name())!
		.click();

	await vi.waitFor(() => expect(document.body.textContent).toContain(I18n.requestFailed("boom")));
	expect(shown).not.toHaveBeenCalled();
});

it("an instance-policy GET that never arrived says the network failed", async () => {
	const shown = vi.spyOn(Dialog.prototype, "show");
	stubUserSettings();
	captureRequests(API + "/policies/instance/", () => Promise.reject(new TypeError("offline")));
	const u = settingsUser();

	await u.showusersettings().catch(() => {});
	[...document.querySelectorAll<HTMLButtonElement>(".SettingsButton")]
		.find((b) => b.textContent === I18n.instanceInfo.name())!
		.click();

	await vi.waitFor(() =>
		expect(document.body.textContent).toContain(I18n.requestFailed("offline")),
	);
	expect(shown).not.toHaveBeenCalled();
});

it("an instance-policy 200 that isn't JSON says why", async () => {
	stubUserSettings();
	captureRequests(API + "/policies/instance/", () => new Response("<html>", {status: 200}));
	const u = settingsUser();

	await u.showusersettings().catch(() => {});
	[...document.querySelectorAll<HTMLButtonElement>(".SettingsButton")]
		.find((b) => b.textContent === I18n.instanceInfo.name())!
		.click();

	await vi.waitFor(() =>
		expect(document.body.textContent).toContain(I18n.requestFailed("HTTP 200")),
	);
});

it("an instance-policy 200 that's a bare string says why", async () => {
	stubUserSettings();
	captureRequests(API + "/policies/instance/", () => Response.json("nope"));
	const u = settingsUser();

	await u.showusersettings().catch(() => {});
	[...document.querySelectorAll<HTMLButtonElement>(".SettingsButton")]
		.find((b) => b.textContent === I18n.instanceInfo.name())!
		.click();

	await vi.waitFor(() =>
		expect(document.body.textContent).toContain(I18n.requestFailed("HTTP 200")),
	);
});

it("an instance-policy 200 that's an array says why", async () => {
	stubUserSettings();
	captureRequests(API + "/policies/instance/", () => Response.json([]));
	const u = settingsUser();

	await u.showusersettings().catch(() => {});
	[...document.querySelectorAll<HTMLButtonElement>(".SettingsButton")]
		.find((b) => b.textContent === I18n.instanceInfo.name())!
		.click();

	await vi.waitFor(() =>
		expect(document.body.textContent).toContain(I18n.requestFailed("HTTP 200")),
	);
});

it("an instance-policy 200 without a string instanceName draws no undefined title and keeps the stats button", async () => {
	stubUserSettings();
	captureRequests(API + "/policies/instance/", () => Response.json({}));
	const u = settingsUser();

	await u.showusersettings().catch(() => {});
	[...document.querySelectorAll<HTMLButtonElement>(".SettingsButton")]
		.find((b) => b.textContent === I18n.instanceInfo.name())!
		.click();

	const stats = await vi.waitFor(() => {
		const b = [...document.querySelectorAll<HTMLButtonElement>(".settingsHTMLArea button")].find(
			(el) => el.textContent === I18n.instInfo(),
		);
		expect(b).not.toBeUndefined();
		return b;
	});
	expect(stats).toBeDefined();
	expect(
		[...document.querySelectorAll(".settingsHTMLArea *")].map((e) => e.textContent),
	).not.toContain("undefined");
});

it("an instance-policy 200 with non-string truthy link/email fields skips them without throwing or drawing [object Object] (TASK-33)", async () => {
	const unhandled = vi.fn((e: PromiseRejectionEvent) => e.preventDefault());
	window.addEventListener("unhandledrejection", unhandled);
	onTestFinished(() => window.removeEventListener("unhandledrejection", unhandled));
	stubUserSettings();
	captureRequests(API + "/policies/instance/", () =>
		Response.json({
			instanceName: "ValidName",
			correspondenceEmail: {toString: 0},
			tosPage: {nested: true},
			publicUrl: {toString: 0},
			frontPage: {nested: true},
		}),
	);
	const u = settingsUser();

	await u.showusersettings().catch(() => {});
	[...document.querySelectorAll<HTMLButtonElement>(".SettingsButton")]
		.find((b) => b.textContent === I18n.instanceInfo.name())!
		.click();

	await vi.waitFor(() => {
		const b = [...document.querySelectorAll<HTMLButtonElement>(".settingsHTMLArea button")].find(
			(el) => el.textContent === I18n.instInfo(),
		);
		expect(b).not.toBeUndefined();
	});
	const areaText = document.querySelector(".settingsHTMLArea")?.textContent ?? "";
	expect(areaText).toContain("ValidName");
	expect(areaText).not.toContain("[object Object]");
	expect(document.querySelector('.settingsHTMLArea a[href^="mailto:"]')).toBeNull();
	expect(unhandled).not.toHaveBeenCalled();
});

it("an instance-connection-types GET that never arrived says why and still mounts the pane", async () => {
	const shown = vi.spyOn(Dialog.prototype, "show");
	stubUserSettings();
	captureRequests(API + "/connections", () => Promise.reject(new TypeError("offline")));
	await openConnections();
	await vi.waitFor(() => {
		expect(document.body.textContent).toContain(I18n.requestFailed("offline"));
		expect(document.querySelector(".connection-container")).not.toBeNull();
	});
	expect(shown).not.toHaveBeenCalled();
});

it("an instance-connection-types 200 that isn't JSON says why", async () => {
	stubUserSettings();
	captureRequests(API + "/connections", () => new Response("<html>", {status: 200}));
	await openConnections();

	await vi.waitFor(() =>
		expect(document.body.textContent).toContain(I18n.requestFailed("HTTP 200")),
	);
});

it("an instance-connection-types 200 that's a list says why", async () => {
	stubUserSettings();
	captureRequests(API + "/connections", () => Response.json([]));
	await openConnections();

	await vi.waitFor(() =>
		expect(document.body.textContent).toContain(I18n.requestFailed("HTTP 200")),
	);
});

it("an account connection with a non-string {toString: 0} name still mounts the connections list without throwing (TASK-33)", async () => {
	const unhandled = vi.fn((e: PromiseRejectionEvent) => e.preventDefault());
	window.addEventListener("unhandledrejection", unhandled);
	onTestFinished(() => window.removeEventListener("unhandledrejection", unhandled));
	stubUserSettings();
	captureRequests(API + "/connections", () =>
		Response.json({github: {enabled: true}, steam: {enabled: true}}),
	);
	captureRequests(API + "/users/@me/connections", () =>
		Response.json([
			{type: "steam", id: "1", name: {toString: 0}, visibility: 1},
			{type: "github", id: "2", name: "octocat", visibility: 1},
		]),
	);
	await openConnections();

	await vi.waitFor(() => expect(document.querySelectorAll(".actConnectionDiv").length).toBe(2));
	expect(document.body.textContent).toContain("octocat");
	expect(unhandled).not.toHaveBeenCalled();
});

it("a registration-token answer that isn't JSON says why and leaves the output empty", async () => {
	const buttons = captureButtons();
	const pres: HTMLPreElement[] = [];
	const realArea = Options.prototype.addHTMLArea;
	vi.spyOn(Options.prototype, "addHTMLArea").mockImplementation(function (
		this: InstanceType<typeof Options>,
		...args: [HTMLElement | (() => HTMLElement), ...unknown[]]
	) {
		if (args[0] instanceof HTMLPreElement) pres.push(args[0]);
		return realArea.apply(this, args as never);
	});
	stubUserSettings();
	captureRequests(API + "/auth/generate-registration-tokens", () => new Response("<html>"));
	const u = settingsUser(["CREATE_REGISTRATION_TOKENS"]);

	await u.showusersettings().catch(() => {});
	buttons.get(I18n.manageInstance.createTokens())!();
	const create = buttons.get(I18n.manageInstance.create())!;
	await Promise.resolve(create()).catch(() => {});

	expect(document.body.textContent).toContain(I18n.requestFailed("HTTP 200"));
	expect(pres.map((p) => p.textContent)).toEqual([""]);
});

it("a bot-manager answer that isn't JSON says why and alerts nothing", async () => {
	captureRequests(API + "/applications/a1", () => new Response("<html>"));
	const alerted = vi.spyOn(window, "alert").mockImplementation(() => {});
	const u = appUser();

	await u.manageBot("a1", new Dialog("").options as never).catch(() => {});

	expect(document.body.textContent).toContain(I18n.requestFailed("HTTP 200"));
	expect(alerted).not.toHaveBeenCalled();
});

it("a refused application GET says why and builds no application form", async () => {
	captureRequests(API + "/applications/a1", refused);
	const addSubForm = vi.spyOn(Options.prototype, "addSubForm");
	const u = appUser();

	await u.manageApplication("a1", new Dialog("").options, () => {}).catch(() => {});

	expect(document.body.textContent).toContain(I18n.requestFailed("boom"));
	expect(addSubForm).not.toHaveBeenCalled();
});

it("a refused application GET in the bot manager says why and alerts nothing", async () => {
	captureRequests(API + "/applications/a1", refused);
	const alerted = vi.spyOn(window, "alert").mockImplementation(() => {});
	const addSubForm = vi.spyOn(Options.prototype, "addSubForm");
	const u = appUser();

	await u.manageBot("a1", new Dialog("").options as never).catch(() => {});

	expect(document.body.textContent).toContain(I18n.requestFailed("boom"));
	expect(alerted).not.toHaveBeenCalled();
	expect(addSubForm).not.toHaveBeenCalled();
});

/** Opens the user settings, mounts the account-security tab and fires the passkey-list GET. */
async function openPasskeyList() {
	const u = settingsUser();
	await u.showusersettings().catch(() => {});
	[...document.querySelectorAll<HTMLButtonElement>(".SettingsButton")]
		.find((b) => b.textContent === I18n.localuser.accountSettings())!
		.click();
	const manage = await vi.waitFor(() => {
		const b = [...document.querySelectorAll<HTMLButtonElement>("button")].find(
			(b) => b.textContent === I18n.webauth.manage(),
		);
		expect(b).not.toBeUndefined();
		return b;
	});
	manage!.click();
}

it("a refused passkey-list GET says why instead of an empty panel", async () => {
	stubUserSettings();
	captureRequests(API + "/users/@me/mfa/webauthn/credentials", refused);

	await openPasskeyList();

	await vi.waitFor(() => expect(document.body.textContent).toContain(I18n.requestFailed("boom")));
});

it("a passkey-list GET that never arrived says the network failed", async () => {
	stubUserSettings();
	captureRequests(API + "/users/@me/mfa/webauthn/credentials", () =>
		Promise.reject(new TypeError("offline")),
	);

	await openPasskeyList();

	await vi.waitFor(() =>
		expect(document.body.textContent).toContain(I18n.requestFailed("offline")),
	);
});

it("a passkey-list answer that isn't JSON says why", async () => {
	stubUserSettings();
	captureRequests(API + "/users/@me/mfa/webauthn/credentials", () => new Response("<html>"));

	await openPasskeyList();

	await vi.waitFor(() =>
		expect(document.body.textContent).toContain(I18n.requestFailed("HTTP 200")),
	);
});

/** Opens the user settings and mounts the developer-portal section (sections mount on click). */
async function openDevPortal() {
	const u = settingsUser();
	await u.showusersettings().catch(() => {});
	const tab = [...document.querySelectorAll<HTMLButtonElement>(".SettingsButton")].find(
		(b) => b.textContent === I18n.localuser.devPortal(),
	);
	expect(tab).not.toBeUndefined();
	tab!.click();
}

it("a refused applications GET says so inside the panel instead of modal-spamming Settings", async () => {
	stubUserSettings();
	captureRequests(API + "/applications", refused);

	await openDevPortal();

	// Exact text: the note must be requestFailed(refusalText) ONCE — refusalText already
	// wraps, and a doubled wrap passes any toContain check.
	await vi.waitFor(() =>
		expect(document.querySelector("#app-list-container p")!.textContent).toBe(
			I18n.requestFailed("boom"),
		),
	);
});

it("a refused teams GET degrades quietly: apps still list, Create App stays", async () => {
	stubUserSettings();
	captureRequests(API + "/teams", refused);
	captureRequests(API + "/applications", () =>
		Response.json([{id: "a1", name: "Listed App", bot: false, icon: null, cover_image: null}]),
	);

	await openDevPortal();

	await vi.waitFor(() =>
		expect(document.querySelector("#app-list-container")!.textContent).toContain("Listed App"),
	);
	// No dialog anywhere: the teams list only feeds one Create App <select>.
	expect(document.body.textContent).not.toContain(I18n.requestFailed("boom"));
	expect(
		[...document.querySelectorAll("button")].some(
			(b) => b.textContent === I18n.localuser.createApp(),
		),
	).toBe(true);
});

it("a teams GET that never arrived degrades the same way", async () => {
	stubUserSettings();
	captureRequests(API + "/teams", () => Promise.reject(new TypeError("offline")));
	captureRequests(API + "/applications", () =>
		Response.json([{id: "a1", name: "Listed App", bot: false, icon: null, cover_image: null}]),
	);

	await openDevPortal();

	await vi.waitFor(() =>
		expect(document.querySelector("#app-list-container")!.textContent).toContain("Listed App"),
	);
	expect(document.body.textContent).not.toContain(I18n.requestFailed("offline"));
});

it("a teams answer that isn't an array degrades the same way", async () => {
	stubUserSettings();
	captureRequests(API + "/teams", () => Response.json({error: "nope"}));
	captureRequests(API + "/applications", () =>
		Response.json([{id: "a1", name: "Listed App", bot: false, icon: null, cover_image: null}]),
	);

	await openDevPortal();

	await vi.waitFor(() =>
		expect(document.querySelector("#app-list-container")!.textContent).toContain("Listed App"),
	);
	// Quiet like its siblings: no message in the body, and "HTTP 200" shows nowhere; Create App stays.
	expect(document.body.textContent).not.toContain(I18n.requestFailed("HTTP 200"));
	expect(
		[...document.querySelectorAll("button")].some(
			(b) => b.textContent === I18n.localuser.createApp(),
		),
	).toBe(true);
});

/** Opens the dev portal, clicks Create App and returns the team select's options. */
async function createAppTeamOptions() {
	await openDevPortal();
	const create = await vi.waitFor(() => {
		const b = [...document.querySelectorAll("button")].find(
			(b) => b.textContent === I18n.localuser.createApp(),
		);
		expect(b).not.toBeUndefined();
		return b!;
	});
	create.click();
	return vi.waitFor(() => {
		const options = [...document.querySelectorAll(".settingsHTMLArea select option")].map(
			(o) => o.textContent,
		);
		expect(options.length).toBeGreaterThan(0);
		return options;
	});
}

it("a teams answer lists its teams in the Create App form after the personal one", async () => {
	stubUserSettings();
	captureRequests(API + "/teams", () => Response.json([{name: "Team X"}]));

	const options = await createAppTeamOptions();

	expect(options).toEqual([I18n.localuser.personalTeam(), "Team X"]);
});

it("a refused teams answer that still carries an array lists none of it", async () => {
	stubUserSettings();
	captureRequests(API + "/teams", () => Response.json([{name: "Ghost"}], {status: 500}));

	const options = await createAppTeamOptions();

	expect(options).toEqual([I18n.localuser.personalTeam()]);
});

it("an applications answer that isn't an array says so inside the panel", async () => {
	stubUserSettings();
	captureRequests(API + "/applications", () => Response.json({error: "nope"}));

	await openDevPortal();

	// No message in the body, so refusalText gives the status.
	await vi.waitFor(() =>
		expect(document.querySelector("#app-list-container p")!.textContent).toBe(
			I18n.requestFailed("HTTP 200"),
		),
	);
});

it("an applications 200 carrying an error message says that message inside the panel", async () => {
	stubUserSettings();
	captureRequests(API + "/applications", () => Response.json({message: "apps off"}));

	await openDevPortal();

	await vi.waitFor(() =>
		expect(document.querySelector("#app-list-container p")!.textContent).toBe(
			I18n.requestFailed("apps off"),
		),
	);
});

it("an application answer that isn't JSON says why and builds no application form", async () => {
	captureRequests(API + "/applications/a1", () => new Response("<html>"));
	const addSubForm = vi.spyOn(Options.prototype, "addSubForm");
	const u = appUser();

	await u.manageApplication("a1", new Dialog("").options, () => {}).catch(() => {});

	// Not JSON, so refusalText gives the status.
	expect(document.body.textContent).toContain(I18n.requestFailed("HTTP 200"));
	expect(addSubForm).not.toHaveBeenCalled();
});

it("an application answer without a name says why and builds no application form", async () => {
	captureRequests(API + "/applications/a1", () => Response.json(true));
	const addSubForm = vi.spyOn(Options.prototype, "addSubForm");
	const u = appUser();

	await u.manageApplication("a1", new Dialog("").options, () => {}).catch(() => {});

	expect(document.body.textContent).toContain(I18n.requestFailed("HTTP 200"));
	expect(addSubForm).not.toHaveBeenCalled();
});

it("an application 200 carrying an error message says that message and builds no application form", async () => {
	captureRequests(API + "/applications/a1", () => Response.json({message: "no app"}));
	const addSubForm = vi.spyOn(Options.prototype, "addSubForm");
	const u = appUser();

	await u.manageApplication("a1", new Dialog("").options, () => {}).catch(() => {});

	expect(document.body.textContent).toContain(I18n.requestFailed("no app"));
	expect(addSubForm).not.toHaveBeenCalled();
});

it("a bot-manager 200 carrying an error message says that message and alerts nothing", async () => {
	captureRequests(API + "/applications/a1", () => Response.json({message: "no bot app"}));
	const alerted = vi.spyOn(window, "alert").mockImplementation(() => {});
	const u = appUser();

	await u.manageBot("a1", new Dialog("").options as never).catch(() => {});

	expect(document.body.textContent).toContain(I18n.requestFailed("no bot app"));
	expect(alerted).not.toHaveBeenCalled();
});

/** Opens a MANAGE_GUILD member's settings, the widget GET answering `widget`, and the section. */
function openWidget(widget: () => Response | Promise<Response>) {
	captureRequests(API + "/guilds/g1/welcome-screen", () => Response.json({enabled: false}));
	captureRequests(API + "/guilds/g1/invites", () => Response.json([]));
	captureRequests(API + "/guilds/g1/templates", () => Response.json([]));
	captureRequests(API + "/guilds/g1/widget", widget);
	guild(["MANAGE_GUILD"]).generateSettings();
	const tab = [...document.querySelectorAll<HTMLButtonElement>(".SettingsButton")].find(
		(b) => b.textContent === I18n.widget(),
	);
	expect(tab).not.toBeUndefined();
	tab!.click();
}

it("an accepted widget GET builds the widget form (the control)", async () => {
	openWidget(() => Response.json({enabled: true, channel_id: null}));

	await vi.waitFor(() => expect(document.body.textContent).toContain(I18n.widgetEnabled()));
});

it("a refused widget GET says why in the widget section and builds no form from the error body", async () => {
	openWidget(refused);

	await vi.waitFor(() => expect(document.body.textContent).toContain(I18n.requestFailed("boom")));
	expect(document.body.textContent).not.toContain(I18n.widgetEnabled());
});

it("a widget GET that never arrived says the network failed and builds no form", async () => {
	openWidget(() => Promise.reject(new TypeError("offline")));

	await vi.waitFor(() =>
		expect(document.body.textContent).toContain(I18n.requestFailed("offline")),
	);
	expect(document.body.textContent).not.toContain(I18n.widgetEnabled());
});

it("a widget answer that isn't JSON says why and builds no form", async () => {
	openWidget(() => new Response("<html>"));

	// Not JSON, so refusalText gives the status.
	await vi.waitFor(() =>
		expect(document.body.textContent).toContain(I18n.requestFailed("HTTP 200")),
	);
	expect(document.body.textContent).not.toContain(I18n.widgetEnabled());
});

it("a widget answer without an enabled flag says why and builds no form", async () => {
	openWidget(() => Response.json({channel_id: null}));

	await vi.waitFor(() =>
		expect(document.body.textContent).toContain(I18n.requestFailed("HTTP 200")),
	);
	expect(document.body.textContent).not.toContain(I18n.widgetEnabled());
});

it("a widget 200 carrying an error message says that message and builds no form", async () => {
	openWidget(() => Response.json({message: "disabled"}));

	await vi.waitFor(() =>
		expect(document.body.textContent).toContain(I18n.requestFailed("disabled")),
	);
	expect(document.body.textContent).not.toContain(I18n.widgetEnabled());
});

/**
 * Opens a stickers manager's guild settings, presses Upload stickers and fills the dialog's
 * form with a valid sticker: the form is ready to submit.
 */
function stickerForm() {
	const buttons = captureButtons();
	const realAddForm = Options.prototype.addForm;
	let form = undefined as ReturnType<typeof realAddForm> | undefined;
	vi.spyOn(Options.prototype, "addForm").mockImplementation(function (
		this: InstanceType<typeof Options>,
		...args: Parameters<typeof realAddForm>
	) {
		form = realAddForm.apply(this, args);
		return form;
	});
	const g = Object.assign(guild(["MANAGE_GUILD_EXPRESSIONS"]), {emojis: [], stickers: []});
	g.generateSettings();
	// The dialog's form is the last one made: the build's own come before the click.
	buttons.get(I18n.sticker.upload())!();
	const input = (name: string) => form!.names.get(name) as unknown as {value: unknown};
	const files = new DataTransfer();
	files.items.add(new File(["x"], "s.png", {type: "image/png"}));
	input("file").value = files.files;
	input("name").value = "cat";
	input("tags").value = {emoji: "😀"};
	return form!;
}

it("a sticker upload answered with a non-JSON error page says so on the file field", async () => {
	captureRequests(
		API + "/guilds/g1/stickers",
		() => new Response("<html>bad gateway</html>", {status: 502}),
	);
	const form = stickerForm();

	await form.submit();

	expect(document.querySelector(".suberror")?.textContent).toBe(I18n.requestFailed("HTTP 502"));
});

it("a sticker upload that never arrived says the network failed on the file field", async () => {
	captureRequests(API + "/guilds/g1/stickers", () => Promise.reject(new TypeError("offline")));
	const form = stickerForm();

	await form.submit();

	expect(document.querySelector(".suberror")?.textContent).toBe(I18n.requestFailed("offline"));
});

it("a refused sticker upload still shows the server's own message on the file field", async () => {
	captureRequests(API + "/guilds/g1/stickers", () =>
		Response.json({message: "Missing Permissions"}, {status: 403}),
	);
	const form = stickerForm();

	await form.submit();

	expect(document.querySelector(".suberror")?.textContent).toBe("Missing Permissions");
});

it("a sticker upload refused with 50035 shows the field error on the file field", async () => {
	captureRequests(API + "/guilds/g1/stickers", () =>
		Response.json(
			{
				code: 50035,
				message: "Invalid Form Body",
				errors: {file: {_errors: [{message: "too big"}]}},
			},
			{status: 400},
		),
	);
	const form = stickerForm();

	await form.submit();

	expect(document.querySelector(".suberror")?.textContent).toBe("too big");
});
