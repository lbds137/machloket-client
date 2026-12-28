import {afterEach, expect, it, vi} from "vitest";

// The app's modules import each other in cycles that evaluate correctly only in the entry's
// order (index.ts imports localuser first).
await import("./localuser");
const {Channel} = await import("./channel");
const {Tag} = await import("./tag");
await (
	await import("./i18n")
).I18n.done;

afterEach(() => {
	vi.useRealTimers();
	vi.restoreAllMocks();
	for (const id of ["typediv", "scrollWrap"]) document.getElementById(id)?.remove();
});

/** A forum's page, its new-post editor open with `content` typed and a title given. */
async function newPostEditor(availableTags: {id: string; name: string}[] = []) {
	for (const id of ["typediv", "scrollWrap"]) {
		const el = document.createElement("div");
		el.id = id;
		document.body.append(el);
	}
	const goTo = vi.fn();
	const forum = Object.assign(Object.create(Channel.prototype), {
		id: "300",
		flags: 0,
		owner: {
			info: {api: "http://forum.test/api/v9"},
			localuser: {showChannel: goTo, keyup: () => false, keydown() {}, search() {}},
		},
		headers: {},
		availableTags: [] as InstanceType<typeof Tag>[],
		hasPermission: () => true,
	}) as InstanceType<typeof Channel>;
	forum.availableTags = availableTags.map(
		(t) => new Tag({id: t.id, name: t.name, moderated: false}, forum),
	);
	const search = vi.spyOn(forum, "forumSearch").mockResolvedValue(undefined);
	forum.renderForum();
	const post = document.querySelector<HTMLButtonElement>(".newPostForumButton")!;
	post.click(); // opens the editor
	document.querySelector<HTMLInputElement>(".forumSearch")!.value = "A title";
	const area = document.querySelector<HTMLElement>(".editMessage")!;
	area.textContent = "Hello";
	area.dispatchEvent(new InputEvent("input", {bubbles: true}));
	return {post, goTo, search, error: () => document.querySelector(".forumPostError")!.textContent};
}

it("the post search follows text that arrives without a key (paste, dictation)", async () => {
	const {search} = await newPostEditor();
	const box = document.querySelector<HTMLInputElement>(".forumSearch")!;
	box.value = "zebra";
	box.dispatchEvent(new Event("input"));

	await vi.waitFor(() => expect(search.mock.lastCall?.[0]).toBe("zebra"));
});

it("a refused new post says so instead of opening a channel that doesn't exist", async () => {
	vi.spyOn(globalThis, "fetch").mockResolvedValue(
		Response.json({message: "Missing Permissions", code: 50013}, {status: 403}),
	);
	const {post, goTo, error} = await newPostEditor();

	post.click();
	await vi.waitFor(() => expect(error()).toContain("Missing Permissions"));

	expect(goTo).not.toHaveBeenCalled();
});

it("after a refused post, the button works again", async () => {
	const sent = vi
		.spyOn(globalThis, "fetch")
		.mockResolvedValueOnce(Response.json({message: "rate limited"}, {status: 429}))
		.mockResolvedValueOnce(Response.json({id: "301"}));
	const {post, goTo, error} = await newPostEditor();

	post.click();
	await vi.waitFor(() => expect(error()).toContain("rate limited"));
	expect(post.disabled).toBe(false);
	post.click();
	await vi.waitFor(() => expect(goTo).toHaveBeenCalledWith("301"));

	expect(sent).toHaveBeenCalledTimes(2);
});

it("a new post that can't reach the instance says so", async () => {
	vi.spyOn(globalThis, "fetch").mockRejectedValue(new TypeError("Failed to fetch"));
	const {post, goTo, error} = await newPostEditor();

	post.click();
	await vi.waitFor(() => expect(error()).toContain("offline"));

	expect(goTo).not.toHaveBeenCalled();
});

it("a second tap while the post is sending doesn't post it twice", async () => {
	let answer!: () => void;
	const sent = vi
		.spyOn(globalThis, "fetch")
		.mockImplementation(
			() => new Promise((res) => (answer = () => res(Response.json({id: "301"})))),
		);
	const {post, goTo} = await newPostEditor();

	post.click();
	post.click();
	answer();
	await vi.waitFor(() => expect(goTo).toHaveBeenCalledWith("301"));

	expect(sent).toHaveBeenCalledTimes(1);
});

