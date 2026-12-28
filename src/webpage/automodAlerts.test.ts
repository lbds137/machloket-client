import {afterEach, describe, expect, it, vi} from "vitest";
// @ts-expect-error Vite ?inline CSS import
import themesCss from "./themes.css?inline";
// @ts-expect-error Vite ?inline CSS import
import styleCss from "./public/style.css?inline";

// Entry-order import: localuser must evaluate before other app modules.
await import("./localuser");
const {Message} = await import("./message");
const {Member} = await import("./member");
const {MarkDown} = await import("./markdown");
const {Embed} = await import("./embed");
const {Channel} = await import("./channel");
const {NotificationHandler} = await import("./notificationHandler");
const {I18n} = await import("./i18n");
const {messageIn} = await import("./test/interactionFixture");
const {AUTOMOD_ALERT_MESSAGE_TYPE, automodAlertSummary, formatAutomodTimeout, parseAutomodAlert} =
	await import("./utils/automodAlert");

await I18n.done;

type TestMessage = InstanceType<typeof Message>;

const API = "http://automod-alerts.test/api/v9";

function parseRgb(cssColor: string): [number, number, number] {
	const m = cssColor.match(/rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/);
	if (!m) throw new Error(`Could not parse color: ${cssColor}`);
	return [Number(m[1]), Number(m[2]), Number(m[3])];
}

