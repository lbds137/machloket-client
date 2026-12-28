import {afterEach, describe, expect, it, vi} from "vitest";
import {captureRequests} from "./test/setup";

// The app's modules import each other in cycles that evaluate correctly only in the entry's
// order (index.ts imports localuser first).
await import("./localuser");
const {Channel} = await import("./channel");
const {Message} = await import("./message");
const {InfiniteScroller} = await import("./infiniteScroller");
const {I18n} = await import("./i18n");
await I18n.done;

const API = "http://task402.test/api/v9";

afterEach(() => {
	vi.restoreAllMocks();
	vi.useRealTimers();
	document.body.replaceChildren();
});

function stubChannel(extra: Record<string, unknown> = {}) {
	return Object.assign(Object.create(Channel.prototype), {
		id: "c1",
		guild_id: "g1",
		name: "general",
		type: 0,
		children: [],
		headers: {Authorization: "t"},
		messages: new Map(),
		idToPrev: new Map(),
		idToNext: new Map(),
		fakeMessages: new Set(),
		nonceMap: new Map(),
		files: [],
		htmls: new WeakMap(),
		iconElm: new WeakRef(document.createElement("span")),
		voiceUsers: new WeakRef(document.createElement("div")),
		owner: {
			id: "g1",
			info: {api: API, cdn: ""},
			properties: {rules_channel_id: null},
			member: {hasPermission: () => true, isAdmin: () => true},
			localuser: {
				channelfocus: undefined,
				perminfo: {user: {}},
				fileExtange: vi.fn(),
			},
			perminfo: {channels: {}},
			channels: [],
		},
		perminfo: {collapsed: false, muted: false},
		infinite: {
			deleteId: vi.fn(),
			focus: vi.fn(async () => {}),
			addedBottom: vi.fn(async () => {}),
			delete: vi.fn(async () => {}),
		},
		...extra,
	}) as InstanceType<typeof Channel>;
}

