import {expect, it, onTestFinished, vi} from "vitest";

// The app's modules import each other in cycles that evaluate correctly only in the entry's
// order (index.ts imports localuser first).
await import("./localuser");
const {Message} = await import("./message");
const {InfiniteScroller} = await import("./infiniteScroller");
const {messageIn} = await import("./test/interactionFixture");

const css = await (await fetch(new URL("./public/style.css", import.meta.url))).text();
document.head.insertAdjacentHTML("beforeend", `<style>${css}</style>`);

const BODY = 50;
const VIEW = 300;
const GROUP = ["20", "21", "22", "23", "24"];
const authorOf = (id: string, username: string, relationshipType?: number) => ({
	id,
	username,
	name: username,
	relationshipType,
	// Header-render stubs: the real User methods would fetch avatars/members.
	buildpfp: () => {
		const el = document.createElement("div");
		el.style.cssText = "height:40px; width:40px;";
		return el;
	},
	bind: () => {},
	subName: () => {},
	getCustomBadges: async () => [],
	members: new Map(),
});

function messageAt(
	channel: unknown,
	id: string,
	author: {id: string; username: string; relationshipType?: number},
): InstanceType<typeof Message> {
	return Object.assign(Object.create(Message.prototype), {
		mentions: new Set<string>(),
		id,
		type: 0,
		flags: 0,
		author,
		owner: channel,
		headers: {},
		timestamp: new Date(2026, 9, 12, 11, 0).toISOString(),
		content: {
			makeHTML: () => {
				const d = document.createElement("div");
				d.style.height = BODY + "px";
				d.textContent = "body " + id;
				return d;
			},
			rawString: "body " + id,
			textContent: "body " + id,
			onUpdate: () => {},
		},
		reactions: [],
		embeds: [],
		attachments: [],
		stickers: [],
		edited_timestamp: null,
	}) as unknown as InstanceType<typeof Message>;
}

async function buildScroller(
	ids: string[],
	getIDFromOffset?: (id: string, offset: number) => Promise<string | undefined>,
	idToPrev = new Map<string, string>(),
	idToNext = new Map<string, string>(),
	{
		focus = "30",
		onOpen,
		anchor = true,
	}: {
		focus?: string;
		onOpen?: (msgs: Map<string, InstanceType<typeof Message>>) => void;
		anchor?: boolean;
	} = {},
) {
	const {channel} = messageIn("guild-1");
	Object.assign(channel.owner as object, {localuser: {resolvemember: async () => undefined}});
	(channel.localuser as {user: unknown}).user = {id: "me"};
	const msgs = new Map<string, InstanceType<typeof Message>>();
	const blockerAuthor = authorOf("blocker", "blocker", 2);
	for (const [i, id] of ids.entries()) {
		const blocked = GROUP.includes(id);
		msgs.set(id, messageAt(channel, id, blocked ? blockerAuthor : authorOf("u" + id, "user" + id)));
		if (i > 0) idToPrev.set(id, ids[i - 1]);
		if (i < ids.length - 1) idToNext.set(id, ids[i + 1]);
	}

	const root = document.createElement("div");
	root.style.cssText = `height:${VIEW}px; overflow-y:auto;`;
	document.body.append(root);
	onTestFinished(() => root.remove());

	const infinite = new InfiniteScroller(
		getIDFromOffset ?? (async (id, offset) => (offset === 1 ? idToPrev.get(id) : idToNext.get(id))),
		(id: string): HTMLElement => {
			let m = msgs.get(id);
			if (!m) {
				const blocked = GROUP.includes(id);
				m = messageAt(channel, id, blocked ? blockerAuthor : authorOf("u" + id, "user" + id));
				msgs.set(id, m);
			}
			m.div = document.createElement("div");
			return m.generateMessage() as HTMLElement;
		},
		async () => true,
		() => {},
	);
	Object.assign(channel as object, {messages: msgs, idToPrev, idToNext, infinite});
	// The virtual cursor sits at (0,0): scrolling moves messages under it, firing the hover
	// handler. Nothing it gates on is under test, so every permission reads as denied.
	Object.assign(channel as object, {hasPermission: () => false});
	infinite.div = root;
	if (!anchor) root.style.overflowAnchor = "none";
	await infinite.getDiv(focus, false);
	onOpen?.(msgs);

	// IntersectionObserver delivery is async: the per-element ResizeObserver must be
	// observing the visible messages before any operation is measured.
	await vi.waitFor(() => {
		expect(infinite.getVisibleIds().length).toBeGreaterThan(2);
	});
	return {channel, msgs, infinite, root, idToPrev, idToNext};
}

