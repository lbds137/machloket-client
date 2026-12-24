import {afterEach, expect, it} from "vitest";
import {mountComposer} from "./test/composerFrame";

// The app's modules import each other in cycles that evaluate correctly only in the entry's
// order (index.ts imports localuser first).
await import("./localuser");
const {I18n} = await import("./i18n");
await I18n.done;

let frame: HTMLIFrameElement;

function mountSend(width: number) {
	const mounted = mountComposer(width);
	frame = mounted.frame;
	return {composer: mounted.composer, send: mounted.doc.getElementById("mobileSend")!};
}

/** Whether the Tab key can stop on it. */
function takesFocus(elm: HTMLElement) {
	elm.focus();
	const took = elm.ownerDocument.activeElement === elm;
	elm.blur();
	return took;
}

afterEach(() => frame.remove());

it("is a button named in the app's language, and its picture adds no second name", () => {
	const {send} = mountSend(360);
	document.body.append(send);
	I18n.translatePage();
	const name = send.getAttribute("aria-label");
	const {tagName} = send;
	const alt = send.querySelector("img")?.getAttribute("alt");
	send.remove();

	expect(tagName).toBe("BUTTON");
	expect(name).toBe("Send message");
	expect(alt).toBe("");
});

it("takes focus on a phone only while there is something to send", () => {
	const {composer, send} = mountSend(360);

	expect(takesFocus(send), "empty box").toBe(false);
	composer.classList.remove("noConent");
	expect(takesFocus(send), "typed text").toBe(true);
	const {width, height} = send.getBoundingClientRect();
	expect({width, height}).toEqual({width: 25, height: 25});
	const picture = send.querySelector("img")!.getBoundingClientRect();
	expect(picture.width, "the picture fits its button").toBe(25);
});

it("is no Tab stop on a wide page, where it isn't shown", () => {
	const {composer, send} = mountSend(1000);

	composer.classList.remove("noConent");
	expect(takesFocus(send)).toBe(false);
});
