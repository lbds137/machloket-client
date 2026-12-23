import {afterEach, beforeEach, expect, it} from "vitest";
import {showChatOnOpen} from "./phoneLayout";

let toggle: HTMLInputElement;
beforeEach(() => {
	toggle = document.createElement("input");
	toggle.type = "checkbox";
	toggle.id = "maintoggle";
	document.body.append(toggle);
});
afterEach(() => toggle.remove());

const localuser = (id: string): {channelfocus?: {id: string}} => ({channelfocus: {id}});

function pending() {
	let finish!: () => void;
	const opened = new Promise<void>((res) => (finish = res));
	return {opened, finish};
}

it("shows the chat of a channel that has the focus before its messages have come", () => {
	void showChatOnOpen(localuser("new"), "new", pending().opened);
	expect(toggle.checked).toBe(true);
});

it("waits for the focus, so the channel being left isn't shown and counted as read", async () => {
	const user = localuser("old");
	const shownWith: (string | undefined)[] = [];
	toggle.addEventListener("change", () => shownWith.push(user.channelfocus?.id));
	const {opened, finish} = pending();
	const done = showChatOnOpen(user, "new", opened);
	expect(toggle.checked).toBe(false);
	user.channelfocus = {id: "new"};
	finish();
	await done;
	expect(shownWith).toEqual(["new"]);
});

it("leaves the list up when the person went elsewhere meanwhile", async () => {
	const user = localuser("old");
	const {opened, finish} = pending();
	const done = showChatOnOpen(user, "new", opened);
	user.channelfocus = {id: "elsewhere"};
	finish();
	await done;
	expect(toggle.checked).toBe(false);
});

it("passes on a failed open", async () => {
	const failed = Promise.reject(new Error("gone"));
	await expect(showChatOnOpen(localuser("old"), "new", failed)).rejects.toThrow("gone");
	expect(toggle.checked).toBe(false);
});