const settle = async () => {
	await new Promise((r) => setTimeout(r, 200));
};

const topOf = (msgs: Map<string, InstanceType<typeof Message>>, id: string) =>
	msgs.get(id)!.div!.getBoundingClientRect().top;

/** Scroll so the collapsed group's bar sits fully above the scroller's top edge. */
function placeGroupAboveFold(
	root: HTMLDivElement,
	msgs: Map<string, InstanceType<typeof Message>>,
) {
	const bar = msgs.get("20")!.div!;
	root.scrollTop +=
		bar.getBoundingClientRect().top - root.getBoundingClientRect().top + bar.offsetHeight + 10;
}

const collapsedBarSpan = (msgs: Map<string, InstanceType<typeof Message>>) =>
	msgs.get("20")!.div!.querySelector(".blocked span") as HTMLSpanElement;

const expandedHideSpan = (msgs: Map<string, InstanceType<typeof Message>>) =>
	msgs.get("20")!.div!.querySelector("span.blocked") as HTMLSpanElement;

it("expanding a blocked bar above the viewport engages the scroll compensation", async () => {
	// Measured: with the bar scrolled off the top, Chromium's scroll
	// anchoring absorbs most — not all — of the expansion on this layout (~100px of ~280px
	// growth reached the view). Pinned: the compensation engages (the scroll moves up) and
	// the visible content never rides the full growth, which a manual double-compensation
	// fighting the anchor would produce.
	const full = Array.from({length: 40}, (_, i) => String(i + 1));
	const idToPrev = new Map<string, string>();
	const idToNext = new Map<string, string>();
	const {msgs, root} = await buildScroller(
		full,
		async (id, offset) => (offset === 1 ? idToPrev.get(id) : idToNext.get(id)),
		idToPrev,
		idToNext,
	);

	placeGroupAboveFold(root, msgs);
	await settle();
	const before = topOf(msgs, "27");
	const scrollTopBefore = root.scrollTop;
	const heightBefore = root.scrollHeight;

	collapsedBarSpan(msgs).click();
	await settle();
	const grew = root.scrollHeight - heightBefore;
	expect(grew).toBeGreaterThan(0);
	expect(root.scrollTop).toBeGreaterThan(scrollTopBefore);
	expect(Math.abs(topOf(msgs, "27") - before)).toBeLessThan(grew);

	// The collapse unwinds the compensation: the scroll returns toward where it was.
	const scrollTopExpanded = root.scrollTop;
	expandedHideSpan(msgs).click();
	await settle();
	expect(root.scrollTop).toBeLessThan(scrollTopExpanded);
});

it("deleting a message next to a collapsed blocked group lets the flow slide", async () => {
	// Measured: the messages below a deleted visible message slide up by
	// its height — the natural flow Discord shows. This pins the absence of a compensator
	// fighting it.
	const full = Array.from({length: 40}, (_, i) => String(i + 1));
	const idToPrev = new Map<string, string>();
	const idToNext = new Map<string, string>();
	const {msgs, root} = await buildScroller(
		full,
		async (id, offset) => (offset === 1 ? idToPrev.get(id) : idToNext.get(id)),
		idToPrev,
		idToNext,
	);

	placeGroupAboveFold(root, msgs);
	await settle();
	const before = topOf(msgs, "27");
	const h25 = msgs.get("25")!.div!.offsetHeight;
	msgs.get("25")!.deleteEvent();
	await settle();
	const slide = before - topOf(msgs, "27");
	expect(slide).toBeGreaterThan(h25 - 12);
	expect(slide).toBeLessThanOrEqual(h25 + 12);
});

