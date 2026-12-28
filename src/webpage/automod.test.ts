import {afterEach, describe, expect, it, vi} from "vitest";
// @ts-expect-error Vite ?inline CSS import
import themesCss from "./themes.css?inline";
// @ts-expect-error Vite ?inline CSS import
import styleCss from "./public/style.css?inline";

// Entry-order import: localuser must evaluate before other app modules.
await import("./localuser");
const {Guild} = await import("./guild");
const {Channel} = await import("./channel");
const {Message} = await import("./message");
const {I18n} = await import("./i18n");
const {
	AUTOMOD_ACTION_ALERT,
	AUTOMOD_ACTION_BLOCK,
	AUTOMOD_ACTION_TIMEOUT,
	AUTOMOD_TRIGGER_KEYWORD,
	AUTOMOD_TRIGGER_MENTION_SPAM,
	MAX_ALLOW_LIST,
	MAX_KEYWORD_FILTER,
	isDeletedAlertChannelError,
	isMissingPermissionsError,
	makeAutomodSettings,
	parseKeywordLines,
	validateKeywordList,
} = await import("./automod");
const {automodRefusalText, isAutomodRefusal, refusalText, serverReason} =
	await import("./utils/refusalText");
const {isolate} = await import("./utils/bidi");

await I18n.done;

const API = "http://automod.test/api/v9";

interface MockReq {
	url: string;
	method: string;
	json: unknown;
}

function mockApiFetch(handler: (req: MockReq) => Response | Promise<Response>): MockReq[] {
	const log: MockReq[] = [];
	const origFetch = globalThis.fetch;
	vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
		const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
		if (!url.startsWith(API)) return origFetch(input, init);
		const method = (init?.method ?? "GET").toUpperCase();
		let json: unknown = undefined;
		if (typeof init?.body === "string" && init.body) {
			try {
				json = JSON.parse(init.body);
			} catch {}
		}
		const rec: MockReq = {url, method, json};
		log.push(rec);
		return handler(rec);
	});
	return log;
}

afterEach(() => {
	vi.restoreAllMocks();
	document.body.innerHTML = "";
	document.head.querySelectorAll("style[data-automod-test]").forEach((s) => s.remove());
	document.body.className = "";
});

function makeGuild(perms: string[] = ["MANAGE_GUILD", "MODERATE_MEMBERS"]) {
	const localuser = {
		info: {api: API, cdn: "http://cdn.test"},
		lookingguild: null,
		instanceConfig: undefined,
		channelfocus: null as unknown,
		favorites: {addReactEmoji: vi.fn()},
		messageLimit: 2000,
		rebuildGen: 0,
		channelids: new Map(),
	};
	return Object.assign(Object.create(Guild.prototype), {
		id: "g1",
		headers: {},
		owner: localuser,
		properties: {
			name: "AutoMod Server",
			icon: null,
			banner: null,
			discovery_splash: null,
			features: [],
			system_channel_flags: 0,
			system_channel_id: null,
			rules_channel_id: null,
			default_message_notifications: 0,
			verification_level: 0,
		},
		channels: [
			{id: "c-text", name: "general", type: 0, isThread: () => false},
			{id: "c-news", name: "announcements", type: 5, isThread: () => false},
			{id: "c-voice", name: "lobby", type: 2, isThread: () => false},
			{id: "c-cat", name: "Info", type: 4, isThread: () => false},
			{id: "c-thread", name: "a-thread", type: 11, isThread: () => true},
		],
		roles: [
			{id: "g1", name: "@everyone", position: 0},
			{id: "r-mod", name: "Moderators", position: 2},
			{id: "r-vip", name: "VIP", position: 1},
		],
		roleids: new Map(),
		emojis: [],
		stickers: [],
		member: {hasPermission: (perm: string) => perms.includes(perm)},
	}) as InstanceType<typeof Guild>;
}

function parseRgb(color: string): [number, number, number] {
	const m = color.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
	if (!m) throw new Error(`unexpected color: ${color}`);
	return [Number(m[1]), Number(m[2]), Number(m[3])];
}

function relativeLuminance([r, g, b]: [number, number, number]): number {
	const lin = [r, g, b].map((c) => {
		const s = c / 255;
		return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
	});
	return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
}