function relLuminance([r, g, b]: [number, number, number]): number {
	const lin = (c: number) => {
		const s = c / 255;
		return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
	};
	return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

function contrastRatio(fg: string, bg: string): number {
	const l1 = relLuminance(parseRgb(fg));
	const l2 = relLuminance(parseRgb(bg));
	return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

function makeAlertMessage(opts: {
	type?: number;
	authorIsSelf?: boolean;
	canManageMessages?: boolean;
	authorBlocked?: boolean;
	embedType?: string;
	description?: string;
	fields?: {name: string; value: string}[];
	embeds?: unknown[];
	attachments?: unknown[];
	targetChannelName?: string | null;
	resolvedMemberName?: string;
}) {
	const {channel} = messageIn("guild-1");
	const selfUser = {
		id: "user-self",
		name: "SelfUser",
		username: "SelfUser",
		relationshipType: 0,
		bind: vi.fn(),
		buildpfp: () => document.createElement("img"),
		getpfpsrc: () => "https://cdn.example/self.png",
		subName: vi.fn(),
		getCustomBadges: async () => [],
	};
	const offender = opts.authorIsSelf
		? selfUser
		: {
				id: "user-bad",
				name: "Offender",
				username: "Offender",
				relationshipType: opts.authorBlocked ? 2 : 0,
				bind: vi.fn(),
				buildpfp: () => document.createElement("img"),
				getpfpsrc: () => "https://cdn.example/offender.png",
				subName: vi.fn(),
				getCustomBadges: async () => [],
			};
	vi.spyOn(Member, "resolveMember").mockResolvedValue(
		opts.resolvedMemberName
			? ({name: opts.resolvedMemberName, subName: vi.fn(), getRoleIcon: () => null} as never)
			: undefined,
	);
	const channelMap = new Map<string, unknown>();
	if (opts.targetChannelName !== null) {
		channelMap.set("ch-general", {
			id: "ch-general",
			name: opts.targetChannelName ?? "general",
			guild: channel.guild,
		});
	}
	const showChannel = vi.fn();
	Object.assign(channel.localuser, {
		user: selfUser,
		userMap: new Map(),
		channelids: channelMap,
		showChannel,
		favorites: {emojiReactFreq: () => []},
		messageLimit: 2000,
	});
	Object.assign(channel.guild, {
		properties: {name: "Test Server"},
		members: new Map(),
		member: {id: selfUser.id},
	});
	Object.assign(channel, {
		id: "ch-alerts",
		name: "mod-alerts",
		info: {api: API},
		canMessage: true,
		messages: new Map(),
		idToPrev: new Map(),
		idToNext: new Map(),
		hasPermission: (perm: string) =>
			perm === "MANAGE_MESSAGES" ? Boolean(opts.canManageMessages) : false,
		infinite: {snapBottom: () => () => {}},
	});

	const msg = Object.assign(Object.create(Message.prototype), {
		id: "9001",
		type: opts.type ?? AUTOMOD_ALERT_MESSAGE_TYPE,
		flags: 0,
		timestamp: "2026-12-27T18:00:00.000Z",
		author: offender,
		owner: channel,
		headers: {},
		mentions: new Set<string>(),
		reactions: [],
		attachments: opts.attachments ?? [],
		stickers: [],
		embeds: [],
		edited_timestamp: null,
		content: new MarkDown("", channel as unknown as InstanceType<typeof Channel>),
		div: document.createElement("div"),
	}) as unknown as TestMessage;

	if (opts.embeds !== undefined) {
		msg.embeds = opts.embeds.map((e) => new Embed(e as never, msg));
	} else {
		const embedJson = {
			type: opts.embedType ?? "auto_moderation_message",
			description: opts.description ?? "badword <img src=x onerror=alert(1)>",
			fields: opts.fields ?? [
				{name: "rule_name", value: "No bad words"},
				{name: "channel_id", value: "ch-general"},
				{name: "decision_id", value: "dec-123"},
				{name: "keyword", value: "badword"},
				{name: "keyword_matched_content", value: "badword"},
				{name: "timeout_duration", value: "300"},
				{name: "decision_outcome", value: "blocked"},
			],
		};
		msg.embeds = [new Embed(embedJson as never, msg)];
	}
	return {msg, channel, offender, selfUser, showChannel};
}

afterEach(() => {
	vi.restoreAllMocks();
	document.body.innerHTML = "";
	document.head.querySelectorAll("style[data-automod-alert-test]").forEach((s) => s.remove());
	document.body.className = "";
});

describe("parseAutomodAlert trust boundary and field parsing", () => {
	it("returns null for non-24 message types even with an auto_moderation_message embed", () => {
		const embed = {
			json: {
				type: "auto_moderation_message",
				description: "spoofed",
				fields: [{name: "rule_name", value: "Spoof"}],
			},
		};
		for (const type of [0, 6, 7, 18, 19, 20, 46]) {
			expect(parseAutomodAlert(type, [embed])).toBeNull();
		}
	});

	it("parses all string fields and rejects invalid timeout_duration values", () => {
		const parsed = parseAutomodAlert(24, [
			{
				json: {
					type: "auto_moderation_message",
					description: "flagged text",
					fields: [
						{name: "rule_name", value: "Mentions"},
						{name: "channel_id", value: "ch-1"},
						{name: "decision_id", value: "dec-9"},
						{name: "keyword", value: "bad*"},
						{name: "keyword_matched_content", value: "badger"},
						{name: "flagged_message_id", value: "msg-77"},
						{name: "timeout_duration", value: "600"},
						{name: "decision_outcome", value: "flagged"},
					],
				},
			},
		]);
		expect(parsed).toEqual({
			description: "flagged text",
			ruleName: "Mentions",
			channelId: "ch-1",
			decisionId: "dec-9",
			keyword: "bad*",
			keywordMatchedContent: "badger",
			flaggedMessageId: "msg-77",
			timeoutDurationSeconds: 600,
			decisionOutcome: "flagged",
		});
		expect(formatAutomodTimeout(600)).toBe(I18n.automod.actionTimeoutPreset10m());
		expect(formatAutomodTimeout(45)).toBe(I18n.automod.timeoutSeconds("45"));

		for (const badTimeout of ["0", "-60", "abc", "12.5", ""]) {
			const res = parseAutomodAlert(24, [
				{
					json: {
						type: "auto_moderation_message",
						fields: [{name: "timeout_duration", value: badTimeout}],
					},
				},
			]);
			expect(res?.timeoutDurationSeconds).toBeNull();
		}
	});

	it("still returns a safe fallback AutomodAlertData on type 24 with missing embeds", () => {
		const parsed = parseAutomodAlert(24, []);
		expect(parsed).toEqual({
			description: "",
			ruleName: "",
			channelId: "",
			decisionId: "",
			keyword: "",
			keywordMatchedContent: "",
			flaggedMessageId: "",
			timeoutDurationSeconds: null,
			decisionOutcome: "other",
		});
	});
});

describe("AutoMod alert messages (type 24) — TASK-390", () => {
	it("renders type 24 as a moderation notice rather than an author-posted message", () => {
		const {msg, showChannel} = makeAlertMessage({type: 24, canManageMessages: true});
		const div = msg.generateMessage()!;
		const notice = div.querySelector<HTMLElement>(".automodNotice");
		expect(notice).not.toBeNull();
		expect(notice!.dataset.outcome).toBe("blocked");
		expect(div.querySelector(".pfprow img")).toBeNull();
		expect(div.querySelector(".automodNoticeIcon.svg-shield")).not.toBeNull();
		expect(notice!.textContent).toContain("AutoMod");
		expect(notice!.textContent).toContain("Blocked");
		expect(notice!.textContent).toContain("Offender");
		expect(notice!.textContent).toContain("#general");
		expect(notice!.textContent).toContain("No bad words");
		expect(notice!.textContent).toContain("badword <img src=x onerror=alert(1)>");
		expect(notice!.querySelector("img")).toBeNull();
		expect(notice!.textContent).toContain("5 minutes");
		expect(notice!.textContent).toContain("dec-123");

		// Clicking the channel button navigates to the originating channel.
		const chBtn = notice!.querySelector<HTMLButtonElement>(".automodNoticeChannel");
		expect(chBtn).not.toBeNull();
		chBtn!.click();
		expect(showChannel).toHaveBeenCalledWith("ch-general");
	});

	it("renders flagged alerts with a Jump to message button and handles deleted/missing channels", () => {
		const {msg, showChannel} = makeAlertMessage({
			type: 24,
			fields: [
				{name: "rule_name", value: "Link watch"},
				{name: "channel_id", value: "ch-general"},
				{name: "flagged_message_id", value: "msg-42"},
				{name: "decision_outcome", value: "flagged"},
			],
		});
		const div = msg.generateMessage()!;
		const notice = div.querySelector<HTMLElement>(".automodNotice")!;
		expect(notice.dataset.outcome).toBe("flagged");
		expect(notice.textContent).toContain(I18n.automod.alertOutcomeFlagged());
		const jumpBtn = Array.from(
			notice.querySelectorAll<HTMLButtonElement>(".automodNoticeBtn"),
		).find((b) => b.textContent === I18n.automod.alertJump());
		expect(jumpBtn).toBeDefined();
		jumpBtn!.click();
		expect(showChannel).toHaveBeenCalledWith("ch-general", "msg-42");

		// Unknown channel id shows "a deleted channel" and omits Jump to message.
		const deleted = makeAlertMessage({
			type: 24,
			targetChannelName: null,
			fields: [
				{name: "channel_id", value: "ch-deleted"},
				{name: "flagged_message_id", value: "msg-42"},
				{name: "decision_outcome", value: "flagged"},
			],
		});
		const deletedNotice = deleted.msg
			.generateMessage()!
			.querySelector<HTMLElement>(".automodNotice")!;
		expect(deletedNotice.textContent).toContain(I18n.automod.alertUnknownChannel());
		expect(deletedNotice.querySelector(".automodNoticeChannel")).toBeNull();
		expect(deletedNotice.textContent).not.toContain(I18n.automod.alertJump());

		// A channel_id belonging to a different guild is never resolved or linked.
		const crossGuild = makeAlertMessage({
			type: 24,
			fields: [
				{name: "channel_id", value: "ch-other-guild"},
				{name: "flagged_message_id", value: "msg-42"},
				{name: "decision_outcome", value: "flagged"},
			],
		});
		crossGuild.channel.localuser.channelids.set("ch-other-guild", {
			id: "ch-other-guild",
			name: "secret-other-guild",
			guild: {id: "guild-2"},
		} as never);
		const crossNotice = crossGuild.msg
			.generateMessage()!
			.querySelector<HTMLElement>(".automodNotice")!;
		expect(crossNotice.textContent).not.toContain("secret-other-guild");
		expect(crossNotice.textContent).toContain(I18n.automod.alertUnknownChannel());
		expect(crossNotice.textContent).not.toContain(I18n.automod.alertJump());
	});

	it("updates the author display name and aria-label when Member.resolveMember resolves", async () => {
		const {msg} = makeAlertMessage({type: 24, resolvedMemberName: "NickName"});
		const div = msg.generateMessage()!;
		await vi.waitFor(() => {
			expect(div.querySelector(".automodNoticeAuthor")?.textContent).toContain("NickName");
		});
		expect(div.querySelector(".automodNotice")?.getAttribute("aria-label")).toContain("NickName");
	});

	it("never trusts auto_moderation_message embed on a normal type 0 message", () => {
		const {msg} = makeAlertMessage({type: 0});
		const div = msg.generateMessage()!;
		expect(div.querySelector(".automodNotice")).toBeNull();
	});

	it("renders type 24 as a notice even if attachments were unexpectedly present", () => {
		const {msg} = makeAlertMessage({
			type: 24,
			attachments: [{getHTML: () => document.createElement("div")}],
		});
		const div = msg.generateMessage()!;
		expect(div.querySelector(".automodNotice")).not.toBeNull();
		expect(div.querySelector(".pfprow img")).toBeNull();
	});

	it("only allows MANAGE_MESSAGES to delete type 24 alerts (even for the author) and never allows editing", () => {
		const authorNoPerms = makeAlertMessage({
			type: 24,
			authorIsSelf: true,
			canManageMessages: false,
		});
		expect(authorNoPerms.msg.canDelete()).toBe(false);
		expect(authorNoPerms.msg.canEdit()).toBe(false);
		authorNoPerms.msg.setEdit();
		expect((authorNoPerms.channel as unknown as {editing?: unknown}).editing).not.toBe(
			authorNoPerms.msg,
		);
		const authorDiv = authorNoPerms.msg.generateMessage()!;
		expect(authorDiv.querySelector(".automodNoticeBtnDanger")).toBeNull();

		const modWithPerms = makeAlertMessage({
			type: 24,
			authorIsSelf: false,
			canManageMessages: true,
		});
		expect(modWithPerms.msg.canDelete()).toBe(true);
		expect(modWithPerms.msg.canEdit()).toBe(false);
		const confirmSpy = vi.spyOn(modWithPerms.msg, "confirmDelete").mockImplementation(() => {});
		const modDiv = modWithPerms.msg.generateMessage()!;
		const delBtn = modDiv.querySelector<HTMLButtonElement>(".automodNoticeBtnDanger");
		expect(delBtn).not.toBeNull();
		delBtn!.click();
		expect(confirmSpy).toHaveBeenCalledTimes(1);

		const authorWithPerms = makeAlertMessage({
			type: 24,
			authorIsSelf: true,
			canManageMessages: true,
		});
		expect(authorWithPerms.msg.canDelete()).toBe(true);
		expect(authorWithPerms.msg.canEdit()).toBe(false);
	});

	it("does not collapse a type 24 alert when the offending author is blocked and breaks blocked-author runs around it", () => {
		const {msg: alertMsg, channel, offender} = makeAlertMessage({type: 24, authorBlocked: true});
		const makeBlockedPost = (id: string, body: string) =>
			Object.assign(Object.create(Message.prototype), {
				id,
				type: 0,
				flags: 0,
				timestamp: "2026-12-27T18:01:00.000Z",
				author: offender,
				owner: channel,
				headers: {},
				mentions: new Set<string>(),
				reactions: [],
				attachments: [],
				stickers: [],
				embeds: [],
				edited_timestamp: null,
				content: new MarkDown(body, channel as unknown as InstanceType<typeof Channel>),
				div: document.createElement("div"),
			}) as unknown as TestMessage;

		const ch = channel as unknown as InstanceType<typeof Channel>;
		const before = makeBlockedPost("9000", "before alert");
		const after = makeBlockedPost("9002", "after alert");
		ch.messages.set(before.id, before);
		ch.messages.set(alertMsg.id, alertMsg);
		ch.messages.set(after.id, after);
		ch.idToNext.set(before.id, alertMsg.id);
		ch.idToPrev.set(alertMsg.id, before.id);
		ch.idToNext.set(alertMsg.id, after.id);
		ch.idToPrev.set(after.id, alertMsg.id);

		// Sequence [before, alert, after]:
		// 1. `before` counts only itself (1), not the alert or `after`.
		const beforeDiv = before.generateMessage()!;
		expect(beforeDiv.querySelector(".blocked")?.textContent).toBe(I18n.showBlockedMessages("1"));
		// 2. The type 24 alert renders normally, never collapsed.
		const alertDiv = alertMsg.generateMessage(before)!;
		expect(alertDiv.querySelector(".blocked")).toBeNull();
		expect(alertDiv.querySelector(".automodNotice")).not.toBeNull();
		// 3. `after` starts its own fresh blocked-message toggle instead of becoming zeroheight.
		const afterDiv = after.generateMessage(alertMsg)!;
		expect(afterDiv.classList.contains("zeroheight")).toBe(false);
		expect(afterDiv.querySelector(".blocked")?.textContent).toBe(I18n.showBlockedMessages("1"));

		// Clicking reveal on `before` reveals only `before`, leaving `alert` and `after` intact.
		beforeDiv.querySelector<HTMLElement>(".blocked span")?.click();
		expect(beforeDiv.querySelector(".blocked")?.textContent).toBe(I18n.hideBlockedMessages());
		expect(alertDiv.querySelector(".automodNotice")).not.toBeNull();
		expect(afterDiv.querySelector(".blocked")?.textContent).toBe(I18n.showBlockedMessages("1"));

		// Under `ignoredblock: true`, `after` renders its own hide-toggle head (not grouped with
		// `before` across `alert`), and hiding `before` leaves `alert` and revealed `after` alone.
		after.generateMessage(alertMsg, true);
		expect(afterDiv.querySelector(".blocked")?.textContent).toBe(I18n.hideBlockedMessages());
		beforeDiv.querySelector<HTMLElement>(".blocked")?.click();
		expect(beforeDiv.querySelector(".blocked")?.textContent).toBe(I18n.showBlockedMessages("1"));
		expect(alertDiv.querySelector(".automodNotice")).not.toBeNull();
		expect(afterDiv.querySelector(".blocked")?.textContent).toBe(I18n.hideBlockedMessages());

		expect(Channel.prototype.notiGates.call(channel, alertMsg)).toBe(true);
	});

	it("uses AutoMod as the notification title sender and hides the offending user's avatar", () => {
		const {msg, channel} = makeAlertMessage({type: 24});
		const title = Channel.prototype.notititle.call(channel, msg);
		expect(title).toContain("AutoMod");
		expect(title).not.toContain("Offender");
		expect(NotificationHandler.makeIcon(msg)).toBeUndefined();
		const summary = automodAlertSummary(parseAutomodAlert(24, msg.embeds)!, "Offender", "general");
		expect(summary).toContain("AutoMod blocked a message from");
		expect(summary).toContain("#general");
	});

	it("shows AutoMod + alert summary in a reply chip pointing to a type 24 alert", async () => {
		const {msg: alertMsg, channel} = makeAlertMessage({type: 24, authorBlocked: true});
		(channel as unknown as {getmessage: (id: string) => Promise<TestMessage>}).getmessage = vi
			.fn()
			.mockResolvedValue(alertMsg);
		const replyMsg = Object.assign(Object.create(Message.prototype), {
			id: "9002",
			type: 19,
			flags: 0,
			timestamp: "2026-12-27T18:01:00.000Z",
			author: channel.localuser.user,
			owner: channel,
			headers: {},
			mentions: new Set<string>(),
			reactions: [],
			attachments: [],
			stickers: [],
			embeds: [],
			edited_timestamp: null,
			message_reference: {message_id: alertMsg.id, channel_id: channel.id},
			content: new MarkDown(
				"Looking into this",
				channel as unknown as InstanceType<typeof Channel>,
			),
			div: document.createElement("div"),
		}) as unknown as TestMessage;

		const replyDiv = replyMsg.generateMessage()!;
		await vi.waitFor(() => {
			expect(replyDiv.querySelector(".replyflex .username")?.textContent).toBe(
				I18n.automod.title(),
			);
		});
		expect(replyDiv.querySelector(".replyflex .automodReplyIcon.svg-shield")).not.toBeNull();
		expect(replyDiv.querySelector(".replyflex .replypfp")).toBeNull();
		expect(replyDiv.querySelector(".replyflex .replytext")?.textContent).toContain("Offender");
	});

	it("meets WCAG AA (>= 4.5:1) contrast on all AutoMod notice surfaces in Dark, Light, and WHITE themes", () => {
		const style = document.createElement("style");
		style.dataset.automodAlertTest = "1";
		style.textContent = `${themesCss}\n${styleCss}`;
		document.head.append(style);

		for (const theme of ["Dark-theme", "Light-theme", "WHITE-theme"]) {
			document.body.className = theme;
			const {msg} = makeAlertMessage({
				type: 24,
				canManageMessages: true,
				fields: [
					{name: "rule_name", value: "No bad words"},
					{name: "channel_id", value: "ch-general"},
					{name: "decision_id", value: "dec-123"},
					{name: "keyword", value: "badword"},
					{name: "keyword_matched_content", value: "badword"},
					{name: "flagged_message_id", value: "msg-9"},
					{name: "timeout_duration", value: "300"},
					{name: "decision_outcome", value: "blocked"},
				],
			});
			const div = msg.generateMessage()!;
			document.body.append(div);

			const notice = div.querySelector<HTMLElement>(".automodNotice")!;
			const tag = div.querySelector<HTMLElement>(".automodNoticeTag")!;
			const outcome = div.querySelector<HTMLElement>(".automodNoticeOutcome")!;
			const headline = div.querySelector<HTMLElement>(".automodNoticeHeadline")!;
			const author = div.querySelector<HTMLElement>(".automodNoticeAuthor")!;
			const chBtn = div.querySelector<HTMLElement>(".automodNoticeChannel")!;
			const body = div.querySelector<HTMLElement>(".automodNoticeBody")!;
			const bodyLabel = div.querySelector<HTMLElement>(".automodNoticeBodyLabel")!;
			const bodyText = div.querySelector<HTMLElement>(".automodNoticeContent")!;
			const dt = div.querySelector<HTMLElement>(".automodNoticeMetaItem dt")!;
			const dd = div.querySelector<HTMLElement>(".automodNoticeMetaItem dd")!;
			const btns = Array.from(div.querySelectorAll<HTMLElement>(".automodNoticeBtn"));

			for (const [el, bgEl] of [
				[tag, tag],
				[outcome, outcome],
				[headline, notice],
				[author, notice],
				[chBtn, notice],
				[bodyLabel, body],
				[bodyText, body],
				[dt, notice],
				[dd, notice],
				...btns.map((b) => [b, b] as const),
			] as const) {
				const fg = getComputedStyle(el).color;
				const bg = getComputedStyle(bgEl).backgroundColor;
				expect(
					contrastRatio(fg, bg),
					`${theme} ${el.className || el.tagName}`,
				).toBeGreaterThanOrEqual(4.5);
			}
			div.remove();
		}
	});

	it("uses cached msg.member.name on first paint for the AutoMod notice author button and aria-label", async () => {
		const {msg} = makeAlertMessage({resolvedMemberName: "LaterNick"});
		(msg as unknown as {member?: {name: string}}).member = {name: "CachedNick"};
		const html = msg.generateMessage()!;
		const authorBtn = html.querySelector<HTMLButtonElement>(".automodNoticeAuthor")!;
		const notice = html.querySelector<HTMLElement>(".automodNotice")!;
		expect(authorBtn.textContent).toContain("CachedNick");
		expect(notice.getAttribute("aria-label")).toContain("CachedNick");
		await vi.waitFor(() => {
			expect(authorBtn.textContent).toContain("LaterNick");
			expect(notice.getAttribute("aria-label")).toContain("LaterNick");
		});
	});
});

// TASK-390 also verifies that 429 answers on AutoMod-checked message edits (PATCH messages) and
// thread renames (PATCH channels) retry once and surface refusals cleanly without losing user text.
describe("AutoMod 429 handling on message edit and thread rename", () => {
	it("retries a single 429 on message edit and reopens the editor with draft + refusal on repeated 429", async () => {
		const {msg, channel} = makeAlertMessage({type: 0, authorIsSelf: true});
		msg.content = new MarkDown("before", channel as unknown as InstanceType<typeof Channel>);
		const origFetch = globalThis.fetch;
		let attempts = 0;
		vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
			const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
			if (!url.startsWith(API)) return origFetch(input, init);
			attempts++;
			return Response.json(
				{message: "You are being rate limited.", retry_after: 0, global: false},
				{status: 429, headers: {"Retry-After": "0"}},
			);
		});
		const setEditSpy = vi.spyOn(msg, "setEdit").mockImplementation(() => {});

		await msg.saveEdit("edited text that hit 429");

		expect(attempts).toBe(2);
		expect(msg.editDraft).toBe("edited text that hit 429");
		expect(setEditSpy).toHaveBeenCalledTimes(1);
		expect(document.body.textContent).toContain("You are being rate limited.");
	});

	it("surfaces 429 and 200001 cleanly on thread rename (PATCH /channels/:id) without discarding unsaved name", async () => {
		const {channel} = makeAlertMessage({type: 0, authorIsSelf: true});
		Object.assign(channel, {
			type: 11,
			name: "old-thread",
			topic: "",
			icon: null,
			nsfw: false,
			rate_limit_per_user: 0,
			defaultAutoArchiveDuration: 4320,
			sortPerms: vi.fn(),
			isForum: () => false,
			isThread: () => true,
			hasPermission: () => true,
		});
		let responseMode: "429" | "200001" = "429";
		let patchCalls = 0;
		const origFetch = globalThis.fetch;
		vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
			const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
			if (!url.startsWith(API)) return origFetch(input, init);
			patchCalls++;
			if (responseMode === "429") {
				return Response.json(
					{message: "You are being rate limited.", retry_after: 0, global: false},
					{status: 429, headers: {"Retry-After": "0"}},
				);
			}
			return Response.json(
				{code: 200001, message: "<b>No bad words</b> in thread titles."},
				{status: 400},
			);
		});

		Channel.prototype.generateSettings.call(channel);
		const nameInput = document.querySelector<HTMLInputElement>("input[type='text']");
		expect(nameInput).not.toBeNull();
		nameInput!.value = "blocked-title";
		nameInput!.dispatchEvent(new Event("input", {bubbles: true}));

		const saveBtn = Array.from(document.querySelectorAll<HTMLButtonElement>("button")).find(
			(b) => b.textContent === I18n.settings.save(),
		);
		expect(saveBtn).toBeDefined();
		saveBtn!.click();

		await vi.waitFor(() => {
			expect(patchCalls).toBe(2);
			expect(document.body.textContent).toContain("You are being rate limited.");
		});
		expect(nameInput!.value).toBe("blocked-title");

		// Dismiss popup and test 400 code 200001 plain-text refusal.
		const dismissBtn = Array.from(document.querySelectorAll<HTMLButtonElement>("button")).find(
			(b) => b.textContent === I18n.dismiss(),
		);
		dismissBtn?.click();

		responseMode = "200001";
		saveBtn!.click();
		await vi.waitFor(() => {
			expect(document.body.textContent).toContain("<b>No bad words</b> in thread titles.");
		});
		expect(document.querySelector("b")).toBeNull();
		expect(nameInput!.value).toBe("blocked-title");
	});
});