it("history loading above a collapsed blocked group while scrolling up holds the view", async () => {
	let olderLoaded = false;
	const idToPrev = new Map<string, string>();
	const idToNext = new Map<string, string>();
	const {channel, msgs, infinite, root} = await buildScroller(
		Array.from({length: 21}, (_, i) => String(i + 20)),
		async (id, offset) => {
			if (offset !== 1) return idToNext.get(id);
			if (idToPrev.has(id)) return idToPrev.get(id);
			if (id === "20") {
				// Mirrors channel.ts's stub: a page that hasn't loaded yet fails the walk
				// (the failure is not linked, so a later fill asks again).
				if (!olderLoaded) throw new Error("history page failed");
				return "19";
			}
			return undefined;
		},
		idToPrev,
		idToNext,
	);

	// The initial fill appends in batches: wait for the whole page before measuring, then
	// place message 30 in the view explicitly (the scroller's own centering never scrolls
	// here — the list grows downward from the focused message).
	await vi.waitFor(() => {
		expect(root.children[0]!.children.length).toBe(21);
	});
	await settle();
	const thirty = msgs.get("30")!.div!;
	root.scrollTop =
		thirty.getBoundingClientRect().top -
		root.getBoundingClientRect().top +
		thirty.offsetHeight / 2 -
		VIEW / 2;
	await settle();
	root.scrollTop -= 400;
	// The user's scroll moved the window; the position it lands at is what must hold while
	// the page above loads.
	const afterScroll = topOf(msgs, "27");
	olderLoaded = true;
	for (let i = 10; i < 20; i++) {
		msgs.set(String(i), messageAt(channel, String(i), authorOf("u" + i, "user" + i)));
		if (i > 10) idToPrev.set(String(i), String(i - 1));
		idToNext.set(String(i), String(i + 1));
	}

	// The fill the IntersectionObserver refocus runs mid-scroll: the walk hits the loaded
	// range's top, the pending page arrives, and everything prepends above the group.
	await (infinite as unknown as {fillIn: (refill?: boolean) => Promise<void>}).fillIn(true);
	await vi.waitFor(
		() => {
			expect(root.children[0]!.children.length).toBe(31);
		},
		{timeout: 4000},
	);
	await settle();
	expect(Math.abs(topOf(msgs, "27") - afterScroll)).toBeLessThanOrEqual(1);
});

/** Messages 1..n with the newest one opened, unless `focus` names another. `onOpen` runs as
 * soon as the list is up, before any observer has reported a row. */
async function openChannel(
	n: number,
	{focus, onOpen, anchor = true}: {focus?: string; onOpen?: Grow; anchor?: boolean} = {},
) {
	const idToPrev = new Map<string, string>();
	const idToNext = new Map<string, string>();
	// Clear of the blocked group's ids, so every row is a plain message.
	const ids = Array.from({length: n}, (_, i) => String(i + 100));
	return buildScroller(ids, undefined, idToPrev, idToNext, {
		focus: focus ?? ids.at(-1)!,
		onOpen,
		anchor,
	});
}
type Grow = (msgs: Map<string, InstanceType<typeof Message>>) => void;

/** An image arriving in this message: its row gains the height. */
const grow = (msgs: Map<string, InstanceType<typeof Message>>, id: string, by: number) => {
	const image = document.createElement("div");
	image.style.cssText = `height:${by}px; flex:none;`;
	msgs.get(id)!.div!.append(image);
};

const fromBottom = (root: HTMLElement) => root.scrollHeight - root.scrollTop - root.clientHeight;

