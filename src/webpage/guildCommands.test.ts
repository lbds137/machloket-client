import {describe, expect, it, vi} from "vitest";
import {captureRequests} from "./test/setup";
import type {commandJson as commandJsonT} from "./jsontypes.js";
import type {Localuser} from "./localuser";

// The app's modules import each other in cycles that evaluate correctly only in the entry's
// order (index.ts imports localuser first) — same bootstrap as pinsPanel.test.ts.
const {Localuser: LocaluserCtor} = await import("./localuser");
const {Guild} = await import("./guild");

const API_ROOT = "http://guild.test";

/** A Guild with only what getCommandsFetch reads: Guild's info getter resolves through its
 * owner, so the stub provides one (same Object.create pattern as the fixture). */
function guildWithId(id: string) {
	return Object.assign(Object.create(Guild.prototype), {
		id,
		owner: {
			info: {api: API_ROOT},
			headers: {"Content-type": "application/json", Authorization: "token"},
		},
	}) as InstanceType<typeof Guild>;
}

/** A Localuser with only what findCommands reads: the looking guild's commands and apps, the
 * focused channel (a pick calls its startCommand) and the CDN origin. `commands` receives the
 * stub, since every Command needs its owner. */
async function pickerUser({
	commands = () => [],
	apps = [],
	channelfocus,
}: {
	commands?: (owner: Localuser) => unknown[];
	apps?: unknown[];
	channelfocus?: unknown;
} = {}): Promise<Localuser> {
	const localuserModule = await import("./localuser");
	const localuser: Localuser = Object.assign(Object.create(localuserModule.Localuser.prototype), {
		lookingguild: {getCommands: async () => commands(localuser), apps},
		channelfocus,
		info: {cdn: "http://cdn.test"},
	});
	return localuser;
}

