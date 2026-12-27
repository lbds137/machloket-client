import {afterEach, beforeEach, expect, it} from "vitest";
import {installVoiceChatResize} from "./voiceChatResize";

let row: HTMLDivElement;
let handle: HTMLDivElement;
let chatArea: HTMLDivElement;

beforeEach(() => {
	row = document.createElement("div");
	row.id = "callAndChat";
	const voiceArea = document.createElement("div");
	voiceArea.id = "voiceArea";
	handle = document.createElement("div");
	handle.id = "voiceChatResize";
	chatArea = document.createElement("div");
	chatArea.id = "chatArea";
	row.append(voiceArea, handle, chatArea);
	document.body.append(row);
});

afterEach(() => {
	row.remove();
});

const flushMutations = async () => {
	await Promise.resolve();
	await Promise.resolve();
};

it("hides the resize handle immediately when chatArea starts display: none", () => {
	chatArea.style.setProperty("display", "none");
	installVoiceChatResize(handle, chatArea, "Resize chat");
	expect(handle.hidden).toBe(true);
});

it("keeps handle.hidden in sync when chatArea display toggles off, on, and off again", async () => {
	chatArea.style.setProperty("display", "none");
	installVoiceChatResize(handle, chatArea, "Resize chat");
	expect(handle.hidden).toBe(true);

	chatArea.style.removeProperty("display");
	await flushMutations();
	expect(handle.hidden).toBe(false);

	chatArea.style.setProperty("display", "none");
	await flushMutations();
	expect(handle.hidden).toBe(true);
});