it("the new-post error is announced via role=alert and stays visible past 5 seconds", async () => {
	vi.useFakeTimers();
	const {post, error} = await newPostEditor();
	const area = document.querySelector<HTMLElement>(".editMessage")!;
	area.textContent = "";
	area.dispatchEvent(new InputEvent("input", {bubbles: true}));

	post.click();
	const errorEl = document.querySelector<HTMLElement>(".forumPostError")!;
	expect(errorEl.getAttribute("role")).toBe("alert");
	expect(error()).not.toBe("");

	vi.advanceTimersByTime(6000);
	expect(error()).not.toBe("");
});

it("the new-post error clears on the next submit try or when title, body, or tags change", async () => {
	let releaseRetry!: () => void;
	// Mocks correspond 1:1 to the five submit clicks below: steps 1–4 each fail with 403,
	// then step 4's retry resolves with the created post id "302".
	vi.spyOn(globalThis, "fetch")
		.mockResolvedValueOnce(Response.json({message: "Missing Permissions"}, {status: 403}))
		.mockResolvedValueOnce(Response.json({message: "Missing Permissions"}, {status: 403}))
		.mockResolvedValueOnce(Response.json({message: "Missing Permissions"}, {status: 403}))
		.mockResolvedValueOnce(Response.json({message: "Missing Permissions"}, {status: 403}))
		.mockImplementationOnce(
			() => new Promise((res) => (releaseRetry = () => res(Response.json({id: "302"})))),
		);
	const {post, goTo, error} = await newPostEditor([{id: "t1", name: "Bug"}]);

	// 1. Editing the title clears the error.
	post.click();
	await vi.waitFor(() => expect(error()).toContain("Missing Permissions"));
	const title = document.querySelector<HTMLInputElement>(".forumSearch")!;
	title.value = "Updated title";
	title.dispatchEvent(new Event("input"));
	expect(error()).toBe("");

	// 2. Editing the body clears the error.
	post.click();
	await vi.waitFor(() => expect(error()).toContain("Missing Permissions"));
	const area = document.querySelector<HTMLElement>(".editMessage")!;
	area.textContent = "Updated body";
	area.dispatchEvent(new InputEvent("input", {bubbles: true}));
	expect(error()).toBe("");

	// 3. Toggling a tag clears the error.
	post.click();
	await vi.waitFor(() => expect(error()).toContain("Missing Permissions"));
	document.querySelector<HTMLButtonElement>(".forumTagSelect .forumTag")!.click();
	expect(error()).toBe("");

	// 4. Retrying the submit clears the error immediately before the request finishes.
	post.click();
	await vi.waitFor(() => expect(error()).toContain("Missing Permissions"));
	post.click();
	expect(error()).toBe("");
	releaseRetry();
	await vi.waitFor(() => expect(goTo).toHaveBeenCalledWith("302"));
});

it("repeating the same validation error clears briefly before re-announcing, and paste clears it", async () => {
	const {post, error} = await newPostEditor();
	const area = document.querySelector<HTMLElement>(".editMessage")!;
	area.textContent = "";
	area.dispatchEvent(new InputEvent("input", {bubbles: true}));

	post.click();
	const firstMsg = error();
	expect(firstMsg).not.toBe("");

	// Clicking Post again with the same validation failure clears synchronously and re-sets on the next tick.
	post.click();
	expect(error()).toBe("");
	await vi.waitFor(() => expect(error()).toBe(firstMsg));

	// Pasting into the body (handled via box.onpaste -> md.boxupdate -> onUpdate) clears the error.
	area.focus();
	const range = document.createRange();
	range.selectNodeContents(area);
	const sel = window.getSelection()!;
	sel.removeAllRanges();
	sel.addRange(range);
	const dt = new DataTransfer();
	dt.setData("text/plain", "Pasted body");
	area.dispatchEvent(new ClipboardEvent("paste", {clipboardData: dt, cancelable: true}));
	expect(error()).toBe("");
});
