import {afterEach, describe, expect, it, vi} from "vitest";
import {captureRequests} from "./test/setup";

// The app's modules import each other in cycles that evaluate correctly only in the entry's
// order (index.ts imports localuser first).
await import("./localuser");
const {Guild} = await import("./guild");
const {Channel} = await import("./channel");
const {Message} = await import("./message");
const {Command} = await import("./interactions/commands");
const {Form, Options} = await import("./settings");
const {I18n} = await import("./i18n");
const {
	isVerificationRefusal,
	normalizeVerificationLevel,
	refusalText,
	serverReason,
	verificationRefusalText,
} = await import("./utils/refusalText");

await I18n.done;

const API = "http://verification.test/api/v9";

afterEach(() => {
	vi.restoreAllMocks();
	document.body.innerHTML = "";
});

function formsFrom(build: () => void) {
	const forms: InstanceType<typeof Form>[] = [];
	const addForm = Options.prototype.addForm;
	vi.spyOn(Options.prototype, "addForm").mockImplementation(function (
		this: InstanceType<typeof Options>,
		...args: Parameters<typeof addForm>
	) {
		const form = addForm.apply(this, args);
		forms.push(form);
		return form;
	});
	build();
	return forms;
}

function makeGuild(properties: Record<string, unknown> = {}, perms: string[] = ["MANAGE_GUILD"]) {
	const localuser = {
		info: {api: API, cdn: "http://cdn.test"},
		lookingguild: null,
		instanceConfig: undefined,
		channelfocus: null as unknown,
		favorites: {addReactEmoji: vi.fn()},
		session_id: "sess1",
		registerCommandNonce: vi.fn(),
		forgetCommandNonce: vi.fn(),
	};
	return Object.assign(Object.create(Guild.prototype), {
		id: "g1",
		headers: {},
		owner: localuser,
		properties: {
			name: "Test Server",
			icon: null,
			banner: null,
			discovery_splash: null,
			features: [],
			system_channel_flags: 0,
			system_channel_id: null,
			rules_channel_id: null,
			default_message_notifications: 0,
			verification_level: 0,
			...properties,
		},
		channels: [{id: "t1", name: "general", type: 0}],
		roles: [],
		roleids: new Map(),
		emojis: [],
		stickers: [],
		member: {hasPermission: (perm: string) => perms.includes(perm)},
	}) as InstanceType<typeof Guild>;
}

describe("verification level normalization and 50009 refusal copy", () => {
	it("clamps legacy level 4 and out-of-range values to 0..3", () => {
		expect(normalizeVerificationLevel(0)).toBe(0);
		expect(normalizeVerificationLevel(1)).toBe(1);
		expect(normalizeVerificationLevel(2)).toBe(2);
		expect(normalizeVerificationLevel(3)).toBe(3);
		expect(normalizeVerificationLevel(4)).toBe(3);
		expect(normalizeVerificationLevel(99)).toBe(3);
		expect(normalizeVerificationLevel(-1)).toBe(0);
		expect(normalizeVerificationLevel(undefined)).toBe(0);
		expect(normalizeVerificationLevel(NaN)).toBe(0);
	});

	it("turns 50009 into a plain sentence naming what is missing, without wrapping in requestFailed", async () => {
		const raw50009 = {
			code: 50009,
			message: "Channel verification level is too high for you to gain access",
		};
		expect(isVerificationRefusal(raw50009)).toBe(true);
		expect(isVerificationRefusal({code: 50013, message: "Missing Permissions"})).toBe(false);

		expect(serverReason(raw50009, {verificationLevel: 1})).toBe(I18n.guild.verificationBlocked1());
		expect(serverReason(raw50009, {verificationLevel: 2})).toBe(I18n.guild.verificationBlocked2());
		expect(serverReason(raw50009, {verificationLevel: 3})).toBe(I18n.guild.verificationBlocked3());
		// Old stored level 4 acts as 3.
		expect(serverReason(raw50009, {verificationLevel: 4})).toBe(I18n.guild.verificationBlocked3());
		expect(serverReason(raw50009, {verificationLevel: 0})).toBe(
			I18n.guild.verificationBlockedGeneric(),
		);
		expect(serverReason(raw50009)).toBe(I18n.guild.verificationBlockedGeneric());

		const res = Response.json(raw50009, {status: 403});
		const line = await refusalText(res, {verificationLevel: 2});
		expect(line).toBe(I18n.guild.verificationBlocked2());
		expect(line).not.toContain("Channel verification level is too high");
		expect(line).not.toContain("Try again in a moment");
	});
});

