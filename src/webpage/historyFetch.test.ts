import {afterEach, describe, expect, it, onTestFinished, vi} from "vitest";

// The app's modules import each other in cycles that evaluate correctly only in the entry's
// order (index.ts imports localuser first).
await import("./localuser");
const {Channel} = await import("./channel");
const {InfiniteScroller} = await import("./infiniteScroller");
const {rateLimitRemaining} = await import("./utils/rateLimitWindows");

/** Settles within `ms`, or reports that it hung. */
const within = <T>(p: Promise<T>, ms = 1500) =>
	Promise.race([
		p.then(
			() => "settled",
			() => "settled",
		),
		new Promise<string>((res) => setTimeout(() => res("hung"), ms)),
	]);

/** A channel whose history already holds the messages a fetch would return, so the paging
 * paths link ids without building Message objects. */
function channelWith(ids: string[]) {
	const channel = Object.assign(Object.create(Channel.prototype), {
		id: "200",
		owner: {info: {api: "http://history.test/api/v9"}},
		headers: {},
		messages: new Map(ids.map((id) => [id, {id}])),
		idToPrev: new Map(),
		idToNext: new Map(),
		beforeProms: new Map(),
		afterProms: new Map(),
		historyFailures: 0,
	}) as InstanceType<typeof Channel>;
	// guild is a getter-only prototype accessor: shadow it per instance. Message construction
	// resolves the author through channel.guild.localuser.userMap.
	Object.defineProperty(channel, "guild", {
		value: {
			localuser: {
				info: {api: "http://history.test/api/v9"},
				userMap: new Map(),
				guilds: [],
				resolvemember: async () => undefined,
			},
		},
	});
	return channel;
}

afterEach(() => {
	vi.restoreAllMocks();
});

describe("a failed history fetch", () => {
	for (const [label, failure] of [
		["a network error", () => Promise.reject(new TypeError("Failed to fetch"))],
		[
			"a 429 error body",
			() =>
				Promise.resolve(Response.json({message: "rate limited", retry_after: 1}, {status: 429})),
		],
	] as const) {
		it(`(${label}) settles, and the next scroll-up fetches again`, async () => {
			const channel = channelWith(["9", "8"]);
			const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementationOnce(failure);

			expect(await within(channel.grabBefore("10"))).toBe("settled");
			expect(channel.idToPrev.has("10")).toBe(false);

			fetchMock.mockResolvedValueOnce(Response.json([{id: "9"}, {id: "8"}]));
			expect(await within(channel.grabBefore("10"))).toBe("settled");
			expect(channel.idToPrev.get("10")).toBe("9");
		});
	}

	it("isn't read as the channel's top by a second caller waiting on the same fetch", async () => {
		const channel = channelWith([]);
		Object.assign(channel, {lastmessage: undefined});
		channel.setUpInfiniteScroller();
		let fail!: () => void;
		vi.spyOn(globalThis, "fetch").mockImplementationOnce(
			() => new Promise((_, rej) => (fail = () => rej(new TypeError("Failed to fetch")))),
		);
		const ask = (id: string) => channel.infinite.getIDFromOffset(id, 1);

		const first = ask("10");
		const second = ask("20"); // arrives while the first page is in flight
		fail();

		expect(
			await first.then(
				() => "top",
				() => "retry later",
			),
		).toBe("retry later");
		expect(
			await second.then(
				() => "top",
				() => "retry later",
			),
		).toBe("retry later");
	});

	it("going forward settles too", async () => {
		const channel = channelWith([]);
		vi.spyOn(globalThis, "fetch").mockRejectedValueOnce(new TypeError("Failed to fetch"));
		expect(await within(channel.grabAfter("10"))).toBe("settled");
		expect(channel.idToNext.has("10")).toBe(false);
	});
});

describe("a history page whose messages can't be built", () => {
	// {id: "7"} isn't loaded and has no author, so building its Message throws mid-page.
	it("going back settles, and the next scroll-up asks again", async () => {
		const channel = channelWith([]);
		vi.spyOn(console, "error").mockImplementation(() => {});
		const fetchMock = vi
			.spyOn(globalThis, "fetch")
			.mockImplementation(async () => Response.json([{id: "7"}]));

		expect(await within(channel.grabBefore("10"))).toBe("settled");
		expect(channel.beforeProm).toBeUndefined();
		expect(fetchMock).toHaveBeenCalledTimes(1);

		expect(await within(channel.grabBefore("10"))).toBe("settled");
		expect(fetchMock).toHaveBeenCalledTimes(2);
	});

	it("going forward settles, and the next scroll-down asks again", async () => {
		const channel = channelWith([]);
		vi.spyOn(console, "error").mockImplementation(() => {});
		const fetchMock = vi
			.spyOn(globalThis, "fetch")
			.mockImplementation(async () => Response.json([{id: "7"}]));

		expect(await within(channel.grabAfter("10"))).toBe("settled");
		expect(channel.afterProm).toBeUndefined();
		expect(fetchMock).toHaveBeenCalledTimes(1);

		expect(await within(channel.grabAfter("10"))).toBe("settled");
		expect(fetchMock).toHaveBeenCalledTimes(2);
	});
});