function contrastRatio(fg: string, bg: string): number {
	const l1 = relativeLuminance(parseRgb(fg));
	const l2 = relativeLuminance(parseRgb(bg));
	return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

describe("AutoMod validation and error classifiers", () => {
	it("parses and validates keyword and allow-list entries against server contract limits", () => {
		expect(parseKeywordLines("  foo \n\n*bar*\r\n  ")).toEqual(["foo", "*bar*"]);

		expect(validateKeywordList(["word", "word*", "*word", "*word*"], 1000, "Blocked")).toBeNull();
		expect(validateKeywordList(["*"], 1000, "Blocked")).toContain("*");
		expect(validateKeywordList([" *  ** "], 1000, "Blocked")).toContain("*");
		expect(validateKeywordList(["a".repeat(60)], 1000, "Blocked")).toBeNull();
		expect(validateKeywordList(["a".repeat(61)], 1000, "Blocked")).toContain("60");
		expect(
			validateKeywordList(
				Array.from({length: MAX_KEYWORD_FILTER + 1}, () => "ok"),
				MAX_KEYWORD_FILTER,
				"Blocked",
			),
		).toContain("1000");
		expect(
			validateKeywordList(
				Array.from({length: MAX_ALLOW_LIST + 1}, () => "ok"),
				MAX_ALLOW_LIST,
				"Allowed",
			),
		).toContain("100");
	});

	it("detects deleted alert channel errors in both nested and flat forms and 403 50013", () => {
		expect(
			isDeletedAlertChannelError({
				code: 50035,
				errors: {actions: {0: {metadata: {channel_id: {_errors: [{message: "Unknown Channel"}]}}}}},
			}),
		).toBe(true);
		expect(
			isDeletedAlertChannelError({
				code: 50035,
				errors: {"actions.1.metadata.channel_id": {_errors: [{message: "Invalid"}]}},
			}),
		).toBe(true);
		expect(
			isDeletedAlertChannelError({
				code: 50035,
				errors: {name: {_errors: [{message: "Required"}]}},
			}),
		).toBe(false);

		expect(isMissingPermissionsError({code: 50013}, 403)).toBe(true);
		expect(isMissingPermissionsError({code: 50013}, 400)).toBe(false);
		expect(isMissingPermissionsError({code: 50009}, 403)).toBe(false);
	});
});

describe("AutoMod 200000 and 200001 member-facing refusal copy", () => {
	it("returns rule custom message verbatim as plain text (no requestFailed wrap) and falls back when blank", async () => {
		const rawCustom = "<b>No links here</b> — see #rules";
		const msgRes = Response.json({code: 200000, message: rawCustom}, {status: 400});
		expect(isAutomodRefusal({code: 200000, message: rawCustom})).toBe(true);
		expect(isAutomodRefusal({code: 200001, message: "Bad title"})).toBe(true);
		expect(isAutomodRefusal({code: 50035, message: "Invalid"})).toBe(false);

		expect(await refusalText(msgRes)).toBe(rawCustom);
		expect(serverReason({code: 200000, message: rawCustom})).toBe(rawCustom);

		const threadRes = Response.json(
			{code: 200001, message: "That thread title is blocked."},
			{status: 400},
		);
		expect(await refusalText(threadRes)).toBe("That thread title is blocked.");
		expect(automodRefusalText({code: 200000, message: ""})).toBe(I18n.automod.blockedMessage());
		expect(automodRefusalText({code: 200001, message: "   "})).toBe(
			I18n.automod.blockedThreadTitle(),
		);
	});

	it("shows 200000 custom message as plain text on refused message send and keeps draft via NotOk", async () => {
		const realbox = document.createElement("div");
		realbox.id = "realbox";
		document.body.append(realbox);

		const guild = makeGuild();
		const channel = Object.assign(Object.create(Channel.prototype), {
			id: "c-text",
			owner: guild,
			headers: {},
			makeFakeMessage: vi.fn(async () => ({progress: vi.fn(), failed: vi.fn(), void: vi.fn()})),
			slowmode: vi.fn(),
		}) as InstanceType<typeof Channel>;
		(guild.owner as unknown as {channelfocus: unknown}).channelfocus = channel;

		const custom = "<img src=x onerror=alert(1)> Please keep chat clean.";
		const origXHR = globalThis.XMLHttpRequest;
		globalThis.XMLHttpRequest = class {
			status = 0;
			response: unknown = null;
			responseType = "";
			timeout = 0;
			upload = {onprogress: null};
			onload: (() => void) | null = null;
			onerror: (() => void) | null = null;
			ontimeout: (() => void) | null = null;
			open() {}
			setRequestHeader() {}
			getAllResponseHeaders() {
				return "";
			}
			send() {
				this.status = 400;
				this.response = {code: 200000, message: custom};
				queueMicrotask(() => this.onload?.());
			}
		} as unknown as typeof XMLHttpRequest;

		try {
			const outcomes: string[] = [];
			await channel.sendMessage("blocked draft", {nonce: "n-200000"}, (outcome) => {
				outcomes.push(outcome);
				return true;
			});

			expect(outcomes).toEqual(["NotOk"]);
			const err = realbox.querySelector(".sendError")!;
			expect(err.textContent).toBe(custom);
			expect(err.querySelector("img")).toBeNull();
		} finally {
			globalThis.XMLHttpRequest = origXHR;
		}
	});

	it("shows 200000 custom message directly on refused message edit and keeps unsent edit in box", async () => {
		const guild = makeGuild();
		const channel = Object.assign(Object.create(Channel.prototype), {
			id: "c-text",
			owner: guild,
			headers: {},
			editing: null,
			messages: new Map(),
		}) as InstanceType<typeof Channel>;
		const message = Object.assign(Object.create(Message.prototype), {
			id: "m1",
			owner: channel,
			headers: {},
			content: {rawString: "original"},
			setEdit: vi.fn(),
			editSeq: 0,
			edit: vi.fn(async () =>
				Response.json({code: 200000, message: "No spoilers in edits."}, {status: 400}),
			),
		}) as InstanceType<typeof Message> & {editDraft?: string; setEdit: ReturnType<typeof vi.fn>};

		await message.saveEdit("spoiler text");
		expect(message.editDraft).toBe("spoiler text");
		expect(message.setEdit).toHaveBeenCalledTimes(1);
		expect(document.body.textContent).toContain("No spoilers in edits.");
		expect(document.body.textContent).not.toContain("That didn't go through");
	});
});

describe("Guild AutoMod settings UI", () => {
	it("is hidden without MANAGE_GUILD and lazy-loaded under Moderation with MANAGE_GUILD", async () => {
		const noPermGuild = makeGuild(["BAN_MEMBERS"]);
		noPermGuild.generateSettings();
		const hiddenTab = [...document.querySelectorAll<HTMLButtonElement>(".SettingsButton")].find(
			(b) => b.textContent === I18n.automod.title(),
		);
		expect(hiddenTab).toBeUndefined();

		document.body.innerHTML = "";
		const hits = mockApiFetch((req) => {
			if (req.url === `${API}/guilds/g1/auto-moderation/rules`) return Response.json([]);
			return Response.json({}, {status: 404});
		});
		const guild = makeGuild(["MANAGE_GUILD"]);
		guild.generateSettings();

		// Opening Server Settings lands on General; AutoMod has not fetched yet.
		expect(hits.filter((h) => h.url.endsWith("/auto-moderation/rules"))).toHaveLength(0);

		const tab = [...document.querySelectorAll<HTMLButtonElement>(".SettingsButton")].find(
			(b) => b.textContent === I18n.automod.title(),
		);
		expect(tab).toBeDefined();
		tab!.click();
		await vi.waitFor(() =>
			expect(hits.filter((h) => h.url.endsWith("/auto-moderation/rules"))).toHaveLength(1),
		);
	});

	it("creates a blocked words rule with explicit enabled, alert text/news channels only, and wildcard help", async () => {
		const guild = makeGuild(["MANAGE_GUILD", "MODERATE_MEMBERS"]);
		const posted: unknown[] = [];
		const reqs = mockApiFetch((req) => {
			if (req.method === "GET") return Response.json([]);
			posted.push(req.json);
			return Response.json({id: "rule-1", guild_id: "g1", ...(req.json as object)});
		});

		const root = makeAutomodSettings(guild);
		document.body.append(root);
		await vi.waitFor(() => {
			expect(reqs).toHaveLength(1);
			expect(
				root.querySelector<HTMLButtonElement>('[data-automod-action="add-keyword"]')?.disabled,
			).toBe(false);
		});

		// No regex, spam, preset, or profile rule creation buttons exist.
		const addButtons = [...root.querySelectorAll<HTMLButtonElement>(".automodToolbar button")];
		expect(addButtons).toHaveLength(2);
		expect(root.textContent?.toLowerCase()).not.toContain("regex");
		expect(root.textContent).toContain(I18n.automod.alwaysExempt());

		addButtons[0].click();
		expect(root.textContent).toContain("word*");
		expect(root.textContent).toContain("*word*");

		const nameInput = root.querySelector<HTMLInputElement>('input[type="text"]')!;
		const textareas = root.querySelectorAll<HTMLTextAreaElement>("textarea");
		nameInput.value = "Block bad words";
		textareas[0].value = "badword\n*spam*";
		textareas[1].value = "goodword";

		// Custom block message + enable Alert action + check alert select excludes voice/category/thread
		const customMsg = root.querySelectorAll<HTMLInputElement>('input[type="text"]')[1];
		customMsg.value = "Keep it civil";
		const checks = [...root.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')];
		const alertCheck = checks.find((c) =>
			c.parentElement?.textContent?.includes(I18n.automod.actionAlert()),
		)!;
		alertCheck.checked = true;
		alertCheck.dispatchEvent(new Event("change"));

		const alertSelect = root.querySelector<HTMLSelectElement>("select")!;
		const alertOptionValues = [...alertSelect.options].map((o) => o.value);
		expect(alertOptionValues).toEqual(["c-text", "c-news"]);
		alertSelect.value = "c-news";

		// Enable Timeout (visible because MODERATE_MEMBERS is held)
		const timeoutCheck = checks.find((c) =>
			c.parentElement?.textContent?.includes(I18n.automod.actionTimeout()),
		)!;
		expect(timeoutCheck).toBeDefined();
		timeoutCheck.checked = true;
		timeoutCheck.dispatchEvent(new Event("change"));

		// Exempt role & channel (excludes @everyone and threads)
		const modRoleCheck = checks.find((c) => c.parentElement?.textContent === "Moderators")!;
		expect(checks.find((c) => c.parentElement?.textContent === "@everyone")).toBeUndefined();
		modRoleCheck.checked = true;

		root.querySelector<HTMLButtonElement>('button[type="submit"]')!.click();
		await vi.waitFor(() => {
			expect(posted).toHaveLength(1);
			expect(root.textContent).toContain("Block bad words");
		});

		expect(posted[0]).toEqual({
			name: "Block bad words",
			event_type: 1,
			trigger_type: AUTOMOD_TRIGGER_KEYWORD,
			trigger_metadata: {
				keyword_filter: ["badword", "*spam*"],
				allow_list: ["goodword"],
			},
			actions: [
				{type: AUTOMOD_ACTION_BLOCK, metadata: {custom_message: "Keep it civil"}},
				{type: AUTOMOD_ACTION_ALERT, metadata: {channel_id: "c-news"}},
				{type: AUTOMOD_ACTION_TIMEOUT, metadata: {duration_seconds: 60}},
			],
			enabled: true,
			exempt_roles: ["r-mod"],
			exempt_channels: [],
		});
		expect(root.textContent).toContain("Block bad words");
	});

	it("creates a mention limit rule without mention_raid_protection_enabled and enforces 6/1 caps", async () => {
		const existing = [
			...Array.from({length: 6}, (_, i) => ({
				id: `kw-${i}`,
				guild_id: "g1",
				name: `KW ${i}`,
				event_type: 1,
				trigger_type: AUTOMOD_TRIGGER_KEYWORD,
				trigger_metadata: {keyword_filter: ["x"], allow_list: []},
				actions: [{type: AUTOMOD_ACTION_BLOCK}],
				enabled: true,
				exempt_roles: [],
				exempt_channels: [],
			})),
		];
		const guild = makeGuild(["MANAGE_GUILD"]); // no MODERATE_MEMBERS
		const posted: unknown[] = [];
		mockApiFetch((req) => {
			if (req.method === "GET") return Response.json(existing);
			posted.push(req.json);
			return Response.json({id: "m-1", guild_id: "g1", ...(req.json as object)});
		});

		const root = makeAutomodSettings(guild);
		document.body.append(root);
		await vi.waitFor(() => expect(root.querySelectorAll(".automodRuleCard")).toHaveLength(6));

		const addKw = root.querySelector<HTMLButtonElement>('[data-automod-action="add-keyword"]')!;
		const addMention = root.querySelector<HTMLButtonElement>(
			'[data-automod-action="add-mention"]',
		)!;
		expect(addKw.disabled).toBe(true);
		expect(addMention.disabled).toBe(false);

		addMention.click();
		// Timeout control is hidden without MODERATE_MEMBERS.
		expect(root.textContent).not.toContain(I18n.automod.actionTimeout());

		root.querySelector<HTMLInputElement>('input[type="text"]')!.value = "Stop mention spam";
		const numInput = root.querySelector<HTMLInputElement>('input[type="number"]')!;
		numInput.value = "51";
		root.querySelector<HTMLButtonElement>('button[type="submit"]')!.click();
		expect(posted).toHaveLength(0);
		expect(root.querySelector('[role="alert"]')?.textContent).toContain("50");

		numInput.value = "8";
		root.querySelector<HTMLButtonElement>('button[type="submit"]')!.click();
		await vi.waitFor(() => {
			expect(posted).toHaveLength(1);
			expect(root.textContent).toContain("Stop mention spam");
		});

		const sent = posted[0] as Record<string, unknown>;
		expect(sent.trigger_type).toBe(AUTOMOD_TRIGGER_MENTION_SPAM);
		expect(sent.trigger_metadata).toEqual({mention_total_limit: 8});
		expect(sent.trigger_metadata).not.toHaveProperty("mention_raid_protection_enabled");

		// Mention cap (1/1) is now reached.
		await vi.waitFor(() =>
			expect(
				root.querySelector<HTMLButtonElement>('[data-automod-action="add-mention"]')?.disabled,
			).toBe(true),
		);
	});

	it("sends exactly {enabled: false} when toggling a rule off, shows 'does nothing yet' for empty actions, and recovers from deleted alert channel 400", async () => {
		const oldEmptyRule = {
			id: "r-empty",
			guild_id: "g1",
			name: "Legacy empty",
			event_type: 1,
			trigger_type: AUTOMOD_TRIGGER_KEYWORD,
			trigger_metadata: {keyword_filter: ["foo"], allow_list: []},
			actions: [],
			enabled: true,
			exempt_roles: [],
			exempt_channels: [],
		};
		const deletedAlertRule = {
			id: "r-alert",
			guild_id: "g1",
			name: "Alert rule",
			event_type: 1,
			trigger_type: AUTOMOD_TRIGGER_KEYWORD,
			trigger_metadata: {keyword_filter: ["bar"], allow_list: []},
			actions: [
				{type: AUTOMOD_ACTION_BLOCK},
				{type: AUTOMOD_ACTION_ALERT, metadata: {channel_id: "c-text"}},
			],
			enabled: true,
			exempt_roles: [],
			exempt_channels: [],
		};
		const guild = makeGuild(["MANAGE_GUILD"]);
		const emptyPatches: unknown[] = [];
		const alertPatches: unknown[] = [];
		let alertPatchAttempts = 0;

		mockApiFetch((req) => {
			if (req.method === "GET" && req.url === `${API}/guilds/g1/auto-moderation/rules`) {
				return Response.json([oldEmptyRule, deletedAlertRule]);
			}
			if (req.url === `${API}/guilds/g1/auto-moderation/rules/r-empty`) {
				emptyPatches.push(req.json);
				return Response.json({...oldEmptyRule, enabled: false});
			}
			if (req.url === `${API}/guilds/g1/auto-moderation/rules/r-alert`) {
				alertPatches.push(req.json);
				alertPatchAttempts += 1;
				if (alertPatchAttempts === 1) {
					return Response.json(
						{
							code: 50035,
							message: "Invalid Form Body",
							errors: {
								actions: {1: {metadata: {channel_id: {_errors: [{message: "Unknown Channel"}]}}}},
							},
						},
						{status: 400},
					);
				}
				return Response.json({
					...deletedAlertRule,
					name: "Alert rule renamed",
					actions: [
						{type: AUTOMOD_ACTION_BLOCK},
						{type: AUTOMOD_ACTION_ALERT, metadata: {channel_id: "c-news"}},
					],
				});
			}
			return Response.json({}, {status: 404});
		});

		const root = makeAutomodSettings(guild);
		document.body.append(root);
		await vi.waitFor(() => expect(root.querySelectorAll(".automodRuleCard")).toHaveLength(2));

		// Empty-actions rule shows "Does nothing yet" in list.
		expect(root.textContent).toContain(I18n.automod.doesNothingYet());

		// Toggle off sends EXACTLY {enabled: false}.
		const toggle = root.querySelector<HTMLInputElement>('[data-automod-toggle="r-empty"]')!;
		toggle.checked = false;
		toggle.dispatchEvent(new Event("change"));
		await vi.waitFor(() => {
			expect(emptyPatches).toHaveLength(1);
			expect(root.querySelector('[data-rule-id="r-empty"]')?.textContent).toContain(
				I18n.automod.statusPaused(),
			);
		});
		expect(emptyPatches[0]).toEqual({enabled: false});

		// Editing the empty-actions rule asks for an action and blocks save until one is chosen.
		root.querySelector<HTMLButtonElement>('[data-automod-edit="r-empty"]')!.click();
		expect(root.textContent).toContain(I18n.automod.doesNothingNotice());
		root.querySelector<HTMLButtonElement>('button[type="submit"]')!.click();
		expect(emptyPatches).toHaveLength(1);
		expect(root.querySelector('[role="alert"]')?.textContent).toContain(
			I18n.automod.actionsRequired(),
		);
		root.querySelector<HTMLButtonElement>(".automodEditorHeader button")!.click();

		// Editing r-alert whose channel was deleted on server surfaces channel error and re-sends actions after picking c-news.
		root.querySelector<HTMLButtonElement>('[data-automod-edit="r-alert"]')!.click();
		root.querySelector<HTMLInputElement>('input[type="text"]')!.value = "Alert rule renamed";
		root.querySelector<HTMLButtonElement>('button[type="submit"]')!.click();
		await vi.waitFor(() => {
			expect(alertPatches).toHaveLength(1);
			expect(root.textContent).toContain(I18n.automod.actionAlertChannelDeletedError());
		});

		const select = root.querySelector<HTMLSelectElement>("select")!;
		select.value = "c-news";
		select.dispatchEvent(new Event("change"));
		root.querySelector<HTMLButtonElement>('button[type="submit"]')!.click();
		await vi.waitFor(() => {
			expect(alertPatches).toHaveLength(2);
			expect(root.textContent).toContain("Alert rule renamed");
		});
		expect((alertPatches[1] as {actions: unknown[]}).actions).toEqual([
			{type: AUTOMOD_ACTION_BLOCK},
			{type: AUTOMOD_ACTION_ALERT, metadata: {channel_id: "c-news"}},
		]);
	});

	it("shows clear 50013 error when saving a timeout rule without MODERATE_MEMBERS and deletes a rule after confirmation", async () => {
		const timeoutRule = {
			id: "r-to",
			guild_id: "g1",
			name: "Timeout rule",
			event_type: 1,
			trigger_type: AUTOMOD_TRIGGER_KEYWORD,
			trigger_metadata: {keyword_filter: ["bad"], allow_list: []},
			actions: [{type: AUTOMOD_ACTION_TIMEOUT, metadata: {duration_seconds: 300}}],
			enabled: true,
			exempt_roles: [],
			exempt_channels: [],
		};
		const guild = makeGuild(["MANAGE_GUILD"]); // lacks MODERATE_MEMBERS
		const ruleHits: MockReq[] = [];
		mockApiFetch((req) => {
			if (req.method === "GET" && req.url === `${API}/guilds/g1/auto-moderation/rules`) {
				return Response.json([timeoutRule]);
			}
			if (req.url === `${API}/guilds/g1/auto-moderation/rules/r-to`) {
				ruleHits.push(req);
				if (req.method === "PATCH") {
					return Response.json({code: 50013, message: "Missing Permissions"}, {status: 403});
				}
				return new Response(null, {status: 204});
			}
			return Response.json({}, {status: 404});
		});

		const root = makeAutomodSettings(guild);
		document.body.append(root);
		await vi.waitFor(() => expect(root.querySelectorAll(".automodRuleCard")).toHaveLength(1));

		root.querySelector<HTMLButtonElement>('[data-automod-edit="r-to"]')!.click();
		expect(root.textContent).toContain(I18n.automod.actionTimeoutPreservedNote());
		root.querySelector<HTMLButtonElement>('button[type="submit"]')!.click();
		await vi.waitFor(() => {
			expect(ruleHits).toHaveLength(1);
			expect(root.querySelector('[role="alert"]')?.textContent).toBe(
				I18n.automod.errModerateMembers(),
			);
		});

		// Cancel back to list and delete with confirmation.
		root.querySelector<HTMLButtonElement>(".automodEditorHeader button")!.click();
		root.querySelector<HTMLButtonElement>('[data-automod-delete="r-to"]')!.click();
		const yesBtn = [...document.querySelectorAll<HTMLButtonElement>(".background button")].find(
			(b) => b.textContent === I18n.yes(),
		)!;
		yesBtn.click();
		await vi.waitFor(() => {
			expect(ruleHits).toHaveLength(2);
			expect(root.querySelectorAll(".automodRuleCard")).toHaveLength(0);
		});
		expect(ruleHits[1].method).toBe("DELETE");
	});

	it("preserves unsaved editor input and syncs enabled when an in-flight toggle resolves while editing", async () => {
		const rule = {
			id: "r-race",
			guild_id: "g1",
			name: "Initial name",
			event_type: 1,
			trigger_type: AUTOMOD_TRIGGER_KEYWORD,
			trigger_metadata: {keyword_filter: ["bad"], allow_list: []},
			actions: [{type: AUTOMOD_ACTION_BLOCK}],
			enabled: true,
			exempt_roles: [],
			exempt_channels: [],
		};
		const guild = makeGuild(["MANAGE_GUILD"]);
		let resolveToggle!: (res: Response) => void;
		const patches: unknown[] = [];

		mockApiFetch((req) => {
			if (req.method === "GET") return Response.json([rule]);
			if (req.method === "PATCH") {
				patches.push(req.json);
				if (patches.length === 1) {
					return new Promise<Response>((resolve) => {
						resolveToggle = resolve;
					});
				}
				return Response.json({...rule, ...(req.json as object)});
			}
			return Response.json({}, {status: 404});
		});

		const root = makeAutomodSettings(guild);
		document.body.append(root);
		await vi.waitFor(() => expect(root.querySelectorAll(".automodRuleCard")).toHaveLength(1));

		// Start toggling the rule off, then open Edit and type a new name before PATCH resolves.
		const toggle = root.querySelector<HTMLInputElement>('[data-automod-toggle="r-race"]')!;
		toggle.checked = false;
		toggle.dispatchEvent(new Event("change"));
		await vi.waitFor(() => expect(patches).toHaveLength(1));

		root.querySelector<HTMLButtonElement>('[data-automod-edit="r-race"]')!.click();
		const nameInput = root.querySelector<HTMLInputElement>('input[type="text"]')!;
		const enabledCheck = root.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
		nameInput.value = "Renamed while toggling";
		expect(enabledCheck.checked).toBe(true);

		// Resolve the in-flight toggle PATCH.
		resolveToggle(Response.json({...rule, enabled: false}));
		await vi.waitFor(() => expect(enabledCheck.checked).toBe(false));

		// Editor was not rebuilt or wiped, and saving keeps enabled: false.
		expect(root.querySelector<HTMLInputElement>('input[type="text"]')).toBe(nameInput);
		expect(nameInput.value).toBe("Renamed while toggling");

		root.querySelector<HTMLButtonElement>('button[type="submit"]')!.click();
		await vi.waitFor(() => expect(patches).toHaveLength(2));
		expect((patches[1] as {name: string; enabled: boolean}).name).toBe("Renamed while toggling");
		expect((patches[1] as {name: string; enabled: boolean}).enabled).toBe(false);
	});

	it("isolates rule name in toggle aria-label, disables Save while toggling, surfaces toggle failure in editor, and does not leave a list banner after closing", async () => {
		const rule = {
			id: "r-bidi",
			guild_id: "g1",
			name: "RTL \u05d0\u05d1\u05d2 rule",
			event_type: 1,
			trigger_type: AUTOMOD_TRIGGER_KEYWORD,
			trigger_metadata: {keyword_filter: ["bad"], allow_list: []},
			actions: [{type: AUTOMOD_ACTION_BLOCK}],
			enabled: true,
			exempt_roles: [],
			exempt_channels: [],
		};
		const guild = makeGuild(["MANAGE_GUILD", "MODERATE_MEMBERS"]);
		let resolveToggle!: (res: Response) => void;
		const patches: unknown[] = [];
		mockApiFetch((req) => {
			if (req.method === "GET" && req.url === `${API}/guilds/g1/auto-moderation/rules`) {
				return Response.json([rule]);
			}
			if (req.method === "PATCH" && req.url === `${API}/guilds/g1/auto-moderation/rules/r-bidi`) {
				patches.push(req.json);
				return new Promise<Response>((resolve) => {
					resolveToggle = resolve;
				});
			}
			return new Response(null, {status: 404});
		});

		const root = makeAutomodSettings(guild);
		document.body.append(root);
		await vi.waitFor(() => expect(root.querySelectorAll(".automodRuleCard")).toHaveLength(1));

		const toggle = root.querySelector<HTMLInputElement>('[data-automod-toggle="r-bidi"]')!;
		expect(toggle.getAttribute("aria-label")).toBe(
			I18n.automod.toggleRuleLabel(isolate(rule.name)),
		);

		// Kick off toggle PATCH, then open Edit before it settles.
		toggle.checked = false;
		toggle.dispatchEvent(new Event("change"));
		await vi.waitFor(() => expect(patches).toHaveLength(1));

		root.querySelector<HTMLButtonElement>('[data-automod-edit="r-bidi"]')!.click();
		const saveBtn = root.querySelector<HTMLButtonElement>('button[type="submit"]')!;
		expect(saveBtn.disabled).toBe(true);
		saveBtn.click();
		expect(patches).toHaveLength(1);

		// Toggle fails while editor is open: error surfaces in the open editor and Save re-enables.
		resolveToggle(Response.json({code: 50013, message: "Missing Permissions"}, {status: 403}));
		await vi.waitFor(() => {
			expect(saveBtn.disabled).toBe(false);
			expect(root.querySelector('[role="alert"]')?.textContent).toContain(
				I18n.automod.errModerateMembers(),
			);
		});

		// Returning to the list does not leave a stale bannerError visible.
		root.querySelector<HTMLButtonElement>(".automodEditorHeader button")!.click();
		expect(root.querySelector(".automodAlert")).toBeNull();
	});

	it("meets WCAG AA (>= 4.5:1) contrast on AutoMod cards, soft text, badges, alerts, and buttons in Dark and Light themes", () => {
		const style = document.createElement("style");
		style.dataset.automodTest = "1";
		style.textContent = `${themesCss}\n${styleCss}`;
		document.head.append(style);

		for (const theme of ["Dark-theme", "Light-theme", "WHITE-theme"]) {
			document.body.className = theme;
			const card = document.createElement("div");
			card.className = "settingsCard";
			const root = document.createElement("div");
			root.className = "automodSettings";
			const intro = document.createElement("p");
			intro.className = "automodIntro";
			intro.textContent = "Exempt notice";
			const help = document.createElement("p");
			help.className = "automodHelp";
			help.textContent = "Wildcard help";
			const counter = document.createElement("span");
			counter.className = "automodCounter";
			counter.textContent = "0 / 1000";
			const ruleCard = document.createElement("div");
			ruleCard.className = "automodRuleCard";
			const summary = document.createElement("p");
			summary.className = "automodSummary";
			summary.textContent = "Summary";
			const muted = document.createElement("p");
			muted.className = "automodMuted";
			muted.textContent = "Muted";
			const badge = document.createElement("span");
			badge.className = "automodBadge automodBadgeWarn";
			badge.textContent = "Does nothing yet";
			const alert = document.createElement("div");
			alert.className = "automodAlert";
			alert.textContent = "Alert text";
			const btn = document.createElement("button");
			btn.className = "automodBtn automodBtnDanger";
			btn.textContent = "Delete";
			ruleCard.append(summary, muted, badge, alert, btn);
			root.append(intro, help, counter, ruleCard);
			card.append(root);
			document.body.append(card);

			for (const [el, bgEl] of [
				[badge, badge],
				[alert, alert],
				[btn, btn],
				[intro, card],
				[help, card],
				[counter, card],
				[summary, ruleCard],
				[muted, ruleCard],
			] as const) {
				const fg = getComputedStyle(el).color;
				const bg = getComputedStyle(bgEl).backgroundColor;
				expect(contrastRatio(fg, bg), `${theme} ${el.className}`).toBeGreaterThanOrEqual(4.5);
			}
			card.remove();
		}
	});
});