describe("application-command index fetch", () => {
	it("an error body (a non-200 answer) degrades to no commands, not a crash", async () => {
		captureRequests(
			API_ROOT + "/guilds/1554722916606791818/application-command-index",
			() =>
				new Response(JSON.stringify({code: 10013, message: "Unknown Guild"}), {
					status: 404,
					headers: {"Content-Type": "application/json"},
				}),
		);
		const direct = guildWithId("1554722916606791818");

		const {apps, commands} = await direct.getCommandsFetch();

		expect(apps).toEqual([]);
		expect(commands).toEqual([]);
	});

	it('the "@me" guild fetches the user command index, not a guild route', async () => {
		const sent = captureRequests(
			API_ROOT + "/users/@me/application-command-index",
			() =>
				new Response(
					JSON.stringify({
						applications: [{id: "300", name: "ProbeBot"}],
						application_commands: [
							{
								id: "900",
								type: 1,
								application_id: "300",
								name: "row9",
								description: "",
								dm_permission: true,
							},
						],
					}),
					{headers: {"Content-Type": "application/json"}},
				),
		);
		const direct = guildWithId("@me");

		const {apps, commands} = await direct.getCommandsFetch();

		expect(sent).toHaveLength(1);
		expect(apps).toEqual([{id: "300", name: "ProbeBot"}]);
		expect(commands).toHaveLength(1);
		expect((commands[0] as unknown as {name: string}).name).toBe("row9");
	});

	it("a DM context scopes the index to the focused channel's bots", async () => {
		captureRequests(
			API_ROOT + "/users/@me/application-command-index",
			() =>
				new Response(JSON.stringify({applications: [], application_commands: []}), {
					headers: {"Content-Type": "application/json"},
				}),
		);
		// captureRequests keys on origin+pathname (queries stripped), so the query is asserted
		// through a delegating fetch wrapper instead.
		const urls: string[] = [];
		const inner = globalThis.fetch;
		globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
			urls.push(String(input));
			return inner(input, init);
		}) as typeof fetch;
		const direct = guildWithId("@me");

		try {
			await direct.getCommandsFetch("200");
		} finally {
			globalThis.fetch = inner;
		}

		expect(urls.some((u) => u.includes("channel_id=200"))).toBe(true);
	});

	it("a command registered both globally and per-guild appears once", async () => {
		captureRequests(
			API_ROOT + "/guilds/1554722916606791818/application-command-index",
			() =>
				new Response(
					JSON.stringify({
						applications: [{id: "300", name: "Echo"}],
						application_commands: [
							{
								id: "1",
								type: 1,
								application_id: "300",
								name: "random",
								description: "",
								dm_permission: true,
							},
							{
								id: "2",
								type: 1,
								application_id: "300",
								name: "random",
								description: "",
								guild_id: "1554722916606791818",
								dm_permission: true,
							},
							{
								id: "3",
								type: 1,
								application_id: "300",
								name: "help",
								description: "",
								dm_permission: true,
							},
						],
					}),
					{headers: {"Content-Type": "application/json"}},
				),
		);
		const guild = guildWithId("1554722916606791818");

		const commands = (await guild.getCommands()) as unknown as {name: string}[];

		const names = commands.map((c) => c.name);
		expect(names).toEqual(["random", "help"]);
	});

	it("context-menu commands are stored but never offered in the slash popup", async () => {
		captureRequests(
			API_ROOT + "/guilds/1554722916606791818/application-command-index",
			() =>
				new Response(
					JSON.stringify({
						applications: [{id: "300", name: "Echo"}],
						application_commands: [
							{
								id: "1",
								type: 1,
								application_id: "300",
								name: "random",
								description: "",
								dm_permission: true,
							},
							{
								id: "2",
								type: 3,
								application_id: "300",
								name: "Inspect Message",
								description: "",
								dm_permission: true,
							},
						],
					}),
					{headers: {"Content-Type": "application/json"}},
				),
		);
		const guild = guildWithId("1554722916606791818");

		const slashCommands = await guild.getCommands();

		const names = (slashCommands as unknown as {name: string}[]).map((c) => c.name);
		expect(names).toContain("random");
		expect(names).not.toContain("Inspect Message");
	});

	it("a context-menu command sharing a slash command's name doesn't swallow it", async () => {
		captureRequests(
			API_ROOT + "/guilds/1554722916606791818/application-command-index",
			() =>
				new Response(
					JSON.stringify({
						applications: [{id: "300", name: "Echo"}],
						application_commands: [
							{
								id: "2",
								type: 2,
								application_id: "300",
								name: "profile",
								description: "",
								dm_permission: true,
							},
							{
								id: "1",
								type: 1,
								application_id: "300",
								name: "profile",
								description: "",
								dm_permission: true,
							},
						],
					}),
					{headers: {"Content-Type": "application/json"}},
				),
		);
		const guild = guildWithId("1554722916606791818");

		const commands = (await guild.getCommands()) as unknown as {name: string}[];

		expect(commands.map((c) => c.name)).toEqual(["profile"]);
	});

	it("a failed index fetch is not cached: the next ask fetches again", async () => {
		let calls = 0;
		captureRequests(API_ROOT + "/guilds/1554722916606791818/application-command-index", () => {
			calls++;
			return calls === 1
				? new Response("<html>502 Bad Gateway</html>", {status: 502})
				: new Response(
						JSON.stringify({
							applications: [],
							application_commands: [
								{
									id: "1",
									type: 1,
									application_id: "300",
									name: "random",
									description: "",
									dm_permission: true,
								},
							],
						}),
						{headers: {"Content-Type": "application/json"}},
					);
		});
		const guild = guildWithId("1554722916606791818");

		expect(await guild.getCommands()).toEqual([]);
		const again = (await guild.getCommands()) as unknown as {name: string}[];

		expect(calls).toBe(2);
		expect(again.map((c) => c.name)).toEqual(["random"]);
	});

	it("each DM keeps its own command list, fetched once, and the Apps menu reads that DM's", async () => {
		const perChannel: Record<string, {name: string; type: number}[]> = {
			A: [
				{name: "alpha", type: 1},
				{name: "Inspect A", type: 3},
			],
			B: [
				{name: "beta", type: 1},
				{name: "Inspect B", type: 3},
			],
		};
		const urls: string[] = [];
		const inner = globalThis.fetch;
		globalThis.fetch = (async (input: RequestInfo | URL) => {
			const url = new URL(String(input));
			urls.push(url.search);
			const list = perChannel[url.searchParams.get("channel_id") ?? ""] ?? [];
			return new Response(
				JSON.stringify({
					applications: [],
					application_commands: list.map((c, i) => ({
						id: String(i + 1),
						application_id: "300",
						description: "",
						dm_permission: true,
						...c,
					})),
				}),
				{headers: {"Content-Type": "application/json"}},
			);
		}) as typeof fetch;
		const direct = guildWithId("@me");
		const names = (list: unknown) => (list as {name: string}[]).map((c) => c.name);

		try {
			expect(names(await direct.getCommands("A"))).toEqual(["alpha"]);
			expect(names(await direct.getCommands("B"))).toEqual(["beta"]);
			expect(names(await direct.getCommands("A"))).toEqual(["alpha"]);
			expect(names(direct.cachedContextCommands("A"))).toEqual(["Inspect A"]);
			expect(names(direct.cachedContextCommands("B"))).toEqual(["Inspect B"]);
		} finally {
			globalThis.fetch = inner;
		}
		// One fetch per DM, not one per ask.
		expect(urls).toEqual(["?channel_id=A", "?channel_id=B"]);
	});

	it("interleaved DM findCommands calls keep each DM's own app icons instead of reading shared guild.apps", async () => {
		const inner = globalThis.fetch;
		let releaseA!: () => void;
		const gateA = new Promise<void>((res) => (releaseA = res));
		globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
			const scope = new URL(String(input)).searchParams.get("channel_id");
			if (scope === "DM_A") {
				await gateA;
				return new Response(
					JSON.stringify({
						applications: [{id: "app-a", name: "AlphaBot", icon: "icon-a"}],
						application_commands: [
							{
								id: "1",
								application_id: "app-a",
								name: "alpha",
								description: "",
								type: 1,
								dm_permission: true,
							},
						],
					}),
					{headers: {"Content-Type": "application/json"}},
				);
			}
			return new Response(
				JSON.stringify({
					applications: [{id: "app-b", name: "BetaBot", icon: "icon-b"}],
					application_commands: [
						{
							id: "2",
							application_id: "app-b",
							name: "beta",
							description: "",
							type: 1,
							dm_permission: true,
						},
					],
				}),
				{headers: {"Content-Type": "application/json"}},
			);
		}) as typeof fetch;

		const direct = guildWithId("@me");
		const boxA = document.createElement("div");
		const boxB = document.createElement("div");
		const localuser = Object.assign(Object.create(LocaluserCtor.prototype), {
			lookingguild: direct,
			channelfocus: {id: "DM_A"},
			info: {cdn: "http://cdn.test"},
			commandRecency: {},
		}) as InstanceType<typeof Localuser>;

		try {
			const callA = localuser.findCommands("", boxA, {} as never);
			localuser.channelfocus = {id: "DM_B"} as never;
			await localuser.findCommands("", boxB, {} as never);
			// DM_B finished and overwrote direct.apps; now release DM_A.
			releaseA();
			await callA;

			expect(boxA.querySelector("img")?.getAttribute("src")).toContain("/app-icons/app-a/icon-a");
			expect(boxB.querySelector("img")?.getAttribute("src")).toContain("/app-icons/app-b/icon-b");
		} finally {
			globalThis.fetch = inner;
		}
	});

	it("a command whose default permissions the member lacks isn't offered", async () => {
		const {Member} = await import("./member");
		captureRequests(
			API_ROOT + "/guilds/1554722916606791818/application-command-index",
			() =>
				new Response(
					JSON.stringify({
						applications: [{id: "300", name: "Echo"}],
						application_commands: [
							{
								id: "1",
								type: 1,
								application_id: "300",
								name: "random",
								description: "",
								dm_permission: true,
							},
							// MANAGE_MESSAGES (bit 13) required:
							{
								id: "2",
								type: 1,
								application_id: "300",
								name: "purge",
								description: "",
								dm_permission: true,
								default_member_permissions: "8192",
							},
							// ADMINISTRATOR (bit 3) required:
							{
								id: "3",
								type: 1,
								application_id: "300",
								name: "wipe",
								description: "",
								dm_permission: true,
								default_member_permissions: "8",
							},
						],
					}),
					{headers: {"Content-Type": "application/json"}},
				),
		);
		// The member holds MANAGE_MESSAGES and USE_APPLICATION_COMMANDS — no ADMINISTRATOR bit.
		const member = Object.create(Member.prototype);
		Object.defineProperty(member, "roles", {value: [{permissions: {allow: 8192n | (1n << 31n)}}]});
		const guild = Object.assign(Object.create(Guild.prototype), {
			id: "1554722916606791818",
			owner: {
				info: {api: API_ROOT},
				headers: {"Content-Type": "application/json", Authorization: "token"},
			},
			member,
		}) as InstanceType<typeof Guild>;

		const commands = await guild.getCommands();

		expect(commands.map((c) => c.name)).toEqual(["random", "purge"]);
	});

	it("an administrator is offered everything the index carries", async () => {
		const {Member} = await import("./member");
		captureRequests(
			API_ROOT + "/guilds/1554722916606791818/application-command-index",
			() =>
				new Response(
					JSON.stringify({
						applications: [{id: "300", name: "Echo"}],
						application_commands: [
							{
								id: "1",
								type: 1,
								application_id: "300",
								name: "random",
								description: "",
								dm_permission: true,
							},
							// Not the admin bit: only the administrator shortcut can pass this.
							{
								id: "2",
								type: 1,
								application_id: "300",
								name: "wipe",
								description: "",
								dm_permission: true,
								default_member_permissions: "8192",
							},
						],
					}),
					{headers: {"Content-Type": "application/json"}},
				),
		);
		const member = Object.create(Member.prototype);
		Object.defineProperty(member, "roles", {value: [{permissions: {allow: 8n}}]});
		const guild = Object.assign(Object.create(Guild.prototype), {
			id: "1554722916606791818",
			owner: {
				info: {api: API_ROOT},
				headers: {"Content-Type": "application/json", Authorization: "token"},
			},
			member,
		}) as InstanceType<typeof Guild>;

		const commands = await guild.getCommands();

		expect(commands.map((c) => c.name)).toEqual(["random", "wipe"]);
	});

	it("the guild owner is offered everything without needing an admin-role bit", async () => {
		const {Member} = await import("./member");
		captureRequests(
			API_ROOT + "/guilds/1554722916606791818/application-command-index",
			() =>
				new Response(
					JSON.stringify({
						applications: [{id: "300", name: "Echo"}],
						application_commands: [
							{
								id: "1",
								type: 1,
								application_id: "300",
								name: "random",
								description: "",
								dm_permission: true,
							},
							{
								id: "2",
								type: 1,
								application_id: "300",
								name: "purge",
								description: "",
								dm_permission: true,
								default_member_permissions: "8192",
							},
						],
					}),
					{headers: {"Content-Type": "application/json"}},
				),
		);
		// A fresh guild's owner: no roles beyond @everyone, no admin bit anywhere —
		// isAdmin() still calls them admin.
		const member = Object.create(Member.prototype);
		Object.defineProperty(member, "roles", {value: []});
		Object.defineProperty(member, "user", {value: {id: "me"}});
		const guild = Object.assign(Object.create(Guild.prototype), {
			id: "1554722916606791818",
			properties: {owner_id: "me"},
			owner: {
				info: {api: API_ROOT},
				headers: {"Content-Type": "application/json", Authorization: "token"},
			},
			member,
		}) as InstanceType<typeof Guild>;

		const commands = await guild.getCommands();

		expect(commands.map((c) => c.name)).toEqual(["random", "purge"]);
	});

	it('a command with default_member_permissions "0" (admins only) isn\'t offered to a plain member', async () => {
		const {Member} = await import("./member");
		captureRequests(
			API_ROOT + "/guilds/1554722916606791818/application-command-index",
			() =>
				new Response(
					JSON.stringify({
						applications: [{id: "300", name: "Echo"}],
						application_commands: [
							{
								id: "1",
								type: 1,
								application_id: "300",
								name: "random",
								description: "",
								dm_permission: true,
							},
							// Discord: "0" disables the command for everyone but owners and admins —
							// so does anything the server reads as 0n, "00" included.
							{
								id: "2",
								type: 1,
								application_id: "300",
								name: "adminonly",
								description: "",
								dm_permission: true,
								default_member_permissions: "0",
							},
							{
								id: "3",
								type: 1,
								application_id: "300",
								name: "zerozero",
								description: "",
								dm_permission: true,
								default_member_permissions: "00",
							},
							// null means everyone.
							{
								id: "4",
								type: 1,
								application_id: "300",
								name: "nullperms",
								description: "",
								dm_permission: true,
								default_member_permissions: null,
							},
						],
					}),
					{headers: {"Content-Type": "application/json"}},
				),
		);
		// A plain member: @everyone's usual bits (VIEW_CHANNEL | SEND_MESSAGES |
		// USE_APPLICATION_COMMANDS), no admin.
		const member = Object.create(Member.prototype);
		Object.defineProperty(member, "roles", {
			value: [{permissions: {allow: (1n << 10n) | (1n << 11n) | (1n << 31n)}}],
		});
		Object.defineProperty(member, "user", {value: {id: "me"}});
		const guild = Object.assign(Object.create(Guild.prototype), {
			id: "1554722916606791818",
			properties: {owner_id: "someone-else"},
			owner: {
				info: {api: API_ROOT},
				headers: {"Content-Type": "application/json", Authorization: "token"},
			},
			member,
		}) as InstanceType<typeof Guild>;

		const commands = await guild.getCommands();

		expect(commands.map((c) => c.name)).toEqual(["random", "nullperms"]);
	});
});

