import {afterEach, describe, expect, it} from "vitest";

// The app's modules import each other in cycles that evaluate correctly only in the entry's
// order (index.ts imports localuser first).
await import("./localuser");
const {Channel} = await import("./channel");
const {I18n} = await import("./i18n");
await I18n.done;
// @ts-expect-error Vite's ?inline import returns the stylesheet text.
const {default: style} = await import("./public/style.css?inline");
document.head.insertAdjacentHTML("beforeend", `<style>${style}</style>`);

// Built from code points so no editor or transport step can decode or drop them.
const FSI = String.fromCodePoint(0x2068);
const PDI = String.fromCodePoint(0x2069);
const RLO = String.fromCodePoint(0x202e);
/** A name that turns everything after it right-to-left unless something closes it. */
const evil = `mallory${RLO}gnp.exe`;
const isolated = (name: string) => FSI + name + PDI;

afterEach(() => document.body.replaceChildren());

describe("a name can't reorder the text around it", () => {
	it("name elements are bidi-isolated (authors, replies, mentions, forum posts, voice)", () => {
		for (const cls of ["username", "mentionMD", "forumUsername", "voiceUsername", "isolatedName"]) {
			const el = document.createElement("span");
			el.className = cls;
			document.body.append(el);
			expect(getComputedStyle(el).unicodeBidi, cls).toBe("isolate");
		}
	});

	it("each typing name is closed off on its own", () => {
		document.body.insertAdjacentHTML(
			"beforeend",
			'<div id="typing" class="hidden"><div id="typingtext"></div></div>',
		);
		const channel = Object.create(Channel.prototype) as InstanceType<typeof Channel>;
		const now = Date.now();
		Object.assign(channel, {
			owner: {localuser: {user: {id: "me"}, channelfocus: channel}},
			typingmap: new Map([
				[{id: "u1", name: evil}, now],
				[{id: "u2", name: "bob"}, now],
			]),
		});
		channel.rendertyping();
		expect(document.getElementById("typingtext")!.textContent).toBe(
			I18n.typing("2", `${isolated(evil)}, ${isolated("bob")}`),
		);
	});

	it("a notification title closes off each of its names", () => {
		const channel = Object.create(Channel.prototype) as InstanceType<typeof Channel>;
		Object.assign(channel, {name: "general", owner: {properties: {name: evil}}});
		const title = channel.notititle({author: {username: "bob"}} as never);
		expect(title).toBe(`${isolated("bob")} > ${isolated(evil)} > ${isolated("general")}`);
	});

	it("the reply bar's name is closed off", () => {
		document.body.insertAdjacentHTML(
			"beforeend",
			'<div id="replybox"></div><div id="typebox"></div>',
		);
		const channel = Object.create(Channel.prototype) as InstanceType<typeof Channel>;
		Object.assign(channel, {replyingto: {author: {username: evil}}});
		channel.makereplybox();
		expect(document.getElementById("replybox")!.textContent).toBe(I18n.replyingTo(isolated(evil)));
	});
});
