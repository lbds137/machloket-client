import {afterEach, expect, it, vi} from "vitest";
import {userEvent} from "vitest/browser";
import {captureRequests} from "./test/setup";

// The app's modules import each other in cycles that evaluate correctly only in the entry's
// order (index.ts imports localuser first).
await import("./localuser");
const {Channel} = await import("./channel");
const {Dialog, Options} = await import("./settings");
const {I18n} = await import("./i18n");
const {Tag} = await import("./tag");
await I18n.done;

const API = "http://channel-refusals.test/api/v9";

afterEach(() => {
	vi.restoreAllMocks();
	document.querySelectorAll("dialog, .PopUp, .background").forEach((e) => e.remove());
});

it("unmute refused rolls mute_config and showMuteState back and opens the dialog; accepted keeps the new config", async () => {
	const url = `${API}/users/@me/guilds/g1/settings`;
	const shown = vi.spyOn(Dialog.prototype, "show");
	const prevConfig = {selected_time_window: 1800, end_time: Date.now() + 1800_000};
	const channel = Object.assign(Object.create(Channel.prototype), {
		id: "c1",
		headers: {},
		message_notifications: 1,
		mute_config: prevConfig,
		owner: {id: "g1", info: {api: API}, unreads: () => {}},
		unreads: () => {},
	}) as InstanceType<typeof Channel>;
	const showMuteState = vi.spyOn(channel as any, "showMuteState");

	captureRequests(url, () => new Response(null, {status: 403}));
	await channel.unmuteChannel();

	expect(channel.mute_config).toBe(prevConfig);
	expect(showMuteState).toHaveBeenCalledTimes(2);
	expect(shown).toHaveBeenCalledOnce();

	shown.mockClear();
	showMuteState.mockClear();
	captureRequests(url, () => new Response(null, {status: 204}));
	await channel.unmuteChannel();

	expect(channel.mute_config).toEqual({selected_time_window: -1, end_time: 0});
	expect(showMuteState).toHaveBeenCalledTimes(1);
	expect(shown).not.toHaveBeenCalled();
});

it("a refused unmute followed by a newer mute does not roll back", async () => {
	const url = `${API}/users/@me/guilds/g1/settings`;
	let answerUnmute!: (res: Response) => void;
	let calls = 0;
	captureRequests(url, () => {
		if (++calls === 1) {
			return new Promise<Response>((res) => {
				answerUnmute = res;
			});
		}
		return new Response(null, {status: 204});
	});
	const shown = vi.spyOn(Dialog.prototype, "show");
	const prevConfig = {selected_time_window: 3600, end_time: Date.now() + 3600_000};
	const channel = Object.assign(Object.create(Channel.prototype), {
		id: "c1",
		headers: {},
		message_notifications: 1,
		mute_config: prevConfig,
		owner: {id: "g1", info: {api: API}, unreads: () => {}},
		unreads: () => {},
	}) as InstanceType<typeof Channel>;

	const unmuting = channel.unmuteChannel();
	await vi.waitFor(() => expect(answerUnmute).toBeDefined());

	const buttons = vi.spyOn(Options.prototype, "addButtonInput");
	channel.muteChannel();
	shown.mockClear();
	const muting = (buttons.mock.calls[0][2] as () => Promise<void>)();
	const mutedConfig = channel.mute_config;
	expect(mutedConfig?.selected_time_window).toBe(1800);

	answerUnmute(new Response(null, {status: 403}));
	await Promise.all([unmuting, muting]);

	expect(channel.mute_config).toBe(mutedConfig);
	expect(shown).not.toHaveBeenCalled();
});

it("deleteChannel returns false and opens the dialog when refused, and true without a dialog when accepted", async () => {
	const url = `${API}/channels/c1`;
	const shown = vi.spyOn(Dialog.prototype, "show");
	const channel = Object.assign(Object.create(Channel.prototype), {
		id: "c1",
		headers: {},
		owner: {info: {api: API}},
	}) as InstanceType<typeof Channel>;

	captureRequests(url, () => new Response(null, {status: 403}));
	expect(await channel.deleteChannel()).toBe(false);
	expect(shown).toHaveBeenCalledOnce();

	shown.mockClear();
	captureRequests(url, () => new Response(null, {status: 200}));
	expect(await channel.deleteChannel()).toBe(true);
	expect(shown).not.toHaveBeenCalled();
});