describe("the message scroller after a failed page", () => {
	it("finishes rendering, and doesn't take the failure for the top of the channel", async () => {
		let fail = true;
		const asked: string[] = [];
		const scroller = new InfiniteScroller(
			async (id, offset) => {
				if (offset !== 1) return undefined;
				asked.push(id);
				if (id === "5" && fail) throw new TypeError("Failed to fetch");
				return id === "5" ? "4" : undefined;
			},
			(id) => {
				const div = document.createElement("div");
				div.textContent = "message " + id;
				return div;
			},
			async () => true,
		);
		const host = document.createElement("div");
		document.body.append(host);

		const shown = scroller.getDiv("5");
		expect(await within(shown)).toBe("settled");
		host.append(await shown);

		fail = false;
		await within(scroller.focus("5", false));
		expect(asked.filter((id) => id === "5").length).toBeGreaterThanOrEqual(2);
		expect(host.textContent).toContain("message 4");
		host.remove();
	});
});

describe("a rate-limited history fetch", () => {
	it("waits out the window once, retries, and the page lands", async () => {
		const channel = channelWith(["9", "8"]);
		const fetchMock = vi.spyOn(globalThis, "fetch");
		fetchMock.mockImplementationOnce(() =>
			Promise.resolve(Response.json({retry_after: 0.1}, {status: 429})),
		);
		fetchMock.mockImplementationOnce(() => Promise.resolve(Response.json([{id: "9"}, {id: "8"}])));

		expect(await within(channel.grabBefore("10"))).toBe("settled");
		expect(fetchMock).toHaveBeenCalledTimes(2);
		expect(channel.idToPrev.get("10")).toBe("9");
	});

	it("while the window lasts, further ticks fail fast instead of re-requesting", async () => {
		const channel = channelWith(["9", "8"]);
		const fetchMock = vi.spyOn(globalThis, "fetch");
		// The window's first caller: 429, and its own retry hits ANOTHER 429 — the window stays.
		fetchMock.mockImplementationOnce(() =>
			Promise.resolve(Response.json({retry_after: 0.2}, {status: 429})),
		);
		fetchMock.mockImplementationOnce(() =>
			Promise.resolve(Response.json({retry_after: 0.2}, {status: 429})),
		);

		const first = channel.grabBefore("10");
		await new Promise((res) => setTimeout(res, 50)); // inside the first caller's wait
		// A second tick inside the window asks the endpoint nothing.
		const second = channel.grabBefore("10");
		expect(await within(second)).toBe("settled");
		expect(fetchMock.mock.calls.length).toBe(2);
		expect(channel.idToPrev.has("10")).toBe(false);

		expect(await within(first)).toBe("settled");
		expect(fetchMock.mock.calls.length).toBe(2);
	});

	it("another call's failure doesn't release a window this call didn't arm", async () => {
		const failing = Object.assign(channelWith(["9", "8"]), {id: "201"});
		const limiting = Object.assign(channelWith(["9", "8"]), {id: "202"});
		// The same channel as `limiting`: its window is this channel's, so it asks nothing.
		const third = Object.assign(channelWith(["9", "8"]), {id: "202"});
		let fail!: () => void;
		const held = new Promise<Response>(
			(_, rej) => (fail = () => rej(new TypeError("Failed to fetch"))),
		);
		const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation((input) => {
			const url = String(input instanceof Request ? input.url : input);
			if (url.includes("/channels/201/")) return held;
			if (url.includes("/channels/203/")) return Promise.resolve(Response.json([{id: "9"}]));
			return Promise.resolve(Response.json({retry_after: 2}, {status: 429}));
		});
		// Call 1 is in flight (no window yet) when call 2 gets its 429 and arms one.
		const first = failing.grabBefore("10");
		const second = limiting.grabBefore("10");
		// Wait for the arm itself, not a fixed sleep: under load the 429's body read can outlast one.
		await vi.waitFor(() =>
			expect(
				rateLimitRemaining("http://history.test/api/v9/channels/202/messages"),
			).toBeGreaterThan(0),
		);
		// Call 1 now fails on the network: it armed nothing, so it releases nothing.
		fail();
		expect(await within(first)).toBe("settled");
		fetchMock.mockClear();

		// A tick inside call 2's window asks the endpoint nothing.
		expect(await within(third.grabBefore("10"))).toBe("settled");
		expect(fetchMock).not.toHaveBeenCalled();
		void second;
	});

	// RED (pre-change): at HEAD the history window is one global cell, so channel 203 fails fast.
	it("a rate limit on one channel's history doesn't hold another channel's", async () => {
		// Windows are per route, like the server's counters: one channel's history window never
		// holds another channel's.
		const limiting = Object.assign(channelWith(["9", "8"]), {id: "202"});
		const other = Object.assign(channelWith(["9", "8"]), {id: "203"});
		const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation((input) => {
			const url = String(input instanceof Request ? input.url : input);
			if (url.includes("/channels/202/")) {
				return Promise.resolve(Response.json({retry_after: 0.1}, {status: 429}));
			}
			return Promise.resolve(Response.json([{id: "9"}, {id: "8"}]));
		});
		// Channel 202's first page is 429ed, and its own retry is 429ed too: its window stays up.
		expect(await within(limiting.grabBefore("10"))).toBe("settled");
		fetchMock.mockClear();

		expect(await within(other.grabBefore("10"))).toBe("settled");
		expect(fetchMock).toHaveBeenCalledTimes(1);
		expect(other.idToPrev.get("10")).toBe("9");
	});

	it("a retry that is rate-limited again re-arms the window from its own retry_after", async () => {
		const channel = channelWith(["9", "8"]);
		const fetchMock = vi.spyOn(globalThis, "fetch");
		// 429 for 0.1 s, then the retry's own answer: 429 for 2 s.
		fetchMock.mockImplementationOnce(() =>
			Promise.resolve(Response.json({retry_after: 0.1}, {status: 429})),
		);
		fetchMock.mockImplementationOnce(() =>
			Promise.resolve(Response.json({retry_after: 2}, {status: 429})),
		);
		expect(await within(channel.grabBefore("10"))).toBe("settled");
		expect(fetchMock).toHaveBeenCalledTimes(2);

		// A paging tick shortly after, inside the second window, asks the endpoint nothing.
		await new Promise((res) => setTimeout(res, 20));
		expect(await within(channel.grabBefore("10"))).toBe("settled");
		expect(fetchMock).toHaveBeenCalledTimes(2);
	});

	it("once the window passes, the next tick asks again", async () => {
		const channel = channelWith(["9", "8"]);
		const fetchMock = vi.spyOn(globalThis, "fetch");
		fetchMock.mockImplementationOnce(() =>
			Promise.resolve(Response.json({retry_after: 0.05}, {status: 429})),
		);
		fetchMock.mockImplementationOnce(() =>
			Promise.resolve(Response.json({retry_after: 0.05}, {status: 429})),
		);
		await within(channel.grabBefore("10"));
		expect(channel.idToPrev.has("10")).toBe(false);

		await new Promise((res) => setTimeout(res, 80)); // past the window
		fetchMock.mockImplementationOnce(() => Promise.resolve(Response.json([{id: "9"}, {id: "8"}])));
		await within(channel.grabBefore("10"));
		expect(channel.idToPrev.get("10")).toBe("9");
	});
});