describe("guild verification level picker", () => {
	it("is hidden when the member lacks MANAGE_GUILD", () => {
		const guild = makeGuild({verification_level: 1}, ["BAN_MEMBERS"]);
		const forms = formsFrom(() => guild.generateSettings());
		expect(forms.find((f) => f.names.has("verification_level"))).toBeUndefined();
	});

	it("offers only levels 0..3 (never phone), explains role/owner/bot exemption, and only sends when changed", async () => {
		const guild = makeGuild({verification_level: 0});
		const sent = captureRequests(API + "/guilds/g1", () => Response.json({verification_level: 2}));
		const forms = formsFrom(() => guild.generateSettings());
		const verificationForm = forms.find((f) => f.names.has("verification_level"))!;
		expect(verificationForm).toBeDefined();

		// Open the Verification tab so its DOM is rendered.
		const verificationTab = [
			...document.querySelectorAll<HTMLButtonElement>(".SettingsButton"),
		].find((b) => b.textContent === I18n.guild.verification());
		expect(verificationTab).toBeDefined();
		verificationTab!.click();

		const radios = [...document.querySelectorAll<HTMLInputElement>('input[type="radio"]')];
		expect(radios).toHaveLength(4);
		expect(document.body.textContent).toContain(I18n.guild.verificationExplain());
		expect(document.body.textContent?.toLowerCase()).not.toContain("phone");

		// Unchanged submit sends no PATCH.
		await verificationForm.submit();
		expect(sent).toHaveLength(0);

		// Changing to level 2 sends only verification_level: 2 and updates guild.properties.
		(verificationForm.names.get("verification_level") as unknown as {index: number}).index = 2;
		await verificationForm.submit();
		expect(sent).toEqual([{verification_level: 2}]);
		expect(guild.properties.verification_level).toBe(2);

		// A subsequent Overview rename does not re-send verification_level.
		const overview = forms.find((f) => f.names.has("name"))!;
		(overview.names.get("name") as {value: string}).value = "Renamed";
		await overview.submit();
		expect(sent).toEqual([{verification_level: 2}, {name: "Renamed"}]);
	});

	it("shows an old stored level 4 as 3 and sends nothing unless changed", async () => {
		const guild = makeGuild({verification_level: 4});
		const sent = captureRequests(API + "/guilds/g1", () => Response.json({verification_level: 1}));
		const forms = formsFrom(() => guild.generateSettings());
		const verificationForm = forms.find((f) => f.names.has("verification_level"))!;
		const select = verificationForm.names.get("verification_level") as unknown as {index: number};

		expect(select.index).toBe(3);

		// Saving without changing sends no PATCH.
		await verificationForm.submit();
		expect(sent).toHaveLength(0);

		// Picking level 1 sends {verification_level: 1}.
		select.index = 1;
		await verificationForm.submit();
		expect(sent).toEqual([{verification_level: 1}]);
	});
});

describe("50009 refusal handling across user actions", () => {
	it("shows plain verification copy and calls onRes('NotOk') on refused message send", async () => {
		const realbox = document.createElement("div");
		realbox.id = "realbox";
		document.body.append(realbox);

		const guild = makeGuild({verification_level: 3});
		const channel = Object.assign(Object.create(Channel.prototype), {
			id: "c1",
			owner: guild,
			headers: {},
			makeFakeMessage: vi.fn(async () => ({progress: vi.fn(), failed: vi.fn(), void: vi.fn()})),
			slowmode: vi.fn(),
		}) as InstanceType<typeof Channel>;
		(guild.owner as unknown as {channelfocus: unknown}).channelfocus = channel;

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
				this.status = 403;
				this.response = {
					code: 50009,
					message: "Channel verification level is too high for you to gain access",
				};
				queueMicrotask(() => this.onload?.());
			}
		} as unknown as typeof XMLHttpRequest;

		try {
			const outcomes: string[] = [];
			await channel.sendMessage("keep my draft", {nonce: "n-50009"}, (outcome) => {
				outcomes.push(outcome);
				return true;
			});

			expect(outcomes).toEqual(["NotOk"]);
			const err = realbox.querySelector(".sendError");
			expect(err?.textContent).toBe(verificationRefusalText(3));
			expect(err?.textContent).not.toContain("Channel verification level is too high");
		} finally {
			globalThis.XMLHttpRequest = origXHR;
		}
	});

	it("shows plain verification copy when adding a reaction is refused with 50009", async () => {
		const guild = makeGuild({verification_level: 1});
		const channel = Object.assign(Object.create(Channel.prototype), {
			id: "c1",
			owner: guild,
			headers: {},
		}) as InstanceType<typeof Channel>;
		const message = Object.assign(Object.create(Message.prototype), {
			id: "m1",
			owner: channel,
			headers: {},
			reactions: [],
		}) as InstanceType<typeof Message>;

		captureRequests(`${API}/channels/c1/messages/m1/reactions/%F0%9F%91%8D/@me`, () =>
			Response.json(
				{code: 50009, message: "Channel verification level is too high for you to gain access"},
				{status: 403},
			),
		);

		await message.reactionToggle("\u{1F44D}");
		expect(document.body.textContent).toContain(I18n.guild.verificationBlocked1());
		expect(document.body.textContent).not.toContain("Channel verification level is too high");
	});

	it("shows plain verification copy directly on a 50009 slash command refusal", async () => {
		const guild = makeGuild({verification_level: 2});
		const channel = Object.assign(Object.create(Channel.prototype), {
			id: "c1",
			owner: guild,
			headers: {},
		}) as InstanceType<typeof Channel>;
		const cmd = Object.assign(Object.create(Command.prototype), {
			id: "cmd1",
			name: "hello",
			version: "1",
			applicationId: "app1",
			rawJson: {id: "cmd1", name: "hello", type: 1},
			options: [],
			state: new WeakMap([[channel, []]]),
			owner: guild,
		}) as InstanceType<typeof Command>;

		captureRequests(API + "/interactions", () =>
			Response.json(
				{code: 50009, message: "Channel verification level is too high for you to gain access"},
				{status: 403},
			),
		);

		const parent = document.createElement("div");
		const cmdEl = document.createElement("div");
		parent.append(cmdEl);
		document.body.append(parent);

		const ok = await cmd.submit(cmdEl, channel);
		expect(ok).toBe(false);
		expect(parent.querySelector(".commandError")?.textContent).toBe(
			I18n.guild.verificationBlocked2(),
		);
	});
});