it("leaving a thread opens the refusal dialog when refused", async () => {
	captureRequests(`${API}/channels/t1/thread-members/@me`, () => new Response(null, {status: 403}));
	const shown = vi.spyOn(Dialog.prototype, "show");
	const channel = Object.assign(Object.create(Channel.prototype), {
		id: "t1",
		type: 11,
		member: {},
		headers: {},
		owner: {info: {api: API}, localuser: {user: {id: "u1"}}},
		hasPermission: () => false,
	}) as InstanceType<typeof Channel>;

	const menu = document.createElement("div");
	for (const part of Channel.contextmenu.buttons) {
		part.makeContextHTML(channel, undefined, menu, [], new WeakSet());
	}
	const leaveButton = Array.from(menu.querySelectorAll("button")).find(
		(b) => b.textContent === I18n.threads.leave(),
	)!;
	leaveButton.click();

	await vi.waitFor(() => expect(shown).toHaveBeenCalledOnce());
});

it("a refused tag toggle in editTags rolls back selected and the sent list", async () => {
	let calls = 0;
	const sent = captureRequests(`${API}/channels/th1`, () =>
		++calls === 1 ? new Response(null, {status: 403}) : Response.json({}),
	);
	const shown = vi.spyOn(Dialog.prototype, "show");
	const parent = Object.create(Channel.prototype) as InstanceType<typeof Channel>;
	parent.availableTags = [
		new Tag({id: "t1", name: "Bug", moderated: false}, parent),
		new Tag({id: "t2", name: "Docs", moderated: false}, parent),
	];
	const thread = Object.assign(Object.create(Channel.prototype), {
		id: "th1",
		headers: {},
		appliedTags: ["t1"],
		parent,
		owner: {info: {api: API}},
		hasPermission: () => true,
	}) as InstanceType<typeof Channel>;

	thread.editTags();
	shown.mockClear();

	const tagElms = document.querySelectorAll<HTMLElement>(".forumTagSelect .forumTag");
	expect(tagElms).toHaveLength(2);
	expect(tagElms[0].classList.contains("selected")).toBe(true);
	expect(tagElms[1].classList.contains("selected")).toBe(false);

	// Click t2: optimistically selected, then rolled back when the 403 arrives.
	tagElms[1].click();
	expect(tagElms[1].classList.contains("selected")).toBe(true);
	await vi.waitFor(() => expect(shown).toHaveBeenCalledOnce());

	expect(tagElms[0].classList.contains("selected")).toBe(true);
	expect(tagElms[1].classList.contains("selected")).toBe(false);

	// Clicking t1 next sends [] (from rolled-back ["t1"]), not ["t2"] (from ["t1", "t2"]).
	tagElms[0].click();
	expect(sent).toEqual([{applied_tags: ["t1", "t2"]}, {applied_tags: []}]);
});

it("a post's tags are picked by keyboard, say so, and take a refusal back", async () => {
	const sent = captureRequests(
		`${API}/channels/th1`,
		() => new Response(null, {status: sent.length === 1 ? 200 : 403}),
	);
	const parent = Object.create(Channel.prototype) as InstanceType<typeof Channel>;
	parent.availableTags = [
		new Tag({id: "t1", name: "Bug", moderated: false}, parent),
		new Tag({id: "t2", name: "Docs", moderated: false}, parent),
	];
	const thread = Object.assign(Object.create(Channel.prototype), {
		id: "th1",
		headers: {},
		appliedTags: ["t1"],
		parent,
		owner: {info: {api: API}},
		hasPermission: () => true,
	}) as InstanceType<typeof Channel>;
	thread.editTags();
	const shown = vi.spyOn(Dialog.prototype, "show").mockImplementation(() => undefined as never);
	const [bug, docs] = document.querySelectorAll<HTMLElement>(".forumTagSelect .forumTag");
	const pressed = () => [bug, docs].map((tag) => tag.getAttribute("aria-pressed"));

	bug.focus();
	expect(document.activeElement).toBe(bug);
	expect(pressed()).toEqual(["true", "false"]);
	await userEvent.keyboard(" ");
	expect(pressed()).toEqual(["false", "false"]);
	await vi.waitFor(() => expect(sent).toEqual([{applied_tags: []}]));

	await userEvent.tab();
	expect(document.activeElement).toBe(docs);
	await userEvent.keyboard("{Enter}");
	await vi.waitFor(() => expect(shown).toHaveBeenCalledOnce());
	expect(sent[1]).toEqual({applied_tags: ["t2"]});
	expect(pressed()).toEqual(["false", "false"]);
});