describe("jumping to a message the instance won't give", () => {
	/** A wire-shaped message the Message constructor can build. */
	function wireMessage(id: string) {
		return {
			id,
			type: 0,
			content: "",
			timestamp: "2026-10-28T12:00:00+00:00",
			edited_timestamp: null,
			author: {id: "author-1", username: "Neighbor"},
			attachments: [],
			embeds: [],
			stickers: [],
			reactions: [],
			flags: 0,
			pinned: false,
			tts: false,
			mention_everyone: false,
			mentions: [],
		};
	}

	it("fetches the single-message route, not an around query", async () => {
		const channel = channelWith([]);
		Object.assign(channel, {infinite: {snapBottom: () => () => {}}});
		const fetchy = vi
			.spyOn(globalThis, "fetch")
			.mockResolvedValueOnce(Response.json(wireMessage("5")));

		expect((await channel.getmessage("5"))?.id).toBe("5");
		expect(String(fetchy.mock.calls[0][0])).toContain("/messages/5");
		expect(String(fetchy.mock.calls[0][0])).not.toContain("around=");
	});

	// RED (pre-change): at HEAD any id reaches the URL, and URL resolution rewrites `..` —
	// the request would land on a different route than the one asked for.
	it("sends a non-snowflake id nowhere: no request at all", async () => {
		const channel = channelWith([]);
		const fetchy = vi.spyOn(globalThis, "fetch");

		expect(await channel.getmessage("../other")).toBeUndefined();
		expect(fetchy).not.toHaveBeenCalled();
	});

	// RED (pre-change): at HEAD the answer is accepted whatever id it carries.
	it("rejects an answer whose id isn't the one asked for", async () => {
		const channel = channelWith([]);
		Object.assign(channel, {infinite: {snapBottom: () => () => {}}});
		vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(Response.json(wireMessage("999")));

		expect(await channel.getmessage("5")).toBeUndefined();
		expect(channel.messages.size).toBe(0);
	});

	it("reads an error answer as no message, not as a message", async () => {
		const channel = channelWith([]);
		vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
			Response.json({message: "Missing Access", code: 50001}, {status: 403}),
		);

		expect(await channel.getmessage("5")).toBeUndefined();
	});

	it("reads a 404 for a deleted target as no message", async () => {
		const channel = channelWith([]);
		// getmessage builds the answer into a full Message, which reads the scroller.
		Object.assign(channel, {infinite: {snapBottom: () => () => {}}});
		vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
			Response.json({message: "Unknown Message", code: 10008}, {status: 404}),
		);

		expect(await channel.getmessage("5")).toBeUndefined();
		expect(channel.messages.size).toBe(0);
	});

	it("still answers the message when the instance has it", async () => {
		const channel = channelWith([]);
		Object.assign(channel, {infinite: {snapBottom: () => () => {}}});
		vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(Response.json(wireMessage("5")));

		expect((await channel.getmessage("5"))?.id).toBe("5");
	});

	it("takes the loading skeleton down when the lookup fails", async () => {
		const loading = document.createElement("div");
		loading.id = "loadingdiv";
		document.body.append(loading);
		onTestFinished(() => loading.remove());
		const channel = channelWith([]);
		// Slower than the 300 ms after which the skeleton shows, then the network drops.
		vi.spyOn(channel, "getMessages").mockReturnValueOnce(
			new Promise((_, rej) => setTimeout(() => rej(new TypeError("Failed to fetch")), 400)),
		);

		await channel.focus("5").catch(() => {});

		expect(loading.classList.contains("loading")).toBe(false);
	});

	it("skips infinite.focus when the target is missing in the already-open channel", async () => {
		const channel = channelWith(["9"]);
		const infiniteFocus = vi.fn();
		const getHTML = vi.spyOn(channel, "getHTML").mockResolvedValue(undefined);
		Object.assign(channel, {infinite: {focus: infiniteFocus}});
		(channel.guild.localuser as unknown as {channelfocus: unknown}).channelfocus = channel;
		vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
			Response.json({code: 10008, message: "Unknown Message"}, {status: 404}),
		);

		await channel.focus("missing");

		expect(getHTML).not.toHaveBeenCalled();
		expect(infiniteFocus).not.toHaveBeenCalled();
	});

	it("still opens another channel when jumping to a missing message, without calling infinite.focus", async () => {
		const channel = channelWith(["9"]);
		const infiniteFocus = vi.fn();
		const getHTML = vi.spyOn(channel, "getHTML").mockResolvedValue(undefined);
		Object.assign(channel, {infinite: {focus: infiniteFocus}});
		(channel.guild.localuser as unknown as {channelfocus: unknown}).channelfocus = null;
		vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
			Response.json({code: 10008, message: "Unknown Message"}, {status: 404}),
		);

		await channel.focus("missing");

		expect(getHTML).toHaveBeenCalledWith(true);
		expect(infiniteFocus).not.toHaveBeenCalled();
	});
});

describe("a history page that throws part-way through building", () => {
	// The fault is the fixture shape itself: `new Message({id: "7"})` crashes in giveData —
	// with no scroller stub, at infinite.snapBottom(), before the author read is reached.
	// If Message ever tolerates that, replace this with explicit fault injection — the
	// assertions below must not go green by accident.
	it("a page that fails part-way leaves the scroller able to retry", async () => {
		const channel = channelWith(["9"]);
		Object.assign(channel, {lastmessage: undefined});
		channel.setUpInfiniteScroller();
		vi.spyOn(console, "error").mockImplementation(() => {});
		vi.spyOn(globalThis, "fetch").mockImplementation(async () =>
			Response.json([{id: "9"}, {id: "7"}]),
		);

		await channel.grabBefore("10");
		// Nothing from a failed page is recorded — not even the id the throw came after.
		expect(channel.idToPrev.has("10")).toBe(false);
		const outcome = await channel.infinite.getIDFromOffset("9", 1).then(
			(v) => (v === undefined ? "top" : "id " + v),
			() => "retry later",
		);
		expect(outcome).toBe("retry later");
	});
});