it("a channel opened at its newest message stays there when an image lands straight away", async () => {
	const {root} = await openChannel(20, {onOpen: (msgs) => grow(msgs, "117", 200)});
	await settle();
	expect(root.scrollHeight).toBeGreaterThan(VIEW + 200);
	expect(fromBottom(root)).toBeLessThan(4);
});

it("a view at the newest message stays there while images in it load", async () => {
	const {msgs, root} = await openChannel(20);
	await settle();
	expect(fromBottom(root)).toBeLessThan(4);
	grow(msgs, "118", 300);
	grow(msgs, "117", 120);
	await settle();
	expect(fromBottom(root)).toBeLessThan(4);
	grow(msgs, "118", 20);
	await settle();
	expect(fromBottom(root)).toBeLessThan(4);
});

for (const anchor of [true, false]) {
	const browser = anchor ? "" : ", in a browser without scroll anchoring";

	it(`a reader at the top keeps their place while an image below loads${browser}`, async () => {
		const {msgs, root} = await openChannel(20, {anchor, focus: "100"});
		root.scrollTop = 0;
		await settle();
		const before = topOf(msgs, "100");
		grow(msgs, "101", 300);
		await settle();
		expect(topOf(msgs, "100") - before).toBeCloseTo(0, 0);
	});

	it(`a reader mid-history keeps their place while images load around them${browser}`, async () => {
		const {msgs, root} = await openChannel(30, {anchor, focus: "115"});
		await settle();
		// The top of 114 sits at the view's top edge: 113 is out of sight above, 115 in it.
		root.scrollTop += topOf(msgs, "114") - root.getBoundingClientRect().top;
		await settle();
		const before = topOf(msgs, "114");
		grow(msgs, "115", 300);
		await settle();
		expect(topOf(msgs, "114") - before).toBeCloseTo(0, 0);
	});

	it(`a reader just above the newest message isn't pulled down to it${browser}`, async () => {
		const {msgs, root} = await openChannel(20, {anchor});
		await settle();
		root.scrollTop -= 60;
		await settle();
		const first = [...msgs.keys()].find(
			(id) => topOf(msgs, id) >= root.getBoundingClientRect().top,
		)!;
		const before = topOf(msgs, first);
		grow(msgs, "119", 300);
		await settle();
		expect(topOf(msgs, first) - before).toBeCloseTo(0, 0);
	});
}

it("without scroll anchoring, an image growing a row cut off by the top edge is made up for", async () => {
	const {msgs, root} = await openChannel(30, {anchor: false, focus: "115"});
	await settle();
	const row = msgs.get("114")!.div!;
	root.scrollTop += topOf(msgs, "114") - root.getBoundingClientRect().top + row.offsetHeight / 2;
	await settle();
	const before = topOf(msgs, "115");
	grow(msgs, "114", 300);
	await settle();
	expect(topOf(msgs, "115") - before).toBeCloseTo(0, 0);
});

it("jumping from the newest message to an old one stays at the old one while images load", async () => {
	const {msgs, infinite, root} = await openChannel(40);
	await settle();
	expect(fromBottom(root)).toBeLessThan(4);
	await infinite.focus("110", false, true);
	grow(msgs, "111", 300);
	await settle();
	const view = root.getBoundingClientRect();
	expect(topOf(msgs, "110")).toBeGreaterThanOrEqual(view.top);
	expect(topOf(msgs, "110")).toBeLessThan(view.bottom);
	expect(fromBottom(root)).toBeGreaterThan(100);
});

it("deleting the newest message leaves the view following the one before it", async () => {
	const {msgs, root} = await openChannel(20, {focus: "105"});
	await settle();
	root.scrollTop = root.scrollHeight;
	await settle();
	const newest = msgs.get("119")!;
	const row = newest.div!;
	newest.deleteEvent();
	await settle();
	expect(row.isConnected).toBe(false);
	expect(fromBottom(root)).toBeLessThan(4);
	grow(msgs, "117", 300);
	await settle();
	expect(fromBottom(root)).toBeLessThan(4);
});

