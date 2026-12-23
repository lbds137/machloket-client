import {afterEach, beforeEach, expect, it} from "vitest";
import {pasteIsForComposer} from "./pasteTarget";

let composer: HTMLElement;
beforeEach(() => {
	document.body.innerHTML = `<div id="box" contenteditable="true">hi <span id="chip" contenteditable="false">@someone</span></div>
		<div id="other" contenteditable="true">words</div><p id="plain">message</p>`;
	composer = byId("box");
});
afterEach(() => {
	document.body.innerHTML = "";
});
const byId = (id: string) => document.getElementById(id) as HTMLElement;

it("takes a paste on a chip inside the message box", () => {
	expect(pasteIsForComposer(byId("chip"), composer)).toBe(true);
});

it("reads a text node by the element it is in", () => {
	expect(pasteIsForComposer(composer.firstChild, composer)).toBe(true);
	expect(pasteIsForComposer(byId("other").firstChild, composer)).toBe(false);
	expect(pasteIsForComposer(byId("plain").firstChild, composer)).toBe(true);
});

it("leaves a paste alone while a page is open over the chat, not once it's closing", () => {
	const page = document.createElement("div");
	page.className = "background";
	document.body.append(page);
	expect(pasteIsForComposer(composer, composer)).toBe(false);
	for (const closing of ["removeElm", "bgRemove"]) {
		page.className = `background ${closing}`;
		expect(pasteIsForComposer(composer, composer)).toBe(true);
	}
});
