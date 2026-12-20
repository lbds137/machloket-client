import {describe, expect, it} from "vitest";
import type {messagejson} from "./jsontypes";

// The app's modules import each other in cycles that evaluate correctly only in the entry's
// order (index.ts imports localuser first).
const {Localuser} = await import("./localuser");
const {MarkDown} = await import("./markdown");
const {Message} = await import("./message");
const {I18n} = await import("./i18n");
await I18n.done;

const chips = (el: HTMLElement) =>
	[...el.querySelectorAll(".mentionMD")].map((chip) => chip.textContent);

/** A DM message fed through giveData, the path every received message takes. */
function received(json: Partial<messagejson>) {
	const message = Object.assign(Object.create(Message.prototype), {
		id: "m1",
		headers: {},
		owner: {
			id: "c1",
			info: {},
			localuser: {},
			infinite: {snapBottom: () => () => {}},
			guild: {id: "@me", roleids: new Map()},
		},
	}) as InstanceType<typeof Message>;
	message.giveData({author: {}, ...json} as messagejson);
	return message;
}

describe("@everyone and @here", () => {
	it("a message the server didn't let ping everyone shows the words as plain text", () => {
		// Anyone can type the words; only a sender allowed to ping everyone gets the highlight,
		// so a stranger can't dress a message up as an announcement that went to everyone.
		const message = received({content: "@everyone look @here", mention_everyone: false});
		const html = message.content.makeHTML();
		expect(chips(html)).toEqual([]);
		expect(html.textContent).toBe("@everyone look @here");
	});

	it("a message that did ping everyone shows both as mentions", () => {
		const message = received({content: "@everyone look @here", mention_everyone: true});
		expect(chips(message.content.makeHTML())).toEqual(["@everyone", "@here"]);
	});

	it("the flag counts when it arrives after the words (the test above) or before them", () => {
		const message = received({mention_everyone: true, content: "@here"});
		expect(chips(message.content.makeHTML())).toEqual(["@here"]);
	});

	it("an edit that drops the ping drops the highlight", () => {
		const message = received({content: "@everyone", mention_everyone: true});
		message.giveData({author: {}, content: "@everyone", mention_everyone: false} as never);
		expect(chips(message.content.makeHTML())).toEqual([]);
	});

	it("an update that only changes the flag is seen the next time the words render", () => {
		const message = received({content: "@everyone", mention_everyone: false});
		const words = message.content;
		expect(chips(words.makeHTML())).toEqual([]);
		message.giveData({author: {}, mention_everyone: true} as never);
		expect(message.content).toBe(words);
		expect(chips(words.makeHTML())).toEqual(["@everyone"]);
	});

	it("a forwarded message's words show the words as plain text", () => {
		// A forward pings nobody, whatever the original did.
		const message = received({
			content: "",
			mention_everyone: false,
			message_snapshots: [{message: {content: "@everyone", attachments: [], embeds: []}}],
		} as never);
		const forwarded = message.forwardSnapshot?.content;
		expect(forwarded?.rawString).toBe("@everyone");
		expect(chips(forwarded!.makeHTML())).toEqual([]);
	});

	it("formatted text that doesn't ask for the highlight (embeds, bios, topics) shows none", () => {
		// Those sites build MarkDown without the option; this pins that the default is off,
		// in both the rendered and the kept (editable) form.
		expect(chips(new MarkDown("@everyone @here", undefined).makeHTML())).toEqual([]);
		const kept = new MarkDown("@everyone", undefined, {keep: true}).makeHTML();
		expect(chips(kept)).toEqual([]);
		expect(kept.textContent).toBe("@everyone");
	});

	it("the inbox preview follows the message it previews", () => {
		const user = Object.create(Localuser.prototype) as InstanceType<typeof Localuser>;
		const preview = (message: InstanceType<typeof Message>) =>
			(user as unknown as {inboxPreview(m: unknown): HTMLElement}).inboxPreview(message);
		const plain = received({content: "@everyone hi", mention_everyone: false});
		const pinged = received({content: "@everyone hi", mention_everyone: true});
		expect(chips(preview(plain))).toEqual([]);
		expect(chips(preview(pinged))).toEqual(["@everyone"]);
	});

	it("the composer still shows what the draft will ping", () => {
		// The box isn't a received message: the highlight there is the writer's own preview.
		const composer = new MarkDown("@everyone", undefined, {keep: true, everyoneChips: () => true});
		expect(chips(composer.makeHTML())).toEqual(["@everyone"]);
	});
});
