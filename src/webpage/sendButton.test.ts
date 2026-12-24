import {afterEach, expect, it} from "vitest";
// @ts-expect-error Vite's ?raw import; its vite/client types aren't loaded here
import appHtml from "./app.html?raw";
// @ts-expect-error Vite's ?inline import returns the stylesheet text.
import style from "./public/style.css?inline";

// The app's modules import each other in cycles that evaluate correctly only in the entry's
// order (index.ts imports localuser first).
await import("./localuser");
const {I18n} = await import("./i18n");
await I18n.done;

let frame: HTMLIFrameElement;

/** The real composer in a page `width` wide, with its animations off. */
function mountComposer(width: number) {
	frame = document.createElement("iframe");
	frame.style.cssText = `width: ${width}px; height: 640px; border: 0`;
	document.body.append(frame);
	const doc = frame.contentDocument!;
	doc.head.insertAdjacentHTML(
		"beforeend",
		`<style>${style}</style><style>* {transition: none !important}</style>`,
	);
	const page = new DOMParser().parseFromString(appHtml, "text/html");
	const composer = doc.importNode(page.querySelector(".outerTypeBox")!, true) as HTMLElement;
	doc.body.append(composer);
	return {composer, send: doc.getElementById("mobileSend")!};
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
	const {send} = mountComposer(360);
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
	const {composer, send} = mountComposer(360);

	expect(takesFocus(send), "empty box").toBe(false);
	composer.classList.remove("noConent");
	expect(takesFocus(send), "typed text").toBe(true);
	const {width, height} = send.getBoundingClientRect();
	expect({width, height}).toEqual({width: 25, height: 25});
	const picture = send.querySelector("img")!.getBoundingClientRect();
	expect(picture.width, "the picture fits its button").toBe(25);
});

it("is no Tab stop on a wide page, where it isn't shown", () => {
	const {composer, send} = mountComposer(1000);

	composer.classList.remove("noConent");
	expect(takesFocus(send)).toBe(false);
});
