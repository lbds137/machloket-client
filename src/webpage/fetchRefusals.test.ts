import {afterEach, expect, it, vi} from "vitest";
import {captureRequests} from "./test/setup";

// The app's modules import each other in cycles that evaluate correctly only in the entry's
// order (index.ts imports localuser first).
await import("./localuser");
const {Message} = await import("./message");
const {Emoji} = await import("./emoji");
const {Dialog} = await import("./settings");
const {RoleList} = await import("./role");

const API = "http://refusal.test/api/v9";

afterEach(() => {
	vi.restoreAllMocks();
	document.querySelectorAll("dialog, .PopUp").forEach((e) => e.remove());
});

/** A Message with only the fields read by reactionToggle, setPinned, and delete. */
function fakeMessage() {
	return Object.assign(Object.create(Message.prototype), {
		id: "m1",
		headers: {},
		reactions: [],
		owner: {
			id: "c1",
			info: {api: API},
			localuser: {favorites: {addReactEmoji: () => {}}},
		},
	}) as InstanceType<typeof Message>;
}

it("a refused reaction shows the dialog; a 204 reaction does not", async () => {
	const url = `${API}/channels/c1/messages/m1/reactions/${encodeURIComponent("👍")}/@me`;
	const shown = vi.spyOn(Dialog.prototype, "show");
	const msg = fakeMessage();

	captureRequests(url, () => new Response(null, {status: 204}));
	await msg.reactionToggle("👍");
	expect(shown).not.toHaveBeenCalled();

	captureRequests(url, () => new Response(null, {status: 403}));
	await msg.reactionToggle("👍");
	expect(shown).toHaveBeenCalledOnce();
});

it("an offline reaction shows the dialog and isn't saved as a recent emoji", async () => {
	const url = `${API}/channels/c1/messages/m1/reactions/${encodeURIComponent("👍")}/@me`;
	captureRequests(url, () => Promise.reject(new TypeError("offline")));
	const shown = vi.spyOn(Dialog.prototype, "show");
	const msg = fakeMessage();
	const addReactEmoji = vi.spyOn(msg.localuser.favorites, "addReactEmoji");

	await msg.reactionToggle("👍");

	expect(shown).toHaveBeenCalledOnce();
	expect(addReactEmoji).not.toHaveBeenCalled();
});

it("toggling a unicode reaction pill Emoji (no .emoji field) saves its unicode name, not undefined (TASK-47)", async () => {
	const url = `${API}/channels/c1/messages/m1/reactions/${encodeURIComponent("👍")}/@me`;
	captureRequests(url, () => new Response(null, {status: 204}));
	const msg = fakeMessage();
	const addReactEmoji = vi.spyOn(msg.localuser.favorites, "addReactEmoji");

	// Matches updateReactions() onclick: new Emoji(thing.emoji, this.guild) where thing.emoji = {name: "👍"}
	await msg.reactionToggle(new Emoji({name: "👍"}));

	expect(addReactEmoji).toHaveBeenCalledWith("👍");
});

it("quick-react recents button passes the resolved custom Emoji (name:id) instead of bare id (TASK-47)", async () => {
	const customId = "999999999999999999";
	const expectedUrl = `${API}/channels/c1/messages/m1/reactions/partyblob:${customId}/@me`;
	const bareUrl = `${API}/channels/c1/messages/m1/reactions/${customId}/@me`;
	const sent = captureRequests(expectedUrl, () => new Response(null, {status: 204}));
	const wrongSent = captureRequests(bareUrl, () => new Response(null, {status: 204}));
	const msg = fakeMessage();
	Object.assign(msg, {
		canAddReaction: () => true,
		canReply: () => false,
		canEdit: () => false,
		canDelete: () => false,
	});
	Object.assign(msg.owner.localuser, {
		info: {api: API, cdn: "http://cdn.test"},
		guilds: [
			{
				emojis: [{id: customId, name: "partyblob", animated: false}],
			},
		],
		favorites: {
			emojiReactFreq: () => [[customId, 5]],
			addReactEmoji: vi.fn(),
		},
	});
	const addReactEmoji = vi.spyOn(msg.localuser.favorites, "addReactEmoji");
	const div = document.createElement("div");
	div.classList.add("messagediv");
	msg.div = div;
	document.body.append(div);
	try {
		msg.bindButtonEvent();
		div.onmouseenter?.(new MouseEvent("mouseenter"));
		const quickBtn = div.querySelector(".messageButtons button") as HTMLButtonElement | null;
		expect(quickBtn).not.toBeNull();
		quickBtn!.click();
		await vi.waitFor(() => expect(addReactEmoji).toHaveBeenCalledWith(customId));
		expect(wrongSent).toHaveLength(0);
		expect(sent).toHaveLength(1);
	} finally {
		div.remove();
	}
});

