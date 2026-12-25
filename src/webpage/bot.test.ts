import {afterEach, expect, it, vi} from "vitest";
import {captureRequests} from "./test/setup";

// The app's modules import each other in cycles that evaluate correctly only in the entry's
// order (index.ts imports localuser first).
await import("./localuser");
const {Bot} = await import("./bot");
const {User} = await import("./user");
const {makeBotOwner} = await import("./test/botOwner");

const API = "http://bot.test/api/v9";

afterEach(() => {
	vi.restoreAllMocks();
	document.body.replaceChildren();
});

// Bot used to take its user as `mainuserjson` and re-wrap it (`new User(this.json, …)` in
// settings()) — the caller passed a real User behind an unknown-cast, so the "json" round
// tripped back through checkuser/userupdate. It now holds the User it is given and drives
// settings() off that instance; this pin holds that contract so the wrap cannot quietly
// return.
it("Bot holds the caller's User instead of re-wrapping it", async () => {
	captureRequests(API + "/users/@me/guilds/", () => Response.json([]));
	vi.spyOn(User.prototype, "buildprofile").mockResolvedValue(document.createElement("div"));
	const owner = await makeBotOwner(API);
	const bot = new User(
		{
			id: "9001",
			username: "botty",
			discriminator: "0001",
			avatar: null,
			bot: true,
			public_flags: 0,
			badge_ids: [],
			accent_color: 0,
			bio: "",
			premium_type: 0,
			premium_since: "",
			theme_colors: null,
		},
		owner,
		true,
	);
	const clone = vi.spyOn(bot, "clone");
	const botc = new Bot(bot, "token", owner);
	expect(botc.user).toBe(bot);

	botc.settings();
	expect(clone).toHaveBeenCalledOnce();
	expect(clone.mock.instances[0]).toBe(bot);
});

// InviteMaker builds its invite URL upfront and updates it synchronously from each
// PermissionToggle's onflip hook (no 100 ms polling interval).
it("InviteMaker renders the invite URL immediately with no timer and updates on toggle", async () => {
	vi.useFakeTimers();
	try {
		const {Dialog} = await import("./settings");
		const {Permissions} = await import("./permissions");
		const dialog = new Dialog("");
		const form = dialog.options.addForm("", () => {});
		dialog.show();
		const base = vi.getTimerCount();

		Bot.InviteMaker("1", form, {wellknown: "http://bot.test"} as never);
		expect(vi.getTimerCount()).toBe(base);

		const expectedUrl = (perms: bigint) => {
			const params = new URLSearchParams();
			params.set("instance", "http://bot.test");
			params.set("client_id", "1");
			params.set("scope", "bot");
			params.set("permissions", perms.toString());
			return `${location.origin}/oauth2/authorize?${params.toString()}`;
		};

		const urlSpan = () =>
			[...document.querySelectorAll<HTMLSpanElement>("span")].find((el) =>
				el.textContent?.startsWith(`${location.origin}/oauth2/authorize?`),
			);

		expect(urlSpan()?.textContent).toBe(expectedUrl(0n));

		const infos = [...Permissions.info()];
		const switches = document.querySelectorAll<HTMLButtonElement>("button.permSwitch");
		expect(switches.length).toBe(infos.length);

		const bit0 = Permissions.bit(infos[0].name as Parameters<typeof Permissions.bit>[0]);
		const bit1 = Permissions.bit(infos[1].name as Parameters<typeof Permissions.bit>[0]);

		switches[0].click();
		expect(urlSpan()?.textContent).toBe(expectedUrl(bit0));

		switches[1].click();
		expect(urlSpan()?.textContent).toBe(expectedUrl(bit0 | bit1));

		switches[0].click();
		expect(urlSpan()?.textContent).toBe(expectedUrl(bit1));
		expect(vi.getTimerCount()).toBe(base);
	} finally {
		vi.useRealTimers();
	}
});

// An off-page generator starts no polling timer, so leaving it unshown or detaching it
// never leaks an interval.
it("InviteMaker created off-page starts no timer and still updates once shown", async () => {
	vi.useFakeTimers();
	try {
		const {Dialog} = await import("./settings");
		const {Permissions} = await import("./permissions");
		const dialog = new Dialog("");
		const form = dialog.options.addForm("", () => {});
		const base = vi.getTimerCount();

		Bot.InviteMaker("42", form, {wellknown: "http://bot.test"} as never);
		expect(vi.getTimerCount()).toBe(base);

		dialog.show();
		const params = new URLSearchParams();
		params.set("instance", "http://bot.test");
		params.set("client_id", "42");
		params.set("scope", "bot");
		params.set("permissions", "0");
		const urlSpan = () =>
			[...document.querySelectorAll<HTMLSpanElement>("span")].find((el) =>
				el.textContent?.startsWith(`${location.origin}/oauth2/authorize?`),
			);
		expect(urlSpan()?.textContent).toBe(`${location.origin}/oauth2/authorize?${params.toString()}`);

		const infos = [...Permissions.info()];
		const firstBit = Permissions.bit(infos[0].name as Parameters<typeof Permissions.bit>[0]);
		const firstSwitch = document.querySelector<HTMLButtonElement>("button.permSwitch");
		expect(firstSwitch).not.toBeNull();
		firstSwitch!.click();
		params.set("permissions", firstBit.toString());
		expect(urlSpan()?.textContent).toBe(`${location.origin}/oauth2/authorize?${params.toString()}`);
		expect(vi.getTimerCount()).toBe(base);
	} finally {
		vi.useRealTimers();
	}
});