describe("TASK-402 riders", () => {
	it("fetchPinnedMessages throws a controlled error when a 200 answer is not JSON", async () => {
		captureRequests(API + "/channels/c1/pins", () => new Response("<html>oops</html>"));
		const ch = stubChannel();
		await expect(ch.fetchPinnedMessages()).rejects.toThrow("Loading pins answered a non-list");
	});

	it("uploadFile throws a controlled error on non-JSON or malformed slot responses", async () => {
		const ch = stubChannel();
		const file = new File(["hello"], "note.txt", {type: "text/plain"});
		captureRequests(API + "/channels/c1/attachments", () => new Response("<html>bad</html>"));
		await expect(ch.uploadFile([file])).rejects.toThrow(
			"attachment upload failed: invalid slot response",
		);
		captureRequests(API + "/channels/c1/attachments", () => Response.json({}));
		await expect(ch.uploadFile([file])).rejects.toThrow(
			"attachment upload failed: invalid slot response",
		);
	});

	it("createguildHTML replaces drag handlers instead of stacking listeners on rebuild", () => {
		const ch = stubChannel();
		const div = ch.createguildHTML();
		const addSpy = vi.spyOn(div, "addEventListener");
		ch.createguildHTML();
		ch.createguildHTML();

		const dragEvents = new Set([
			"dragstart",
			"dragend",
			"dragenter",
			"dragover",
			"dragleave",
			"drop",
		]);
		const dragAdds = addSpy.mock.calls.filter(([type]) => dragEvents.has(String(type)));
		expect(dragAdds).toHaveLength(0);

		div.dispatchEvent(new Event("dragstart"));
		expect(Channel.dragged).toEqual([ch, div]);
		div.dispatchEvent(new Event("dragend"));
		expect(Channel.dragged).toEqual([]);
	});

	it("Message.deleteEvent resets topid when removing the first message, or advances to next", () => {
		const ch = stubChannel();
		const m1 = Object.assign(Object.create(Message.prototype), {
			id: "fake-1",
			owner: ch,
			message_reference: undefined,
		}) as InstanceType<typeof Message>;
		ch.messages.set(m1.id, m1);
		ch.lastmessage = m1;
		ch.lastmessageid = m1.id;
		ch.topid = m1.id;

		m1.deleteEvent();
		expect(ch.topid).toBe("");

		const m2 = Object.assign(Object.create(Message.prototype), {
			id: "m2",
			owner: ch,
			message_reference: undefined,
			generateMessage: vi.fn(),
		}) as InstanceType<typeof Message>;
		const m3 = Object.assign(Object.create(Message.prototype), {
			id: "m3",
			owner: ch,
			message_reference: undefined,
			generateMessage: vi.fn(),
		}) as InstanceType<typeof Message>;
		ch.messages.set(m2.id, m2);
		ch.messages.set(m3.id, m3);
		ch.idToNext.set(m2.id, m3.id);
		ch.idToPrev.set(m3.id, m2.id);
		ch.topid = m2.id;

		m2.deleteEvent();
		expect(ch.topid).toBe("m3");
	});

	it("Message.deleteEvent leaves topid alone when prev exists so grabBefore(prev) still fetches", async () => {
		const captured: string[] = [];
		const ch = stubChannel({
			beforeProms: new Map(),
			fetchHistoryPage: vi.fn(async (query: string) => {
				captured.push(query);
				return [];
			}),
		});
		(ch.owner as unknown as {localuser: {rebuildGen: number}}).localuser.rebuildGen = 0;
		const m1 = Object.assign(Object.create(Message.prototype), {
			id: "m1",
			owner: ch,
			message_reference: undefined,
			generateMessage: vi.fn(),
		}) as InstanceType<typeof Message>;
		const m2 = Object.assign(Object.create(Message.prototype), {
			id: "m2",
			owner: ch,
			message_reference: undefined,
			generateMessage: vi.fn(),
		}) as InstanceType<typeof Message>;
		ch.messages.set(m1.id, m1);
		ch.messages.set(m2.id, m2);
		ch.idToNext.set(m1.id, m2.id);
		ch.idToPrev.set(m2.id, m1.id);
		// Full 100-message page sets topid to the 99th message (m2) while m1 is older (prev).
		ch.topid = m2.id;

		m2.deleteEvent();
		expect(ch.topid).toBe(m2.id);

		await ch.grabBefore(m1.id);
		expect(captured).toEqual(["before=m1"]);
	});

	it("re-tapping the open channel catches a rejected focus() without unhandledrejection", async () => {
		const unhandled: unknown[] = [];
		const onUnhandled = (e: PromiseRejectionEvent) => {
			unhandled.push(e.reason);
			e.preventDefault();
		};
		window.addEventListener("unhandledrejection", onUnhandled);
		const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
		try {
			const typebox = Object.assign(document.createElement("div"), {
				id: "typebox",
				markdown: {boxEnabled: true, owner: undefined, txt: "", boxupdate: vi.fn()},
			});
			for (const id of ["scrollWrap", "chatArea", "voiceArea", "channelTopic"]) {
				const el = document.createElement("div");
				el.id = id;
				document.body.append(el);
			}
			document.body.append(typebox);
			const boom = new Error("focus failed");
			const focus = vi.fn(async () => {
				throw boom;
			});
			const ch = stubChannel({
				lastmessageid: "m1",
				collectBox: vi.fn(),
				infinite: {focus, deleteId: vi.fn(), addedBottom: vi.fn(), delete: vi.fn()},
			});
			ch.localuser.channelfocus = ch;
			ch.localuser.lookingguild = ch.owner;
			ch.localuser.pageTitle = vi.fn();

			await ch.getHTML(true);
			await new Promise((r) => setTimeout(r, 20));

			expect(focus).toHaveBeenCalledTimes(1);
			expect(errSpy).toHaveBeenCalledWith(boom);
			expect(unhandled).toEqual([]);
		} finally {
			window.removeEventListener("unhandledrejection", onUnhandled);
		}
	});

	it("renderForum catches a rejected initial forumSearch without unhandledrejection", async () => {
		const typediv = document.createElement("div");
		typediv.id = "typediv";
		const scrollWrap = document.createElement("div");
		scrollWrap.id = "scrollWrap";
		document.body.append(typediv, scrollWrap);

		const unhandled: unknown[] = [];
		const onUnhandled = (e: PromiseRejectionEvent) => {
			unhandled.push(e.reason);
			e.preventDefault();
		};
		window.addEventListener("unhandledrejection", onUnhandled);
		const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
		try {
			const boom = new Error("forum boom");
			const ch = stubChannel({
				type: 15,
				topic: "",
				availableTags: [],
				forumFilters: {sortActive: true, recentFirst: true, tagMatchAll: false, tags: []},
				hasPermission: () => false,
				forumSearch: vi.fn(async () => {
					throw boom;
				}),
			});

			ch.renderForum();
			await new Promise((r) => setTimeout(r, 20));

			expect(unhandled).toEqual([]);
			expect(errSpy).toHaveBeenCalledWith(boom);
		} finally {
			window.removeEventListener("unhandledrejection", onUnhandled);
		}
	});

	it("InfiniteScroller caps the detached 100ms attach poll and avoids duplicate loops", async () => {
		vi.useFakeTimers();
		const scroller = new InfiniteScroller(
			async () => undefined,
			(id) => {
				const el = document.createElement("div");
				el.textContent = "msg " + id;
				return el;
			},
			async () => true,
		);
		const setTimeoutSpy = vi.spyOn(globalThis, "setTimeout");
		await scroller.getDiv("1");
		const firstPolls = setTimeoutSpy.mock.calls.filter(([, ms]) => ms === 100).length;
		expect(firstPolls).toBe(1);

		// Calling focus while still detached must not start a second 100ms poll loop.
		await scroller.focus("1", false, true);
		expect(setTimeoutSpy.mock.calls.filter(([, ms]) => ms === 100)).toHaveLength(1);

		await vi.advanceTimersByTimeAsync(6000);
		const totalPolls = setTimeoutSpy.mock.calls.filter(([, ms]) => ms === 100).length;
		expect(totalPolls).toBe(50);

		await vi.advanceTimersByTimeAsync(2000);
		expect(setTimeoutSpy.mock.calls.filter(([, ms]) => ms === 100)).toHaveLength(50);
	});
});
