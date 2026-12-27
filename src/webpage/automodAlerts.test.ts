import {afterEach, describe, expect, it, vi} from "vitest";

// Entry-order import: localuser must evaluate before other app modules.
await import("./localuser");
const {Message} = await import("./message");
const {Member} = await import("./member");
const {MarkDown} = await import("./markdown");
const {Embed} = await import("./embed");
const {Channel} = await import("./channel");
const {I18n} = await import("./i18n");
const {messageIn} = await import("./test/interactionFixture");

await I18n.done;

type TestMessage = InstanceType<typeof Message>;

function makeAlertMessage(opts: {
	type?: number;
	authorIsSelf?: boolean;
	canManageMessages?: boolean;
	authorBlocked?: boolean;
	embedType?: string;
	description?: string;
	fields?: {name: string; value: string}[];
	targetChannelName?: string;
}) {
	const {channel} = messageIn("guild-1");
	vi.spyOn(Member, "resolveMember").mockResolvedValue(undefined);
	const selfUser = {
		id: "user-self",
		name: "SelfUser",
		username: "SelfUser",
		relationshipType: 0,
		bind: vi.fn(),
		buildpfp: () => document.createElement("img"),
		getpfpsrc: () => "",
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
				getpfpsrc: () => "",
				subName: vi.fn(),
				getCustomBadges: async () => [],
			};
	const targetChannel = {
		id: "ch-general",
		name: opts.targetChannelName ?? "general",
		guild: channel.guild,
	};
	const showChannel = vi.fn();
	Object.assign(channel.localuser, {
		user: selfUser,
		userMap: new Map(),
		channelids: new Map([["ch-general", targetChannel]]),
		showChannel,
		favorites: {emojiReactFreq: () => []},
	});
	Object.assign(channel.guild, {
		properties: {name: "Test Server"},
		members: new Map(),
		member: {id: selfUser.id},
	});
	Object.assign(channel, {
		name: "mod-alerts",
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
		type: opts.type ?? 24,
		flags: 0,
		timestamp: "2026-12-27T18:00:00.000Z",
		author: offender,
		owner: channel,
		headers: {},
		mentions: new Set<string>(),
		reactions: [],
		attachments: [],
		stickers: [],
		embeds: [],
		edited_timestamp: null,
		content: new MarkDown("", channel),
		div: document.createElement("div"),
	}) as unknown as TestMessage;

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
	return {msg, channel, offender, selfUser, showChannel};
}

afterEach(() => {
	vi.restoreAllMocks();
	document.body.innerHTML = "";
	document.head.querySelectorAll("style[data-automod-alert-test]").forEach((s) => s.remove());
	document.body.className = "";
});

describe("AutoMod alert messages (type 24) — TASK-390", () => {
	it("renders type 24 as a moderation notice rather than an author-posted message", () => {
		const {msg} = makeAlertMessage({type: 24, canManageMessages: true});
		const div = msg.generateMessage()!;
		const notice = div.querySelector(".automodNotice");
		expect(notice).not.toBeNull();
		expect(div.querySelector(".pfprow img")).toBeNull();
		expect(notice!.textContent).toContain("AutoMod");
		expect(notice!.textContent).toContain("Offender");
		expect(notice!.textContent).toContain("#general");
		expect(notice!.textContent).toContain("No bad words");
		expect(notice!.textContent).toContain("badword <img src=x onerror=alert(1)>");
		expect(notice!.querySelector("img")).toBeNull();
		expect(notice!.textContent).toContain("5 minutes");
		expect(notice!.textContent).toContain("dec-123");
	});

	it("never trusts auto_moderation_message embed on a normal type 0 message", () => {
		const {msg} = makeAlertMessage({type: 0});
		const div = msg.generateMessage()!;
		expect(div.querySelector(".automodNotice")).toBeNull();
	});

	it("only allows MANAGE_MESSAGES to delete type 24 alerts (even for the author) and never allows editing", () => {
		const authorNoPerms = makeAlertMessage({
			type: 24,
			authorIsSelf: true,
			canManageMessages: false,
		});
		expect(authorNoPerms.msg.canDelete()).toBe(false);
		expect(authorNoPerms.msg.canEdit()).toBe(false);

		const modWithPerms = makeAlertMessage({
			type: 24,
			authorIsSelf: false,
			canManageMessages: true,
		});
		expect(modWithPerms.msg.canDelete()).toBe(true);
		expect(modWithPerms.msg.canEdit()).toBe(false);

		const authorWithPerms = makeAlertMessage({
			type: 24,
			authorIsSelf: true,
			canManageMessages: true,
		});
		expect(authorWithPerms.msg.canDelete()).toBe(true);
		expect(authorWithPerms.msg.canEdit()).toBe(false);
	});

	it("does not collapse a type 24 alert when the offending author is blocked", () => {
		const {msg} = makeAlertMessage({type: 24, authorBlocked: true});
		const div = msg.generateMessage()!;
		expect(div.querySelector(".blocked")).toBeNull();
		expect(div.querySelector(".automodNotice")).not.toBeNull();
	});

	it("uses AutoMod as the notification title sender instead of the offending user", () => {
		const {msg, channel} = makeAlertMessage({type: 24});
		const title = Channel.prototype.notititle.call(channel, msg);
		expect(title).toContain("AutoMod");
		expect(title).not.toContain("Offender");
	});
});