it("a jump that has nowhere to scroll leaves the view following the newest message", async () => {
	const {msgs, infinite, root} = await openChannel(20);
	await settle();
	await infinite.focus("118", false);
	await settle();
	expect(fromBottom(root)).toBeLessThan(4);
	grow(msgs, "117", 300);
	await settle();
	expect(fromBottom(root)).toBeLessThan(4);
});

it("a jump near the newest message stays put when the older page arrives late", async () => {
	const idToPrev = new Map<string, string>();
	const idToNext = new Map<string, string>();
	const ids = Array.from({length: 120}, (_, i) => String(i + 100));
	let slow = false;
	const {msgs, infinite, root} = await buildScroller(
		ids,
		async (id, offset) => {
			if (offset !== 1) return idToNext.get(id);
			if (slow) {
				slow = false;
				await settle();
			}
			return idToPrev.get(id);
		},
		idToPrev,
		idToNext,
		{focus: "100"},
	);
	root.scrollTop = 200;
	await settle();
	// Everything from the target down fits the view, but takes more than half of it.
	const rows = Math.floor((VIEW * 0.85) / msgs.get("101")!.div!.offsetHeight);
	const target = ids.at(-rows)!;
	expect(msgs.get(target)!.div?.isConnected ?? false).toBe(false);
	slow = true;
	await infinite.focus(target, false, true);
	expect(fromBottom(root)).toBeGreaterThan(4);
	expect(offCentre(root, msgs, target)).toBeLessThan(2);
	await settle();
	expect(fromBottom(root)).toBeGreaterThan(4);
	// The view itself grew when the page landed, after the jump had been placed for it.
	expect(offCentre(root, msgs, target)).toBeLessThan(2);
});

/** How far this message's middle is from the middle of the view. */
const offCentre = (
	root: HTMLElement,
	msgs: Map<string, InstanceType<typeof Message>>,
	id: string,
) => {
	const view = root.getBoundingClientRect();
	const row = msgs.get(id)!.div!.getBoundingClientRect();
	return Math.abs(row.top + row.height / 2 - (view.top + view.height / 2));
};

/** What can happen in the first frames of a glide, while the view is still at the bottom. */
const interruptions: [string, (at: Awaited<ReturnType<typeof openChannel>>) => void][] = [
	["an image loads below it", ({msgs}) => grow(msgs, "139", 40)],
	["the view gets shorter", ({root}) => (root.style.height = VIEW - 40 + "px")],
	["a message changes", ({infinite}) => infinite.snapBottom()()],
];
for (const [what, interrupt] of interruptions) {
	it(`a glide away from the newest message arrives when ${what} as it starts`, async () => {
		const at = await openChannel(40);
		const {msgs, infinite, root} = at;
		await settle();
		expect(fromBottom(root)).toBeLessThan(4);
		await infinite.focus("110", false);
		interrupt(at);
		await vi.waitFor(() => expect(offCentre(root, msgs, "110")).toBeLessThan(50), {timeout: 3000});
	});
}

it("a glide away from the newest message outlasts a snap taken before it", async () => {
	const {msgs, infinite, root} = await openChannel(40);
	await settle();
	const snap = infinite.snapBottom();
	await infinite.focus("110", false);
	snap();
	await vi.waitFor(() => expect(offCentre(root, msgs, "110")).toBeLessThan(2), {timeout: 3000});
});

