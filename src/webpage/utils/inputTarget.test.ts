import {afterEach, beforeEach, expect, it} from "vitest";
import {carriesFiles, fieldAt, isFileField, pasteIsForComposer} from "./inputTarget";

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

it("takes a paste on a nested input inside the message box, not one outside it", () => {
	const nested = document.createElement("input");
	composer.append(nested);
	const outside = document.createElement("input");
	document.body.append(outside);
	expect(pasteIsForComposer(nested, composer)).toBe(true);
	expect(pasteIsForComposer(outside, composer)).toBe(false);
});

it("leaves a paste on a command's file input alone so it isn't refused as a draft paste", () => {
	const file = document.createElement("input");
	file.type = "file";
	composer.append(file);
	const disabledFile = document.createElement("input");
	disabledFile.type = "file";
	disabledFile.disabled = true;
	composer.append(disabledFile);
	expect(pasteIsForComposer(file, composer)).toBe(false);
	expect(pasteIsForComposer(disabledFile, composer)).toBe(true);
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

it("finds the field a target is in, not counting a chip as one", () => {
	expect(fieldAt(byId("other").firstChild)).toBe(byId("other"));
	expect(fieldAt(byId("chip"))).toBe(composer);
	expect(fieldAt(byId("plain"))).toBeFalsy();
	expect(fieldAt(document)).toBeFalsy();
	expect(fieldAt(null)).toBeFalsy();
});

it("tells a drag of files from one of text", () => {
	const text = new DataTransfer();
	text.setData("text/plain", "words");
	const files = new DataTransfer();
	files.items.add(new File(["x"], "shot.png"));
	expect(carriesFiles(text)).toBe(false);
	expect(carriesFiles(files)).toBe(true);
	expect(carriesFiles(null)).toBe(false);
});

it("counts only a file field that can take a file", () => {
	document.body.innerHTML = `<input id="file" type="file"><input id="text">
		<input id="off" type="file" disabled>
		<fieldset disabled><input id="offWithForm" type="file"></fieldset>`;
	expect(isFileField(byId("file"))).toBe(true);
	expect(isFileField(byId("text"))).toBe(false);
	expect(isFileField(byId("off"))).toBe(false);
	expect(isFileField(byId("offWithForm"))).toBe(false);
	expect(isFileField(document)).toBe(false);
});
