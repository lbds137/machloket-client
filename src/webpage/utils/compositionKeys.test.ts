import {afterEach, beforeEach, expect, it} from "vitest";
import "./compositionKeys";

// e2e/composition-keys.spec.ts has the whole press in the app; here are the parts it can't send.

let reached: string[];
let field: HTMLTextAreaElement;
beforeEach(() => {
	reached = [];
	field = document.createElement("textarea");
	for (const type of ["keydown", "keyup"] as const) {
		field.addEventListener(type, (e) => reached.push(`${type} ${e.key}`));
	}
	document.body.append(field);
});
afterEach(() => {
	// Lets go of any key a failed test left down.
	window.dispatchEvent(new Event("blur"));
	field.remove();
});

function press(type: "keydown" | "keyup", init: KeyboardEventInit) {
	const event = new KeyboardEvent(type, {bubbles: true, cancelable: true, ...init});
	field.dispatchEvent(event);
	return event;
}

it("a press after Safari's early end of the composition is stopped by its keyCode", () => {
	field.dispatchEvent(new CompositionEvent("compositionend", {bubbles: true}));
	const down = press("keydown", {key: "Escape", code: "Escape", keyCode: 229});
	expect(down.keyCode).toBe(229);
	press("keyup", {key: "Escape", code: "Escape", keyCode: 27});
	expect(reached).toEqual([]);
	// The browser still gets the key: it is what ends the composition.
	expect(down.defaultPrevented).toBe(false);
});

it("a press with the input method's keyCode but no composition before it reaches the page", () => {
	press("keydown", {key: "Enter", code: "Enter", keyCode: 229});
	press("keyup", {key: "Enter", code: "Enter", keyCode: 13});
	expect(reached).toEqual(["keydown Enter", "keyup Enter"]);
});

it("a composition that ended keys ago doesn't count", () => {
	const end = () => field.dispatchEvent(new CompositionEvent("compositionend", {bubbles: true}));
	end();
	press("keyup", {key: " ", code: "Space"});
	press("keydown", {key: "Enter", code: "Enter", keyCode: 229});
	press("keyup", {key: "Enter", code: "Enter"});
	end();
	press("keydown", {key: "a", code: "KeyA"});
	press("keydown", {key: "Escape", code: "Escape", keyCode: 229});
	expect(reached.filter((event) => /Enter|Escape/.test(event))).toEqual([
		"keydown Enter",
		"keyup Enter",
		"keydown Escape",
	]);
});

it("a press marked as composing is stopped, and the next one isn't", () => {
	press("keydown", {key: "Enter", code: "Enter", isComposing: true});
	press("keyup", {key: "Enter", code: "Enter"});
	press("keydown", {key: "Enter", code: "Enter"});
	press("keyup", {key: "Enter", code: "Enter"});
	expect(reached).toEqual(["keydown Enter", "keyup Enter"]);
});

it("typing keys, and an on-screen keyboard's, pass while composing", () => {
	press("keydown", {key: "Process", code: "KeyN", keyCode: 229, isComposing: true});
	press("keydown", {key: "Enter", code: "", keyCode: 229});
	press("keyup", {key: "Enter", code: ""});
	expect(reached).toEqual(["keydown Process", "keydown Enter", "keyup Enter"]);
});

it("a key let go while the window was away doesn't cost the next press", () => {
	press("keydown", {key: "Enter", code: "Enter", isComposing: true});
	window.dispatchEvent(new Event("blur"));
	press("keyup", {key: "Enter", code: "Enter"});
	expect(reached).toEqual(["keyup Enter"]);
});

it("a key held on past the composition stays the composition's until it comes up", () => {
	press("keydown", {key: "Enter", code: "Enter", isComposing: true});
	const repeat = press("keydown", {key: "Enter", code: "Enter", repeat: true});
	press("keyup", {key: "Enter", code: "Enter"});
	expect(reached).toEqual([]);
	// No handler sees it to stop the new line it would type.
	expect(repeat.defaultPrevented).toBe(true);
});