it("a glide away from the newest message doesn't count as reaching it", async () => {
	const {msgs, infinite, root} = await openChannel(40);
	// Past the scroll handler's half-second debounce, so it looks at the glide's first frames.
	await new Promise((r) => setTimeout(r, 700));
	await infinite.focus("137", false);
	// What the channel does there when it has unread messages. Set once the glide is under way:
	// the fill before it calls this too, for a list that doesn't fill its parent.
	const reached = vi.fn(() => infinite.toBottom());
	Object.assign(infinite, {reachesBottom: reached});
	// A scroll just before the jump, looked at only now.
	root.dispatchEvent(new Event("scroll"));
	await vi.waitFor(() => expect(offCentre(root, msgs, "137")).toBeLessThan(2), {timeout: 3000});
	expect(reached).not.toHaveBeenCalled();
});

it("without scroll anchoring, a glide arrives when an image above the view loads", async () => {
	const {msgs, infinite, root} = await openChannel(40, {anchor: false, focus: "130"});
	await settle();
	// The row cut off by the top edge is one the scroller makes up for.
	const cut = [...msgs.keys()].findLast(
		(id) => topOf(msgs, id) < root.getBoundingClientRect().top,
	)!;
	await infinite.focus("110", false);
	grow(msgs, cut, 40);
	await vi.waitFor(() => expect(offCentre(root, msgs, "110")).toBeLessThan(2), {timeout: 3000});
});

it("a glide that ends at the newest message leaves the view following it", async () => {
	const {msgs, infinite, root} = await openChannel(40, {focus: "130"});
	await settle();
	await infinite.focus("139", false);
	await vi.waitFor(() => expect(fromBottom(root)).toBeLessThan(1), {timeout: 3000});
	// A frame for the arrival's scroll event; not for `scrollend`, which some browsers lack.
	await new Promise((r) => requestAnimationFrame(r));
	grow(msgs, "138", 300);
	await settle();
	expect(fromBottom(root)).toBeLessThan(4);
});

it("deleting the oldest loaded message leaves the page before it to be asked for", async () => {
	const idToPrev = new Map<string, string>();
	const idToNext = new Map<string, string>();
	let online = false;
	const {msgs, infinite, root} = await buildScroller(
		Array.from({length: 20}, (_, i) => String(i + 100)),
		async (id, offset) => {
			if (offset !== 1) return idToNext.get(id);
			if (!idToPrev.has(id) && !online) throw new Error("history page failed");
			return idToPrev.get(id);
		},
		idToPrev,
		idToNext,
		{focus: "105"},
	);
	const first = () => root.children[0]!.firstElementChild;
	expect(first()).toBe(msgs.get("100")!.div);
	await infinite.deleteId("100");
	expect(first()).toBe(msgs.get("101")!.div);
	idToPrev.set("101", "99");
	online = true;
	await (infinite as unknown as {fillIn: (refill?: boolean) => Promise<void>}).fillIn(true);
	expect(first()).toBe(msgs.get("99")!.div);
});

it("a deleted list is no longer watched", async () => {
	const live = new Set<object>();
	for (const type of [ResizeObserver, IntersectionObserver]) {
		const {observe, disconnect} = type.prototype;
		vi.spyOn(type.prototype, "observe").mockImplementation(function (this: never, target: Element) {
			live.add(this);
			observe.call(this, target);
		});
		vi.spyOn(type.prototype, "disconnect").mockImplementation(function (this: never) {
			live.delete(this);
			disconnect.call(this);
		});
	}
	onTestFinished(() => void vi.restoreAllMocks());
	const {infinite} = await openChannel(20);
	expect(live.size).toBeGreaterThan(0);
	await infinite.delete();
	expect(live.size).toBe(0);
	expect(infinite.getVisibleIds()).toEqual([]);
});

it("of two jumps at once, the later one is where the view ends", async () => {
	const {msgs, infinite, root} = await openChannel(40);
	await settle();
	await Promise.all([infinite.focus("110", false, true), infinite.focus("130", false, true)]);
	expect(offCentre(root, msgs, "130")).toBeLessThan(2);
});

