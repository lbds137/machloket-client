import {afterEach, describe, expect, it, vi} from "vitest";

// The app's modules import each other in cycles that evaluate correctly only in the entry's
// order (index.ts imports localuser first) — same bootstrap as guildCommands.test.ts.
await import("./localuser");
const {Localuser, MEMBER_LOOKUP_TIMEOUT_MS} = await import("./localuser");
const {Guild} = await import("./guild");

const GUILD_ID = "1553128655016763450";
const ROLE_ID = "1553128655016763451";

/** A Guild with only what update() reads and writes, built from READY-shaped properties. */
function guildFixture(lookingguild: boolean) {
	const owner: {
		headers: object;
		info: object;
		guildhtml: Map<string, HTMLElement>;
		lookingguild?: unknown;
	} = Object.assign(Object.create(Localuser.prototype), {
		headers: {Authorization: "token"},
		info: {cdn: "http://cdn.test"},
		guildhtml: new Map(),
		dragMap: new WeakMap(),
	});
	const guild = Object.assign(Object.create(Guild.prototype), {
		id: GUILD_ID,
		owner,
		properties: {
			name: "Old name",
			owner_id: "100",
			icon: "abc",
			features: [],
			system_channel_id: "1",
		},
		channels: [],
		roleids: new Map([[ROLE_ID, {id: ROLE_ID}]]),
	}) as InstanceType<typeof Guild>;
	if (lookingguild) owner.lookingguild = guild;
	return guild;
}

/** What Spacebar's PATCH /guilds/:id emits: guild.toJSON() with emojis, roles and stickers loaded. */
function guildUpdatePayload() {
	return {
		id: GUILD_ID,
		name: "New name",
		owner_id: "200",
		icon: "abc",
		features: ["COMMUNITY"],
		system_channel_id: "2",
		large: false,
		member_count: 3,
		emojis: [],
		stickers: [],
		roles: [{id: ROLE_ID, name: "@everyone"}],
	} as unknown as Parameters<InstanceType<typeof Guild>["update"]>[0];
}

afterEach(() => document.getElementById("serverName")?.remove());

describe("GUILD_UPDATE", () => {
	it("keeps the role index, so role lookups still resolve after a server edit", () => {
		const guild = guildFixture(false);

		guild.update(guildUpdatePayload());

		expect(guild.roleids.get(ROLE_ID)).toEqual({id: ROLE_ID});
	});

	it("applies the edited properties (name, owner, system channel)", () => {
		const guild = guildFixture(false);

		guild.update(guildUpdatePayload());

		expect(guild.properties.name).toBe("New name");
		expect(guild.properties.owner_id).toBe("200");
		expect(guild.properties.system_channel_id).toBe("2");
		expect(guild.properties.features).toEqual(["COMMUNITY"]);
	});

	it("clears a channel the edit unset (the server omits a null channel id)", () => {
		const guild = guildFixture(false);
		const payload = guildUpdatePayload() as unknown as Record<string, unknown>;
		delete payload.system_channel_id;

		guild.update(payload as unknown as Parameters<typeof guild.update>[0]);

		expect(guild.properties.system_channel_id).toBeNull();
	});

	it("redraws the sidebar icon when only the name changed", () => {
		const guild = guildFixture(false);
		const oldIcon = document.createElement("div");
		document.body.append(oldIcon);
		guild.HTMLicon = oldIcon;

		guild.update(guildUpdatePayload());

		expect(oldIcon.isConnected).toBe(false);
		expect(guild.HTMLicon).not.toBe(oldIcon);
		guild.HTMLicon.remove();
	});

	it("does not copy the payload's collections into properties", () => {
		const guild = guildFixture(false);

		guild.update(guildUpdatePayload());

		expect(guild.properties).not.toHaveProperty("roles");
		expect(guild.properties).not.toHaveProperty("emojis");
		expect(guild.properties).not.toHaveProperty("stickers");
	});

	it("renames the open server's header", () => {
		const header = document.createElement("h2");
		header.id = "serverName";
		header.textContent = "Old name";
		document.body.append(header);
		const guild = guildFixture(true);

		guild.update(guildUpdatePayload());

		expect(header.textContent).toBe("New name");
	});

	it("leaves the header alone when another server is open", () => {
		const header = document.createElement("h2");
		header.id = "serverName";
		header.textContent = "Other server";
		document.body.append(header);
		const guild = guildFixture(false);

		guild.update(guildUpdatePayload());

		expect(header.textContent).toBe("Other server");
	});
});