it("an unmute then a mute, both refused, end on what the server still holds", async () => {
	const answers: ((res: Response) => void)[] = [];
	captureRequests(
		`${API}/users/@me/guilds/g1/settings`,
		() => new Promise<Response>((r) => answers.push(r)),
	);
	const original = {selected_time_window: 3600, end_time: Date.now() + 3600_000};
	const channel = Object.assign(Object.create(Channel.prototype), {
		id: "c1",
		headers: {},
		message_notifications: 1,
		mute_config: original,
		owner: {id: "g1", info: {api: API}, unreads: () => {}},
		unreads: () => {},
	}) as InstanceType<typeof Channel>;

	const unmuting = channel.unmuteChannel();
	const buttons = vi.spyOn(Options.prototype, "addButtonInput");
	channel.muteChannel();
	const muting = (buttons.mock.calls[0][2] as () => Promise<void>)();
	await vi.waitFor(() => expect(answers).toHaveLength(2));
	for (const answer of answers) answer(new Response(null, {status: 403}));
	await Promise.all([unmuting, muting]);

	expect(channel.mute_config).toBe(original);
});

/** The tag dialog of a post, each of its requests waiting for the test's answer. */
function openTagDialog(appliedTags = ["t1"]) {
	const answers: ((res: Response) => void)[] = [];
	const sent = captureRequests(
		`${API}/channels/th1`,
		() => new Promise<Response>((r) => answers.push(r)),
	);
	const parent = Object.create(Channel.prototype) as InstanceType<typeof Channel>;
	parent.availableTags = [
		new Tag({id: "t1", name: "Bug", moderated: false}, parent),
		new Tag({id: "t2", name: "Docs", moderated: false}, parent),
		new Tag({id: "t3", name: "Idea", moderated: false}, parent),
	];
	const thread = Object.assign(Object.create(Channel.prototype), {
		id: "th1",
		headers: {},
		appliedTags,
		parent,
		owner: {info: {api: API}},
		hasPermission: () => true,
	}) as InstanceType<typeof Channel>;
	/** Opens the dialog, in place of the one open before. */
	const open = () => {
		document.querySelectorAll(".background, .forumTagSelect").forEach((e) => e.remove());
		thread.editTags();
		const tagElms = document.querySelectorAll<HTMLElement>(".forumTagSelect .forumTag");
		const picked = () =>
			[...tagElms].filter((e) => e.classList.contains("selected")).map((e) => e.textContent);
		return {tagElms, picked};
	};
	// Open the initial dialog before spying on Dialog.show so `shown` only counts later refusal dialogs.
	const first = open();
	const reopen = () => {
		shown.mockRestore();
		const dialog = open();
		shown = vi.spyOn(Dialog.prototype, "show").mockImplementation(() => undefined as never);
		return dialog;
	};
	let shown = vi.spyOn(Dialog.prototype, "show").mockImplementation(() => undefined as never);
	return {answers, sent, shown, reopen, ...first};
}
const refusal = () => new Response(null, {status: 403});
/** Long enough for a request that shouldn't go out to have gone. */
const settle = () => new Promise((res) => setTimeout(res, 50));

it("two tag clicks, both refused, end on the tags the server still holds", async () => {
	const {answers, shown, tagElms, picked} = openTagDialog();

	tagElms[1].click();
	tagElms[0].click();
	answers[0](refusal());
	await vi.waitFor(() => expect(answers).toHaveLength(2));
	expect(shown).not.toHaveBeenCalled();
	answers[1](refusal());

	await vi.waitFor(() => expect(picked()).toEqual(["Bug"]));
	await vi.waitFor(() => expect(shown).toHaveBeenCalledOnce());
});

it("quick tag clicks are sent one request at a time, the last with the newest tags", async () => {
	const {answers, sent, tagElms, picked} = openTagDialog();

	tagElms[1].click();
	tagElms[2].click();
	tagElms[0].click();
	await settle();
	expect(sent).toEqual([{applied_tags: ["t1", "t2"]}]);

	answers[0](Response.json({}));
	await vi.waitFor(() => expect(sent).toHaveLength(2));
	expect(sent[1]).toEqual({applied_tags: ["t2", "t3"]});
	answers[1](Response.json({}));
	await settle();
	expect(sent).toHaveLength(2);
	expect(picked()).toEqual(["Docs", "Idea"]);
});