it("a jump to a loaded message is still made while an earlier one replaces the list", async () => {
	const {msgs, infinite, root} = await openChannel(300);
	await settle();
	expect(msgs.get("100")!.div).toBeUndefined();
	await Promise.all([infinite.focus("100", false, true), infinite.focus("395", false, true)]);
	expect(msgs.get("395")!.div!.isConnected).toBe(true);
	expect(offCentre(root, msgs, "395")).toBeLessThan(2);
	expect(root.contains(msgs.get("100")?.div ?? null)).toBe(false);
});

it("a page still loading when a jump replaces the list isn't added to the new one", async () => {
	const {msgs, infinite, root, idToPrev} = await openChannel(300);
	await settle();
	const first = () => infinite.scroller!.firstElementChild;
	const oldest = [...msgs.keys()].find((id) => msgs.get(id)!.div === first())!;
	let land = () => {};
	const held = new Promise<void>((res) => (land = res));
	const ask = infinite.getIDFromOffset;
	Object.assign(infinite, {
		getIDFromOffset: async (id: string, offset: number) => {
			if (id === oldest && offset === 1) await held;
			return ask(id, offset);
		},
	});
	const filling = infinite.focus(oldest, false, true);
	await settle();
	const jump = infinite.focus("120", false, true);
	await settle();
	land();
	await Promise.all([filling, jump]);
	expect(root.contains(msgs.get(idToPrev.get(oldest)!)?.div ?? null)).toBe(false);
	expect(offCentre(root, msgs, "120")).toBeLessThan(2);
});

it("a jump under way when the list is deleted leaves nothing behind", async () => {
	const {infinite, root} = await openChannel(300);
	await settle();
	const observe = vi.spyOn(infinite.observer, "observe");
	onTestFinished(() => observe.mockRestore());
	const jump = infinite.focus("100", false, true);
	await infinite.delete();
	await jump;
	expect(observe).not.toHaveBeenCalled();
	expect(root.querySelector(".messagediv")).toBeNull();
});

it("a snap taken at the newest message leaves a reader who has scrolled up since", async () => {
	const {infinite, root} = await openChannel(40);
	await settle();
	const snap = infinite.snapBottom();
	root.scrollTop -= 400;
	const place = root.scrollTop;
	await settle();
	snap();
	expect(root.scrollTop).toBe(place);
});

it("a snap still follows a message that was redrawn shorter, then taller", async () => {
	const {msgs, infinite, root} = await openChannel(40);
	await settle();
	const snap = infinite.snapBottom();
	const row = msgs.get("138")!.div!;
	row.style.display = "none";
	expect(root.scrollTop).toBeGreaterThan(0);
	row.style.display = "";
	grow(msgs, "138", 200);
	snap();
	expect(fromBottom(root)).toBeLessThan(4);
});

it("the end of a scroll from before a glide isn't taken for the end of the glide", async () => {
	const {msgs, infinite, root} = await openChannel(40);
	await settle();
	await infinite.focus("110", false);
	root.dispatchEvent(new Event("scrollend"));
	grow(msgs, "139", 40);
	await vi.waitFor(() => expect(offCentre(root, msgs, "110")).toBeLessThan(50), {timeout: 3000});
});

/** Makes the list wait: `pages` picks the page requests that wait, and `clearing` whether letting
 * go of a row does. */
function holdUp(
	infinite: InstanceType<typeof InfiniteScroller>,
	{
		pages = () => false,
		clearing = false,
	}: {pages?: (id: string, offset: number) => boolean; clearing?: boolean},
) {
	const gate = () => {
		let open = () => {};
		const opened = new Promise<void>((res) => (open = res));
		return {open, opened};
	};
	const page = gate();
	const clear = gate();
	const {getIDFromOffset, getHTMLFromID, destroyFromID} = infinite;
	/** Rows built and not let go of since. */
	const built: string[] = [];
	Object.assign(infinite, {
		getIDFromOffset: async (id: string, offset: number) => {
			if (pages(id, offset)) await page.opened;
			return getIDFromOffset(id, offset);
		},
		getHTMLFromID: (id: string) => {
			built.push(id);
			return getHTMLFromID(id);
		},
		destroyFromID: async (id: string) => {
			if (clearing) await clear.opened;
			if (built.includes(id)) built.splice(built.indexOf(id), 1);
			return destroyFromID(id);
		},
	});
	return {landPages: page.open, finishClearing: clear.open, built};
}
const rowIds = (
	infinite: InstanceType<typeof InfiniteScroller>,
	msgs: Map<string, InstanceType<typeof Message>>,
) => {
	const ids = new Map([...msgs].map(([id, {div}]) => [div as Element | undefined, id]));
	return Array.from(infinite.scroller!.children, (row) => ids.get(row));
};