describe("command picker rows", () => {
	it("an archived thread shows the hint instead of command rows", async () => {
		const localuser = await pickerUser({channelfocus: {threadData: {archived: true}}});
		const box = document.createElement("div");
		document.body.append(box);
		try {
			await localuser.findCommands("r", box, {} as never);

			const hint = box.querySelector(".commandArchivedHint") as HTMLElement;
			expect(hint).not.toBeNull();
			expect(hint.textContent).not.toBe("");
			expect(box.querySelectorAll(".commandRow")).toHaveLength(0);
		} finally {
			box.remove();
		}
	});

	it("the hint survives search()'s synchronous wipe: the render lands after it", async () => {
		// search() calls findCommands without awaiting and wipes the box right after
		// (localuser.ts search()). A hint rendered synchronously inside the call is gone the
		// tick it is placed; the archived branch must render past the await, like every
		// surviving path. This reproduces that ordering: call unawaited, wipe same-tick,
		// then let the chain finish.
		const localuser = await pickerUser({channelfocus: {threadData: {archived: true}}});
		const box = document.createElement("div");
		document.body.append(box);
		try {
			const promise = localuser.findCommands("r", box, {} as never);
			box.innerHTML = "";
			await promise;

			expect(box.querySelector(".commandArchivedHint")).not.toBeNull();
		} finally {
			box.remove();
		}
	});

	it("a locked non-archived thread and a plain channel still show command rows and no hint", async () => {
		const {Command} = await import("./interactions/commands.js");
		const check = async (channelfocus: {threadData?: {archived: boolean; locked: boolean}}) => {
			const localuser = await pickerUser({
				commands: (owner) => [
					new Command(
						{
							id: "1",
							type: 1,
							application_id: "300",
							name: "random",
							description: "",
							dm_permission: true,
							nsfw: false,
							global_popularity_rank: 0,
							version: "1",
							handler: 1,
						},
						owner,
					),
				],
				apps: [{id: "300", name: "Echo", icon: null, description: "", flags: 0}],
				channelfocus,
			});
			const box = document.createElement("div");
			document.body.append(box);
			try {
				await localuser.findCommands("", box, {} as never);

				expect(box.querySelector(".commandArchivedHint")).toBeNull();
				expect([...box.querySelectorAll(".commandRowName")].map((s) => s.textContent)).toEqual([
					"/random",
				]);
			} finally {
				box.remove();
			}
		};

		await check({threadData: {archived: false, locked: true}});
		await check({});
	});

	it("each search-result row shows its bot: the app's icon, the /name, and the app's name", async () => {
		const {Command} = await import("./interactions/commands.js");
		const commandJson = (over: Partial<commandJsonT>): commandJsonT => ({
			id: "1",
			type: 1,
			application_id: "300",
			name: "random",
			description: "",
			dm_permission: true,
			nsfw: false,
			global_popularity_rank: 0,
			version: "1",
			handler: 1,
			...over,
		});
		const localuser = await pickerUser({
			commands: (owner) => [
				new Command(commandJson({id: "1", name: "random", application_id: "300"}), owner),
				new Command(commandJson({id: "2", name: "roll", application_id: "400"}), owner),
			],
			apps: [
				{id: "300", name: "Echo", icon: "ab", description: "", flags: 0},
				{id: "400", name: "Helper", icon: null, description: "", flags: 0},
			],
		});
		const box = document.createElement("div");
		document.body.append(box);
		try {
			await localuser.findCommands("r", box, {} as never);

			const rows = [...box.children];
			expect(rows).toHaveLength(2);
			const byName = (name: string) =>
				rows.find(
					(r) => r.querySelector(".commandRowName")?.textContent === "/" + name,
				) as HTMLElement;

			// An app with an icon: the CDN avatar precedes the name.
			const random = byName("random");
			const img = random.querySelector("img") as HTMLImageElement;
			expect(img.src.startsWith("http://cdn.test/app-icons/300/ab.png")).toBe(true);
			expect(random.querySelector(".commandRowApp")?.textContent).toBe("Echo");

			// An app without an icon: a letter stands in, and the name still names the bot.
			const roll = byName("roll");
			expect(roll.querySelector("img")).toBeNull();
			expect(roll.querySelector(".commandAppIconFallback")?.textContent).toBe("H");
			expect(roll.querySelector(".commandRowApp")?.textContent).toBe("Helper");

			// The name span is exactly "/name" — commit-on-space matches on that text.
			for (const name of ["random", "roll"]) {
				expect(byName(name).querySelector(".commandRowName")?.textContent).toBe("/" + name);
			}
		} finally {
			box.remove();
		}
	});

	it("the browse panel sections commands by bot, with a Frequently Used rail that filters", async () => {
		const {Command} = await import("./interactions/commands.js");
		// Recency keys carry the app id (invocationKey): random is Echo's (300), roll
		// Helper's (400).
		localStorage.setItem(
			"commandRecency",
			JSON.stringify({
				"300/random": Date.now() - 5000,
				"400/roll": Date.now(),
			}),
		);
		const commandJson = (over: Partial<commandJsonT>): commandJsonT => ({
			id: "1",
			type: 1,
			application_id: "300",
			name: "random",
			description: "A description",
			dm_permission: true,
			nsfw: false,
			global_popularity_rank: 0,
			version: "1",
			handler: 1,
			...over,
		});
		const started: unknown[] = [];
		const localuser = await pickerUser({
			commands: (owner) => [
				new Command(commandJson({id: "1", name: "random", application_id: "300"}), owner),
				new Command(commandJson({id: "2", name: "roll", application_id: "400"}), owner),
				new Command(commandJson({id: "3", name: "ask", application_id: "400"}), owner),
			],
			apps: [
				{id: "300", name: "Echo", icon: "ab", description: "Echo the bot", flags: 0},
				{id: "400", name: "Helper", icon: null, description: "Helps", flags: 0},
			],
			channelfocus: {startCommand: (c: unknown) => started.push(c)},
		});
		const box = document.createElement("div");
		document.body.append(box);
		try {
			await localuser.findCommands("", box, {} as never);

			// The rail: Frequently Used first, then the apps alphabetical.
			const rail = [...box.querySelectorAll(".searchRailButton")].map((b) =>
				b.getAttribute("aria-label"),
			);
			expect(rail).toEqual(["Frequently Used", "Echo", "Helper"]);

			// The body: recents (most recent first) above one section per app.
			const sections = [...box.querySelectorAll(".searchSectionTitle")].map((t) => t.textContent);
			expect(sections).toEqual(["Frequently Used", "Echo", "Helper"]);
			const recentsNames = [
				...box.querySelectorAll(".searchSection")[0].querySelectorAll(".commandRowName"),
			].map((s) => s.textContent);
			expect(recentsNames).toEqual(["/roll", "/random"]);
			// Every row names its bot at the far edge.
			const rollRow = [...box.querySelectorAll(".commandRow")].find(
				(r) => r.querySelector(".commandRowName")?.textContent === "/roll",
			) as HTMLElement;
			expect(rollRow.querySelector(".commandRowApp")?.textContent).toBe("Helper");

			// A rail tab filters the body to that app, titled by the app.
			(box.querySelectorAll(".searchRailButton")[1] as HTMLElement).click();
			expect([...box.querySelectorAll(".commandRowName")].map((s) => s.textContent)).toEqual([
				"/random",
			]);
			expect(box.querySelector(".searchPanelTitle")?.textContent).toContain("Echo");

			// ArrowLeft/Right walk the rail; Enter runs the selected row.
			localuser.keyup(new KeyboardEvent("keyup", {key: "ArrowRight"}));
			expect(box.querySelector(".searchPanelTitle")?.textContent).toContain("Helper");
			const keydown = new KeyboardEvent("keydown", {key: "ArrowRight", cancelable: true});
			localuser.keydown(keydown);
			expect(keydown.defaultPrevented).toBe(true);
			localuser.keyup(new KeyboardEvent("keyup", {key: "ArrowDown"}));
			localuser.keyup(new KeyboardEvent("keyup", {key: "Enter"}));
			expect(started).toHaveLength(1);
			// The selection walked DOWN one row: roll ran, not ask.
			expect((started[0] as {name: string}).name).toBe("roll");
			// Picking closed the popup.
			expect(box.childElementCount).toBe(0);
		} finally {
			box.remove();
			localStorage.removeItem("commandRecency");
		}
	});

	it("the picker lists one row per subcommand; picking one pre-selects it", async () => {
		const {Command} = await import("./interactions/commands.js");
		const commandJson = (over: Partial<commandJsonT>): commandJsonT => ({
			id: "1",
			type: 1,
			application_id: "300",
			name: "random",
			description: "A description",
			dm_permission: true,
			nsfw: false,
			global_popularity_rank: 0,
			version: "1",
			handler: 1,
			...over,
		});
		const started: {name?: string; branch?: string}[] = [];
		const localuser = await pickerUser({
			commands: (owner) => [
				new Command(
					commandJson({
						id: "1",
						name: "character",
						options: [
							{
								type: 1,
								name: "browse",
								description: "Browse characters",
								options: [{type: 3, name: "query", description: ""}],
							},
							{
								type: 1,
								name: "view",
								description: "View one",
								options: [{type: 3, name: "name", description: "", required: true}],
							},
						],
					}),
					owner,
				),
				new Command(commandJson({id: "2", name: "roll", application_id: "400"}), owner),
			],
			apps: [
				{id: "300", name: "Echo", icon: "ab", description: "Echo the bot", flags: 0},
				{id: "400", name: "Helper", icon: null, description: "Helps", flags: 0},
			],
			channelfocus: {
				startCommand: (c: {name: string}, branch?: string) => started.push({name: c.name, branch}),
			},
		});
		const box = document.createElement("div");
		document.body.append(box);
		// Recency keys carry the app id (invocationKey): roll belongs to Helper (400).
		localStorage.setItem("commandRecency", JSON.stringify({"400/roll": Date.now()}));
		try {
			await localuser.findCommands("", box, {} as never);

			// Discord's list: one row per runnable path, alphabetical by the full text.
			const sectionOf = (title: string) => {
				const sections = [...box.querySelectorAll(".searchSection")];
				return sections.find(
					(s) => s.querySelector(".searchSectionTitle")?.textContent === title,
				) as HTMLElement;
			};
			const rowsOf = (title: string) =>
				[...sectionOf(title).querySelectorAll(".commandRowName")].map((s) => s.textContent);
			expect(rowsOf("Echo")).toEqual(["/character browse", "/character view"]);
			expect(rowsOf("Helper")).toEqual(["/roll"]);

			// Base bold, sub path dimmer, and the SUB's own description.
			const browseRow = [...box.querySelectorAll(".commandRow")].find(
				(r) => r.querySelector(".commandRowName")?.textContent === "/character browse",
			) as HTMLElement;
			expect(browseRow.querySelector(".commandRowBase")?.textContent).toBe("/character");
			expect(browseRow.querySelector(".commandRowSubs")?.textContent).toBe(" browse");
			expect(browseRow.querySelector(".commandRowDesc")?.textContent).toBe("Browse characters");

			browseRow.click();
			expect(started).toEqual([{name: "character", branch: "browse"}]);
		} finally {
			box.remove();
			localStorage.removeItem("commandRecency");
		}
	});

	it("mention and channel popups put the BEST match on top, selected", async () => {
		const {Localuser} = await import("./localuser");
		const {User} = await import("./user.js");
		const member = (name: string, score: number) => {
			const user = Object.assign(Object.create(User.prototype), {
				compare: () => score,
				getpfpsrc: () => "",
			});
			Object.defineProperty(user, "name", {value: name, writable: true});
			return user;
		};
		const localuser = Object.assign(Object.create(LocaluserCtor.prototype), {
			lookingguild: {
				id: "100",
				members: [member("joel", 1), member("ajo", 2)],
				roles: [],
				member_count: 2,
				members_size: 2,
			},
			channelfocus: undefined,
		});
		const box = document.createElement("div");
		document.body.append(box);
		try {
			localuser.MDFineMentionGen("jo", "@jo", box, {} as never);
			const rows = [...box.children].map((c) => c.textContent);
			expect(rows[0]).toBe("@ajo"); // best match renders at the top…
			expect(box.querySelector("span.selected")?.textContent).toBe("@ajo"); // …selected
		} finally {
			box.remove();
		}

		const chanUser = Object.assign(Object.create(Localuser.prototype), {
			lookingguild: {
				channels: [
					{name: "general", visible: true, similar: () => 1},
					{name: "joys", visible: true, similar: () => 2},
				],
			},
		});
		const box2 = document.createElement("div");
		document.body.append(box2);
		try {
			chanUser.MDFindChannel("j", "#j", box2, {} as never);
			const rows = [...box2.children].map((c) => c.textContent);
			expect(rows[0]).toBe("# joys");
			expect(box2.querySelector("span.selected")?.textContent).toBe("# joys");
		} finally {
			box2.remove();
		}
	});

	it("mention popup keeps the top 8 matches when >8 candidates match", async () => {
		const {Localuser} = await import("./localuser");
		const {User} = await import("./user.js");
		const member = (name: string, score: number) => {
			const user = Object.assign(Object.create(User.prototype), {
				id: name,
				compare: () => score,
				getpfpsrc: () => "",
			});
			Object.defineProperty(user, "name", {value: name, writable: true});
			return user;
		};
		// 10 matching members: worst-first sort puts the best matches past index 7, so an
		// unsliced pass into MDSearchOptions (which stops at 8) would drop the top 2.
		const mentionUser = Object.assign(Object.create(Localuser.prototype), {
			lookingguild: {
				id: "100",
				members: [3, 10, 1, 8, 5, 9, 2, 7, 4, 6].map((n) => member(`m${n}`, n)),
				roles: [],
			},
			channelfocus: undefined,
		});
		const mentionBox = document.createElement("div");
		document.body.append(mentionBox);
		try {
			mentionUser.MDFineMentionGen("m", "@m", mentionBox, {} as never);
			const rows = [...mentionBox.children].map((c) => c.textContent);
			expect(rows).toEqual(["@m10", "@m9", "@m8", "@m7", "@m6", "@m5", "@m4", "@m3"]);
			expect(mentionBox.querySelector("span.selected")?.textContent).toBe("@m10");
		} finally {
			mentionBox.remove();
		}
	});

	it("channel popup keeps the top 8 matches when >8 channels match", async () => {
		const {Localuser} = await import("./localuser");
		const chanUser = Object.assign(Object.create(Localuser.prototype), {
			lookingguild: {
				id: "100",
				channels: [3, 10, 1, 8, 5, 9, 2, 7, 4, 6].map((n) => ({
					id: String(n),
					name: `c${n}`,
					visible: true,
					similar: () => n,
				})),
			},
		});
		const chanBox = document.createElement("div");
		document.body.append(chanBox);
		try {
			chanUser.MDFindChannel("c", "#c", chanBox, {} as never);
			const rows = [...chanBox.children].map((c) => c.textContent);
			expect(rows).toEqual(["# c10", "# c9", "# c8", "# c7", "# c6", "# c5", "# c4", "# c3"]);
			expect(chanBox.querySelector("span.selected")?.textContent).toBe("# c10");
		} finally {
			chanBox.remove();
		}
	});

	it("emoji popup keeps the top 8 matches when >8 emoji match", async () => {
		const {Localuser} = await import("./localuser");
		// 10 custom guild emojis with distinct lengths matching "zxq": shorter names score
		// higher, so requesting 10 worst-first from Emoji.searchEmoji drops the 2 best.
		const emojiNames = Array.from({length: 10}, (_, i) => "zxq" + "x".repeat(i));
		const emojiUser = Object.assign(Object.create(Localuser.prototype), {
			guilds: [
				{
					id: "100",
					info: {cdn: "http://cdn.test"},
					emojis: [...emojiNames].reverse().map((name, i) => ({id: String(900 + i), name})),
				},
			],
			favorites: {addEmoji: () => {}},
		});
		const emojiBox = document.createElement("div");
		document.body.append(emojiBox);
		try {
			emojiUser.findEmoji("zxq", ":zxq", emojiBox, {} as never);
			const rows = [...emojiBox.children].map((c) => c.textContent);
			expect(rows).toEqual(emojiNames.slice(0, 8));
			expect(emojiBox.querySelector("span.selected")?.textContent).toBe("zxq");
		} finally {
			emojiBox.remove();
		}
	});

	it("a command-less context renders an empty popup that doesn't eat Enter", async () => {
		const localuser = await pickerUser();
		const box = document.createElement("div");
		document.body.append(box);
		try {
			await localuser.findCommands("", box, {} as never);

			expect(box.childElementCount).toBe(0);
			// No handlers stuck holding the keyboard: Enter falls through to sending.
			expect(localuser.keyup(new KeyboardEvent("keyup", {key: "Enter"}))).toBe(false);
		} finally {
			box.remove();
		}
	});
});