describe("searching members", () => {
	it("a search with no match answers with no members instead of never", async () => {
		const searchMap = new Map<string, (chunk: unknown) => void>();
		const ws = {send: () => {}};
		const guild = Object.assign(Object.create(Guild.prototype), {
			id: GUILD_ID,
			owner: {ws, searchMap},
		}) as InstanceType<typeof Guild>;

		const search = guild.searchMembers(10, "nobody");
		const [answer] = searchMap.values();
		answer({chunk_index: 0, chunk_count: 1, nonce: "n", members: [], presences: []});

		expect(
			await Promise.race([search, new Promise((res) => setTimeout(() => res("hung"), 500))]),
		).toEqual([]);
	});

	it("while disconnected, a search answers with no members", async () => {
		const guild = Object.assign(Object.create(Guild.prototype), {
			id: GUILD_ID,
			owner: {ws: undefined, searchMap: new Map()},
		}) as InstanceType<typeof Guild>;

		expect(
			await Promise.race([
				guild.searchMembers(10, "x"),
				new Promise((res) => setTimeout(() => res("hung"), 500)),
			]),
		).toEqual([]);
	});

	it("an unanswered search times out with no members and clears searchMap", async () => {
		vi.useFakeTimers();
		try {
			const searchMap = new Map<string, (chunk: unknown) => void>();
			const ws = {readyState: WebSocket.OPEN, send: () => {}};
			const guild = Object.assign(Object.create(Guild.prototype), {
				id: GUILD_ID,
				owner: {ws, searchMap},
			}) as InstanceType<typeof Guild>;

			let settled: unknown = "pending";
			const search = guild.searchMembers(10, "nobody").then((res) => {
				settled = res;
			});
			expect(searchMap.size).toBe(1);

			await vi.advanceTimersByTimeAsync(MEMBER_LOOKUP_TIMEOUT_MS);

			expect(settled).toEqual([]);
			expect(searchMap.size).toBe(0);
			await search;
		} finally {
			vi.useRealTimers();
		}
	});

	it("while a socket is still connecting or closed, a search answers with no members", async () => {
		const searchMap = new Map<string, (chunk: unknown) => void>();
		const send = vi.fn();
		const guild = Object.assign(Object.create(Guild.prototype), {
			id: GUILD_ID,
			owner: {ws: {readyState: WebSocket.CONNECTING, send}, searchMap},
		}) as InstanceType<typeof Guild>;

		expect(
			await Promise.race([
				guild.searchMembers(10, "x"),
				new Promise((res) => setTimeout(() => res("hung"), 500)),
			]),
		).toEqual([]);
		expect(send).not.toHaveBeenCalled();
		expect(searchMap.size).toBe(0);
	});

	it("a search whose getUser lookup hangs still settles via the timeout instead of hanging forever", async () => {
		vi.useFakeTimers();
		try {
			const searchMap = new Map<string, (chunk: unknown) => void>();
			const guild = Object.assign(Object.create(Guild.prototype), {
				id: GUILD_ID,
				owner: {
					ws: {readyState: WebSocket.OPEN, send: () => {}},
					searchMap,
					userMap: new Map(),
					getUser: () => new Promise(() => {}),
				},
			}) as InstanceType<typeof Guild>;

			let settled: unknown = "pending";
			const search = guild.searchMembers(10, "a").then((res) => {
				settled = res;
			});
			const [answer] = searchMap.values();
			answer({
				chunk_index: 0,
				chunk_count: 1,
				nonce: "n",
				members: [{id: "u1", roles: []}],
				presences: [],
			});

			await vi.advanceTimersByTimeAsync(MEMBER_LOOKUP_TIMEOUT_MS);
			expect(settled).toEqual([]);
			await search;
		} finally {
			vi.useRealTimers();
		}
	});

	it("a synchronous ws.send failure in searchMembers cleans up searchMap and answers empty", async () => {
		const searchMap = new Map<string, (chunk: unknown) => void>();
		const guild = Object.assign(Object.create(Guild.prototype), {
			id: GUILD_ID,
			owner: {
				ws: {
					readyState: WebSocket.OPEN,
					send() {
						throw new Error("socket closing");
					},
				},
				searchMap,
			},
		}) as InstanceType<typeof Guild>;

		expect(await guild.searchMembers(10, "x")).toEqual([]);
		expect(searchMap.size).toBe(0);
	});
});