for (const late of [false, true]) {
	const when = late ? "lands after it is emptied" : "lands before that";
	it(`a page asked for while a jump empties the list, and that ${when}, adds no rows`, async () => {
		const {msgs, infinite, root} = await openChannel(300);
		await settle();
		const {landPages, finishClearing, built} = holdUp(infinite, {
			pages: () => late,
			clearing: true,
		});
		const jump = infinite.focus("250", false, true);
		const adding = infinite.addedBottom();
		await settle();
		finishClearing();
		await settle();
		landPages();
		await Promise.all([jump, adding]);
		await settle();

		const rows = rowIds(infinite, msgs);
		expect(rows).toContain("250");
		expect(rows).toEqual(rows.map((_, i) => String(Number(rows[0]) + i)));
		expect([...built].sort()).toEqual(rows);
		expect(offCentre(root, msgs, "250")).toBeLessThan(2);
	});
}

it("two jumps that waited for the same page both wait for the load that follows it", async () => {
	const {msgs, infinite} = await openChannel(300);
	await settle();
	const oldest = rowIds(infinite, msgs)[0]!;
	let landNewer = () => {};
	const newer = new Promise<void>((res) => (landNewer = res));
	const ask = infinite.getIDFromOffset;
	Object.assign(infinite, {
		getIDFromOffset: async (id: string, offset: number) => {
			if (id === "399" && offset === -1) await newer;
			return ask(id, offset);
		},
	});
	const {landPages} = holdUp(infinite, {pages: (id, offset) => id === oldest && offset === 1});
	const adding = infinite.addedBottom();
	await settle();
	let landed = false;
	const first = infinite.focus("360", false, true);
	const second = infinite.focus("365", false, true).then(() => (landed = true));
	landNewer();
	await settle();
	expect(landed).toBe(false);
	landPages();
	await Promise.all([adding, first, second]);
	expect(Number(rowIds(infinite, msgs)[0])).toBeLessThan(Number(oldest));
});

it("a list opened again while it is being deleted is a whole one", async () => {
	const {msgs, infinite} = await openChannel(40);
	await settle();
	const {finishClearing} = holdUp(infinite, {clearing: true});
	const deleted = infinite.delete();
	const opened = infinite.getDiv("130");
	await settle();
	finishClearing();
	await deleted;
	const again = await opened;
	again.style.cssText = `height:${VIEW}px; overflow-y:auto;`;
	document.body.append(again);
	onTestFinished(() => again.remove());
	expect(again.contains(msgs.get("130")!.div!)).toBe(true);
	await vi.waitFor(() => expect(infinite.getVisibleIds().length).toBeGreaterThan(2));
});

it("a view a fraction of a pixel off hasn't begun its glide", async () => {
	const {msgs, infinite, root} = await openChannel(40);
	await settle();
	const from = root.scrollTop;
	await infinite.focus("110", false);
	Object.defineProperty(root, "scrollTop", {configurable: true, get: () => from + 0.4});
	root.dispatchEvent(new Event("scrollend"));
	Reflect.deleteProperty(root, "scrollTop");
	grow(msgs, "139", 40);
	await vi.waitFor(() => expect(offCentre(root, msgs, "110")).toBeLessThan(50), {timeout: 3000});
});