describe("space commits a typed command name", () => {
	async function picker(options: commandJsonT["options"]) {
		const {Command} = await import("./interactions/commands.js");
		const started: {name: string; branch?: string}[] = [];
		const localuser = await pickerUser({
			commands: (owner) => [
				new Command(
					{
						id: "1",
						type: 1,
						application_id: "300",
						name: "character",
						description: "",
						dm_permission: true,
						nsfw: false,
						global_popularity_rank: 0,
						version: "1",
						handler: 1,
						options,
					},
					owner,
				),
			],
			channelfocus: {
				startCommand: (command: {name: string}, branch?: string) =>
					started.push({name: command.name, branch}),
			},
		});
		const box = document.createElement("div");
		document.body.append(box);
		await localuser.findCommands("character", box, {} as never);
		return {localuser, box, started};
	}

	it("a command made only of subcommands starts on its base name, branch picker open", async () => {
		const {localuser, box, started} = await picker([
			{type: 1, name: "browse", description: ""},
			{type: 1, name: "view", description: ""},
		]);
		try {
			expect(localuser.commitTypedCommand("/character", box)).toBe(true);
			expect(started).toEqual([{name: "character", branch: undefined}]);
		} finally {
			box.remove();
		}
	});

	it("an exact '/name sub' still commits that subcommand", async () => {
		const {localuser, box, started} = await picker([
			{type: 1, name: "browse", description: ""},
			{type: 1, name: "view", description: ""},
		]);
		try {
			expect(localuser.commitTypedCommand("/character view", box)).toBe(true);
			expect(started).toEqual([{name: "character", branch: "view"}]);
		} finally {
			box.remove();
		}
	});

	it("a partial name commits nothing", async () => {
		const {localuser, box, started} = await picker([{type: 1, name: "browse", description: ""}]);
		try {
			expect(localuser.commitTypedCommand("/char", box)).toBe(false);
			expect(started).toEqual([]);
		} finally {
			box.remove();
		}
	});
});
