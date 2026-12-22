import {afterEach, describe, expect, it} from "vitest";
import type {messagejson} from "./jsontypes.js";

// The app's modules import each other in cycles that evaluate correctly only in the entry's
// order (index.ts imports localuser first).
const {Localuser} = await import("./localuser");
const {Message} = await import("./message");
const {I18n} = await import("./i18n");
await I18n.done;

const ORIGIN = "http://editor-render.test";

function payload(content: string, extra: Partial<messagejson> = {}): messagejson {
	return {
		id: "900000000000000002",
		type: 0,
		channel_id: "200",
		guild_id: "@me",
		timestamp: "2026-11-11T10:00:00.000Z",
		edited_timestamp: null,
		tts: false,
		mention_everyone: false,
		mentions: [],
		content,
		attachments: [],
		embeds: [],
		author: {
			id: "900000000000000001",
			username: "alice",
			discriminator: "0001",
			avatar: null,
			bot: false,
			public_flags: 0,
			bio: "",
			badge_ids: [],
		},
		flags: 0,
		pinned: false,
		nonce: "",
		...extra,
	} as unknown as messagejson;
}

/** A message on screen in a DM, and a second one to edit instead. */
function shown(content: string) {
	const localuser = Object.assign(Object.create(Localuser.prototype), {
		userMap: new Map(),
		guilds: [],
		guildids: new Map(),
		channelids: new Map(),
		messages: new Map(),
		info: {api: ORIGIN + "/api/v9", cdn: ORIGIN + "/cdn", wellknown: ORIGIN},
		headers: {},
		user: {id: "me"},
		keyup: () => false,
		keydown: () => {},
		search: () => {},
	}) as InstanceType<typeof Localuser>;
	const guild = {
		id: "@me",
		getpfpsrc: () => ORIGIN + "/cdn/embed/avatars/0.png",
		roleids: new Map(),
	};
	const channel = {
		id: "200",
		owner: guild,
		guild,
		localuser,
		info: localuser.info,
		headers: {},
		messages: new Map(),
		idToPrev: new Map(),
		idToNext: new Map(),
		nonceMap: new Map(),
		hasPermission: () => false,
		infinite: {snapBottom: () => () => {}},
		lastmessageid: "0",
		editing: null as unknown,
	};
	const add = (json: messagejson) => {
		const message = new Message(json, channel as never);
		const div = document.createElement("div");
		message.div = div;
		document.body.append(div);
		message.generateMessage();
		return message;
	};
	return {message: add(payload(content)), channel, add};
}

const area = () => document.querySelector<HTMLElement>(".editMessage")!;
const settle = () => new Promise((res) => setTimeout(res, 20));

/** Opens the editor and types `text` at the caret, as the browser would. */
async function openAndType(message: InstanceType<typeof Message>, text: string) {
	message.setEdit();
	await settle();
	document.execCommand("insertText", false, text);
	await settle();
}

