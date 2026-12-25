import {expect, it, vi} from "vitest";

// The app's modules import each other in cycles that evaluate correctly only in the entry's
// order (index.ts imports localuser first).
const {Localuser} = await import("./localuser");
const {User} = await import("./user");
const {I18n} = await import("./i18n");
const {captureRequests} = await import("./test/setup");
await I18n.done;

const API = "http://users.test/api/v9";
// A snowflake from after Discord's epoch, so resolve asks the server.
const ID = "1553128655016763450";

function session() {
	return Object.assign(Object.create(Localuser.prototype), {
		info: {api: API, cdn: "http://users.test/cdn"},
		headers: {},
		userMap: new Map(),
		userResMap: new Map(),
		guilds: [],
	}) as InstanceType<typeof Localuser>;
}

const reply = (status: number, body: unknown) => () =>
	new Response(JSON.stringify(body), {status, headers: {"Content-Type": "application/json"}});

it("a user the server doesn't know (Discord's 10013) resolves to the not-found user", async () => {
	captureRequests(`${API}/users/${ID}/profile`, reply(404, {code: 10013, message: "Unknown User"}));

	await expect(session().getUser(ID)).resolves.toMatchObject({
		username: I18n.friends.notfound(),
	});
});

it("a failed lookup isn't remembered: the next one asks again", async () => {
	const lu = session();
	captureRequests(`${API}/users/${ID}/profile`, reply(500, {message: "Internal Server Error"}));
	await lu.getUser(ID).catch(() => {});

	captureRequests(
		`${API}/users/${ID}/profile`,
		reply(200, {
			user: {id: ID, username: "ann", discriminator: "0", avatar: null, public_flags: 0},
		}),
	);

	await expect(lu.getUser(ID)).resolves.toMatchObject({username: "ann"});
});

it("a 404/10013 unknown user is negatively cached until TTL expires", async () => {
	vi.useFakeTimers();
	try {
		const lu = session();
		const sent = captureRequests(
			`${API}/users/${ID}/profile`,
			reply(404, {code: 10013, message: "Unknown User"}),
		);

		await expect(lu.getUser(ID)).resolves.toMatchObject({
			username: I18n.friends.notfound(),
		});
		await expect(lu.getUser(ID)).resolves.toMatchObject({
			username: I18n.friends.notfound(),
		});
		expect(sent).toHaveLength(1);

		vi.advanceTimersByTime(5 * 60_000 + 1);
		captureRequests(
			`${API}/users/${ID}/profile`,
			reply(200, {
				user: {id: ID, username: "late", discriminator: "0", avatar: null, public_flags: 0},
			}),
		);
		await expect(lu.getUser(ID)).resolves.toMatchObject({username: "late"});
	} finally {
		vi.useRealTimers();
	}
});

it("a negatively cached miss is cleared by User.checkuser once that user appears", async () => {
	const lu = session();
	const sent = captureRequests(
		`${API}/users/${ID}/profile`,
		reply(404, {code: 10013, message: "Unknown User"}),
	);

	await lu.getUser(ID);
	expect(sent).toHaveLength(1);

	User.checkuser(
		{id: ID, username: "arrived", discriminator: "0", avatar: null, public_flags: 0},
		lu,
	);
	await expect(lu.getUser(ID)).resolves.toMatchObject({username: "arrived"});
	expect(sent).toHaveLength(1);

	// Removing from userMap proves clearUserNotFound actually evicted the negative entry.
	lu.userMap.delete(ID);
	await lu.getUser(ID);
	expect(sent).toHaveLength(2);
});

it("evicts the oldest negative cache entry past USER_NOT_FOUND_MAX without pre-epoch IDs polluting it", async () => {
	const lu = session();
	const fetched: string[] = [];
	const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
		const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
		fetched.push(url);
		return new Response(JSON.stringify({code: 10013, message: "Unknown User"}), {
			status: 404,
			headers: {"Content-Type": "application/json"},
		});
	});
	try {
		const base = 1553128655016763450n;
		const firstId = String(base);
		// Fill the negative cache to its cap (500).
		for (let i = 0; i < Localuser.USER_NOT_FOUND_MAX; i++) {
			await lu.getUser(String(base + BigInt(i)));
		}
		expect(fetched).toHaveLength(Localuser.USER_NOT_FOUND_MAX);

		// Pre-epoch IDs resolve locally and must not evict real 404 entries.
		for (let i = 1; i <= 10; i++) {
			await lu.getUser(String(i));
		}
		await lu.getUser(firstId);
		expect(fetched).toHaveLength(Localuser.USER_NOT_FOUND_MAX);

		// One more real 404 evicts the oldest entry (firstId).
		await lu.getUser(String(base + BigInt(Localuser.USER_NOT_FOUND_MAX)));
		expect(fetched).toHaveLength(Localuser.USER_NOT_FOUND_MAX + 1);

		await lu.getUser(firstId);
		expect(fetched).toHaveLength(Localuser.USER_NOT_FOUND_MAX + 2);
	} finally {
		fetchSpy.mockRestore();
	}
});

it("drops a stale in-flight 404 when rebuildGen advances before it resolves", async () => {
	const lu = session();
	lu.rebuildGen = 1;
	let release!: () => void;
	const gate = new Promise<void>((r) => (release = r));
	const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementationOnce(async () => {
		await gate;
		return new Response(JSON.stringify({code: 10013, message: "Unknown User"}), {
			status: 404,
			headers: {"Content-Type": "application/json"},
		});
	});
	try {
		const first = lu.getUser(ID);
		// Simulate gottenReady() advancing rebuildGen while the 404 is still in flight.
		lu.rebuildGen = 2;
		release();
		await expect(first).resolves.toMatchObject({username: I18n.friends.notfound()});

		// Must not be negatively cached: a second getUser hits the network again.
		const sent = captureRequests(
			`${API}/users/${ID}/profile`,
			reply(200, {
				user: {id: ID, username: "fresh", discriminator: "0", avatar: null, public_flags: 0},
			}),
		);
		await expect(lu.getUser(ID)).resolves.toMatchObject({username: "fresh"});
		expect(sent).toHaveLength(1);
	} finally {
		fetchSpy.mockRestore();
	}
});

it("returns the arrived user and skips negative caching when a user enters userMap while a 404 is in flight", async () => {
	const lu = session();
	let release!: () => void;
	const gate = new Promise<void>((r) => (release = r));
	const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementationOnce(async () => {
		await gate;
		return new Response(JSON.stringify({code: 10013, message: "Unknown User"}), {
			status: 404,
			headers: {"Content-Type": "application/json"},
		});
	});
	try {
		const pending = lu.getUser(ID);
		User.checkuser(
			{id: ID, username: "arrived", discriminator: "0", avatar: null, public_flags: 0},
			lu,
		);
		release();
		await expect(pending).resolves.toMatchObject({username: "arrived"});

		// Removing from userMap proves the stale 404 was not cached either.
		lu.userMap.delete(ID);
		const sent = captureRequests(
			`${API}/users/${ID}/profile`,
			reply(200, {
				user: {id: ID, username: "refetched", discriminator: "0", avatar: null, public_flags: 0},
			}),
		);
		await expect(lu.getUser(ID)).resolves.toMatchObject({username: "refetched"});
		expect(sent).toHaveLength(1);
	} finally {
		fetchSpy.mockRestore();
	}
});