it("the tag dialog opened again goes on from the clicks of the one before", async () => {
	const {answers, sent, tagElms, reopen} = openTagDialog();

	tagElms[1].click();
	// The request is still out.
	const second = reopen();
	expect(second.picked()).toEqual(["Bug", "Docs"]);
	second.tagElms[2].click();
	await settle();
	expect(sent).toEqual([{applied_tags: ["t1", "t2"]}]);
	answers[0](Response.json({}));
	await vi.waitFor(() => expect(sent).toHaveLength(2));
	expect(sent[1]).toEqual({applied_tags: ["t1", "t2", "t3"]});

	// A refusal shows in the dialog that's open.
	answers[1](refusal());
	await vi.waitFor(() => expect(second.picked()).toEqual(["Bug", "Docs"]));

	// Nothing is out, and the gateway hasn't told of the new tags yet.
	expect(reopen().picked()).toEqual(["Bug", "Docs"]);
});

// A pin, not red-first.
it("a refusal after an accepted tag click goes back to the accepted tags", async () => {
	const {answers, shown, sent, tagElms, picked} = openTagDialog();

	tagElms[1].click();
	tagElms[2].click();
	answers[0](Response.json({}));
	await vi.waitFor(() => expect(answers).toHaveLength(2));
	answers[1](refusal());
	await vi.waitFor(() => expect(shown).toHaveBeenCalledOnce());
	expect(picked()).toEqual(["Bug", "Docs"]);

	// The next click is sent, from what the server holds.
	tagElms[0].click();
	await vi.waitFor(() => expect(sent).toHaveLength(3));
	expect(sent[2]).toEqual({applied_tags: ["t2"]});
	answers[2](Response.json({}));
});

it("a tag clicked twice while a request is out isn't sent again", async () => {
	const {answers, sent, tagElms, picked} = openTagDialog();

	tagElms[1].click();
	tagElms[2].click();
	tagElms[2].click();
	answers[0](Response.json({}));
	await settle();
	expect(sent).toEqual([{applied_tags: ["t1", "t2"]}]);
	expect(picked()).toEqual(["Bug", "Docs"]);
});

it("unsorted server tags do not send a no-op PATCH when toggled back", async () => {
	const {answers, sent, tagElms, picked} = openTagDialog(["t2", "t1"]);

	tagElms[2].click();
	tagElms[2].click();
	answers[0](refusal());
	await settle();
	expect(sent).toEqual([{applied_tags: ["t1", "t2", "t3"]}]);
	expect(picked()).toEqual(["Bug", "Docs"]);
});

it("editTags drops deleted tag ids no longer in the parent forum's availableTags", async () => {
	const {answers, sent, tagElms, picked} = openTagDialog(["t1", "deleted-tag"]);

	expect(picked()).toEqual(["Bug"]);
	// Adding Docs sends only available tags, dropping "deleted-tag" that has no button.
	tagElms[1].click();
	await vi.waitFor(() => expect(sent).toHaveLength(1));
	expect(sent[0]).toEqual({applied_tags: ["t1", "t2"]});
	answers[0](Response.json({}));
	await settle();
	expect(picked()).toEqual(["Bug", "Docs"]);
});

it("editTags preserves applied moderated tags for non-moderators while still dropping deleted ids", async () => {
	const sent = captureRequests(`${API}/channels/th1`, () => Response.json({}));
	const parent = Object.create(Channel.prototype) as InstanceType<typeof Channel>;
	parent.availableTags = [
		new Tag({id: "t1", name: "Bug", moderated: false}, parent),
		new Tag({id: "t-mod", name: "Triaged", moderated: true}, parent),
	];
	const thread = Object.assign(Object.create(Channel.prototype), {
		id: "th1",
		headers: {},
		appliedTags: ["t-mod", "deleted-tag", "t-mod"],
		parent,
		owner: {info: {api: API}},
		hasPermission: () => false,
	}) as InstanceType<typeof Channel>;

	thread.editTags();
	const tagElms = document.querySelectorAll<HTMLElement>(".forumTagSelect .forumTag");
	expect(tagElms).toHaveLength(1); // moderated tag is hidden from non-moderators
	tagElms[0].click();
	await vi.waitFor(() => expect(sent).toHaveLength(1));
	expect(sent[0]).toEqual({applied_tags: ["t-mod", "t1"]});
});