describe("an open message editor when its message is rendered again", () => {
	afterEach(() => {
		document.body.replaceChildren();
	});

	it("keeps what was typed when a link preview arrives", async () => {
		const {message} = shown("see https://example.com");
		await openAndType(message, " now");
		expect(area().textContent).toBe("see https://example.com now");

		message.giveData(
			payload("see https://example.com", {
				embeds: [{type: "link", title: "Example title", url: "https://example.com"}] as never,
			}),
		);
		await settle();

		expect(area().textContent).toBe("see https://example.com now");
		expect(document.body.textContent).toContain("Example title");
	});

	it("keeps the caret where it was, so typing goes on from there", async () => {
		const {message} = shown("hello");
		await openAndType(message, " world");
		const selection = getSelection()!;
		for (let i = 0; i < 6; i++) selection.modify("move", "backward", "character");

		message.giveData(payload("hello", {pinned: true}));
		await settle();
		document.execCommand("insertText", false, "!");
		await settle();

		expect(area().textContent).toBe("hello! world");
	});

	it("keeps the caret through two renders in a row", async () => {
		const {message} = shown("hello");
		await openAndType(message, " world");
		const selection = getSelection()!;
		for (let i = 0; i < 6; i++) selection.modify("move", "backward", "character");

		message.generateMessage();
		message.generateMessage();
		await settle();
		document.execCommand("insertText", false, "!");
		await settle();

		expect(area().textContent).toBe("hello! world");
	});

	it("doesn't take the focus from another box", async () => {
		const {message} = shown("hello");
		await openAndType(message, " world");
		const composer = document.createElement("input");
		document.body.append(composer);
		composer.focus();

		message.giveData(payload("hello", {pinned: true}));
		await settle();

		expect(document.activeElement).toBe(composer);
		expect(area().textContent).toBe("hello world");
	});

	it("shows an edit made on another device when nothing was typed", async () => {
		const {message} = shown("hello");
		message.setEdit();
		await settle();

		message.giveData(payload("changed elsewhere"));
		await settle();

		expect(area().textContent).toBe("changed elsewhere");
		expect(document.activeElement).toBe(area());
	});

	it("keeps what was typed when another device edits the message", async () => {
		const {message} = shown("hello");
		await openAndType(message, " world");

		message.giveData(payload("changed elsewhere"));
		await settle();

		expect(area().textContent).toBe("hello world");
	});

	it("opens with the message's text again after Escape", async () => {
		const {message} = shown("hello");
		await openAndType(message, " world");
		area().dispatchEvent(new KeyboardEvent("keydown", {key: "Escape", bubbles: true}));
		expect(area()).toBeNull();

		message.setEdit();
		await settle();

		expect(area().textContent).toBe("hello");
	});

	it("opens with the message's text again after another message was edited", async () => {
		const {message, add} = shown("hello");
		const other = add(payload("other", {id: "900000000000000003"}));
		await openAndType(message, " world");
		other.setEdit();
		await settle();
		expect(document.querySelectorAll(".editMessage")).toHaveLength(1);

		message.setEdit();
		await settle();

		expect(area().textContent).toBe("hello");
	});

	it("keeps what was typed when Edit is picked again", async () => {
		const {message} = shown("hello");
		await openAndType(message, " world");
		area().blur();

		message.setEdit();
		await settle();

		expect(area().textContent).toBe("hello world");
		expect(document.activeElement).toBe(area());
	});

	it("stays in the message when a copy of it is drawn, as in the pins", async () => {
		const {message} = shown("hello");
		await openAndType(message, " world");

		const copy = message.buildhtml(undefined, true);

		expect(copy.querySelector(".editMessage")).toBeNull();
		expect(copy.textContent).toContain("hello");
		expect(message.div?.contains(area())).toBe(true);
		expect(area().textContent).toBe("hello world");
	});

	it("isn't moved while an input method is composing, and the render follows", async () => {
		const {message} = shown("hello");
		message.setEdit();
		await settle();
		const open = area();
		let moved = false;
		const watch = new MutationObserver((records) => {
			moved ||= records.some((r) => [...r.removedNodes].some((node) => node.contains(open)));
		});
		watch.observe(document.body, {childList: true, subtree: true});
		open.dispatchEvent(new CompositionEvent("compositionstart"));

		message.giveData(
			payload("hello", {
				embeds: [{type: "link", title: "Example title", url: "https://example.com"}] as never,
			}),
		);
		await settle();
		expect(moved).toBe(false);
		expect(document.body.textContent).not.toContain("Example title");

		open.dispatchEvent(new CompositionEvent("compositionend"));
		await settle();
		watch.disconnect();
		expect(document.body.textContent).toContain("Example title");
		expect(area()).toBe(open);
	});

	it("renders after all when the box loses focus with the composition never ended", async () => {
		const {message} = shown("hello");
		message.setEdit();
		await settle();
		area().dispatchEvent(new CompositionEvent("compositionstart"));
		message.giveData(
			payload("hello", {
				embeds: [{type: "link", title: "Example title", url: "https://example.com"}] as never,
			}),
		);

		area().blur();
		await settle();

		expect(document.body.textContent).toContain("Example title");
	});

	it("shows another device's edit, not the refused edit whose text was taken back out", async () => {
		const {message} = shown("hello");
		message.editDraft = "hello refused";
		message.setEdit();
		await settle();
		expect(area().textContent).toBe("hello refused");
		for (let i = 0; i < " refused".length; i++) document.execCommand("delete");
		await settle();
		expect(area().textContent).toBe("hello");

		message.giveData(payload("changed elsewhere"));
		await settle();

		expect(area().textContent).toBe("changed elsewhere");
	});

	it("keeps what was typed when its row is unloaded and drawn again", async () => {
		const {message} = shown("hello");
		await openAndType(message, " world");
		message.deleteDiv();
		expect(area()).toBeNull();

		document.body.append(message.buildhtml());
		await settle();

		expect(area().textContent).toBe("hello world");
	});
});
