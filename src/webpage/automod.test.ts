import {afterEach, describe, expect, it, vi} from "vitest";

// Entry-order import: localuser must evaluate before other app modules.
await import("./localuser");
const {Guild} = await import("./guild");
const {I18n} = await import("./i18n");
const {refusalText, serverReason} = await import("./utils/refusalText");

await I18n.done;

const API = "http://automod.test/api/v9";

afterEach(() => {
	vi.restoreAllMocks();
	document.body.innerHTML = "";
});

function makeGuild(perms: string[] = ["MANAGE_GUILD"]) {
	const localuser = {
		info: {api: API, cdn: "http://cdn.test"},
		lookingguild: null,
		instanceConfig: undefined,
		channelfocus: null as unknown,
		favorites: {addReactEmoji: vi.fn()},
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
		channels: [{id: "c1", name: "general", type: 0}],
		roles: [{id: "g1", name: "@everyone", position: 0}],
		roleids: new Map(),
		emojis: [],
		stickers: [],
		member: {hasPermission: (perm: string) => perms.includes(perm)},
	}) as InstanceType<typeof Guild>;
}

describe("TASK-387 red-first: AutoMod settings and 200000/200001 refusal copy", () => {
	it("returns the rule custom message directly (no requestFailed wrap) on 400 code 200000 and 200001", async () => {
		const msgRes = Response.json(
			{code: 200000, message: "Please avoid banned words in this server."},
			{status: 400},
		);
		expect(await refusalText(msgRes)).toBe("Please avoid banned words in this server.");

		const threadRes = Response.json(
			{code: 200001, message: "That thread title is not allowed."},
			{status: 400},
		);
		expect(await refusalText(threadRes)).toBe("That thread title is not allowed.");

		// Empty message still produces a plain AutoMod fallback, not null.
		expect(serverReason({code: 200000, message: ""})).toBeTruthy();
		expect(serverReason({code: 200001, message: ""})).toBeTruthy();
	});

	it("renders an AutoMod settings card under Moderation for MANAGE_GUILD members", () => {
		const guild = makeGuild(["MANAGE_GUILD"]);
		guild.generateSettings();
		const automodTab = [...document.querySelectorAll<HTMLButtonElement>(".SettingsButton")].find(
			(b) => b.textContent?.toLowerCase().includes("automod"),
		);
		expect(automodTab).toBeDefined();
	});
});