it("quick-react recents skips unresolved custom emoji ids from deleted/left guilds (PR #326(1))", () => {
	const deletedId = "888888888888888888";
	const liveId = "999999999999999999";
	const msg = fakeMessage();
	Object.assign(msg, {
		canAddReaction: () => true,
		canReply: () => false,
		canEdit: () => false,
		canDelete: () => false,
	});
	Object.assign(msg.owner.localuser, {
		info: {api: API, cdn: "http://cdn.test"},
		guilds: [{emojis: [{id: liveId, name: "partyblob", animated: false}]}],
		favorites: {
			emojiReactFreq: () => [
				[deletedId, 10],
				[liveId, 5],
				["👍", 4],
				["🔥", 3],
				["🎉", 2],
			],
			addReactEmoji: vi.fn(),
		},
	});
	const div = document.createElement("div");
	div.classList.add("messagediv");
	msg.div = div;
	document.body.append(div);
	try {
		msg.bindButtonEvent();
		div.onmouseenter?.(new MouseEvent("mouseenter"));
		// Quick-react buttons appear before the emoji-picker button (the last button with .svg-emoji).
		const allBtns = Array.from(div.querySelectorAll<HTMLButtonElement>(".messageButtons button"));
		const quickBtns = allBtns.filter((b) => !b.querySelector(".svg-emoji"));
		expect(quickBtns).toHaveLength(3);
		expect(quickBtns[0].querySelector("img")?.getAttribute("src")).toContain(liveId);
		expect(quickBtns[1].textContent).toBe("👍");
		expect(quickBtns[2].textContent).toBe("🔥");
		expect(div.innerHTML).not.toContain(deletedId);
	} finally {
		div.remove();
	}
});

it("clicking a reaction again while its request is in flight sends nothing more", async () => {
	const url = `${API}/channels/c1/messages/m1/reactions/${encodeURIComponent("👍")}/@me`;
	const answers: ((res: Response) => void)[] = [];
	const sent = captureRequests(url, () => new Promise<Response>((r) => answers.push(r)));
	const msg = fakeMessage();

	const first = msg.reactionToggle("👍");
	const second = msg.reactionToggle("👍");
	await vi.waitFor(() => expect(sent.length).toBeGreaterThan(0));
	await new Promise((r) => setTimeout(r, 50));
	for (const answer of answers) answer(new Response(null, {status: 204}));
	await Promise.all([first, second]);

	expect(sent).toHaveLength(1);
});

it("a refused or offline message delete shows the dialog", async () => {
	const url = `${API}/channels/c1/messages/m1`;
	const shown = vi.spyOn(Dialog.prototype, "show");
	const msg = fakeMessage();

	captureRequests(url, () => new Response(null, {status: 403}));
	await msg.delete();
	expect(shown).toHaveBeenCalledTimes(1);

	captureRequests(url, () => Promise.reject(new TypeError("offline")));
	await msg.delete();
	expect(shown).toHaveBeenCalledTimes(2);
});

it("a pin whose request rejects shows the alert and does not throw", async () => {
	captureRequests(`${API}/channels/c1/pins/m1`, () => Promise.reject(new TypeError("offline")));
	const alerted = vi.spyOn(window, "alert").mockImplementation(() => {});
	const msg = fakeMessage();

	await expect(msg.setPinned(true)).resolves.toBeUndefined();

	expect(alerted).toHaveBeenCalledOnce();
});

it("a refused channel overwrite removal shows the dialog", async () => {
	captureRequests(`${API}/channels/c1/permissions/r1`, () => new Response(null, {status: 403}));
	const shown = vi.spyOn(Dialog.prototype, "show");
	const list = Object.assign(Object.create(RoleList.prototype), {
		channel: {id: "c1"},
		removing: new Set(),
		pending: [],
		guild: {info: {api: API}, headers: {}},
	}) as InstanceType<typeof RoleList>;

	await list.removeOverwrite("r1");

	expect(shown).toHaveBeenCalledOnce();
});
