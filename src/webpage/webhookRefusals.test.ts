import {afterEach, expect, it, vi} from "vitest";
import {captureRequests} from "./test/setup";

// The app's modules import each other in cycles that evaluate correctly only in the entry's
// order (index.ts imports localuser first).
const {Localuser} = await import("./localuser");
const {Guild} = await import("./guild");
const {Settings, Dialog} = await import("./settings");
const {webhookMenu} = await import("./webhooks");
const {I18n} = await import("./i18n");
await I18n.done;

const API = "http://hooks.test/api/v9";
const LIST = API + "/guilds/g1/webhooks";
const refused = () => Response.json({code: 50013, message: "Missing Permissions"}, {status: 403});
const hook = {
	id: "1553128655016763450",
	name: "Captain Hook",
	type: 1,
	channel_id: "c1",
	token: "t",
};

const initialLang = I18n.lang;

afterEach(() => {
	I18n.lang = initialLang;
	vi.restoreAllMocks();
	document.body.replaceChildren();
});

/** Opens the webhooks pane of guild g1, whose one channel (c1, #general) the user may add hooks to. */
function openPane(channels = [{id: "c1", name: "general", type: 0, hasPermission: () => true}]) {
	const localuser = Object.assign(Object.create(Localuser.prototype), {
		info: {api: API, cdn: "http://hooks.test"},
		headers: {Authorization: "t"},
	});
	const guild = Object.assign(Object.create(Guild.prototype), {
		id: "g1",
		channels,
		headers: {Authorization: "t"},
		owner: localuser,
	});
	const pane = new Settings("").addButton("Webhooks");
	document.body.append(pane.generateHTML());
	void webhookMenu(guild, LIST, pane);
	return pane;
}

const button = (text: string) =>
	[...document.querySelectorAll("button")].find((b) => b.textContent === text)!;

it("a webhook list the server won't give says why instead of a blank pane", async () => {
	captureRequests(LIST, refused);

	openPane();

	await vi.waitFor(() =>
		expect(document.body.textContent).toContain(I18n.requestFailed("Missing Permissions")),
	);
});

it("a refused new webhook keeps its dialog open and says why", async () => {
	captureRequests(LIST, () => Response.json([]));
	captureRequests(API + "/channels/c1/webhooks/", refused);
	const hide = vi.spyOn(Dialog.prototype, "hide");
	openPane();
	await vi.waitFor(() => button(I18n.webhooks.newWebHook()));

	button(I18n.webhooks.newWebHook()).click();
	button(I18n.submit()).click();

	await vi.waitFor(() =>
		expect(document.body.textContent).toContain(I18n.requestFailed("Missing Permissions")),
	);
	expect(hide).not.toHaveBeenCalled();
});

it("a new webhook joins the list once made", async () => {
	captureRequests(LIST, () => Response.json([]));
	captureRequests(API + "/channels/c1/webhooks/", () => Response.json(hook));
	const hide = vi.spyOn(Dialog.prototype, "hide");
	openPane();
	await vi.waitFor(() => button(I18n.webhooks.newWebHook()));

	button(I18n.webhooks.newWebHook()).click();
	button(I18n.submit()).click();

	await vi.waitFor(() => expect(document.body.textContent).toContain("Captain Hook"));
	expect(hide).toHaveBeenCalled();
});

it("with no channel to put one in, there's no New webhook button to fail", async () => {
	captureRequests(LIST, () => Response.json([hook]));

	openPane([]);
	await vi.waitFor(() => expect(document.querySelector(".webhookArea")).not.toBeNull());

	expect(button(I18n.webhooks.newWebHook())).toBeUndefined();
});

it("a webhook list that never arrived says it's offline", async () => {
	captureRequests(LIST, () => Promise.reject(new TypeError("Failed to fetch")));

	openPane();

	await vi.waitFor(() =>
		expect(document.body.textContent).toContain(I18n.requestFailed("offline")),
	);
});

it("a webhook list that isn't a list says so", async () => {
	captureRequests(LIST, () => Response.json({}));

	openPane();

	await vi.waitFor(() =>
		expect(document.body.textContent).toContain(I18n.requestFailed("HTTP 200")),
	);
});

it("clicking Submit again while the first is on its way makes one webhook", async () => {
	let answer: (res: Response) => void = () => {};
	captureRequests(LIST, () => Response.json([]));
	const sent = captureRequests(
		API + "/channels/c1/webhooks/",
		() => new Promise<Response>((r) => (answer = r)),
	);
	openPane();
	await vi.waitFor(() => button(I18n.webhooks.newWebHook()));

	button(I18n.webhooks.newWebHook()).click();
	button(I18n.submit()).click();
	button(I18n.submit()).click();
	answer(Response.json(hook));

	await vi.waitFor(() => expect(document.body.textContent).toContain("Captain Hook"));
	expect(sent).toHaveLength(1);
});

it("a refused delete says why and keeps the webhook", async () => {
	captureRequests(LIST, () => Response.json([hook]));
	captureRequests(API + "/webhooks/" + hook.id, refused);
	const hide = vi.spyOn(Dialog.prototype, "hide");
	openPane();
	await vi.waitFor(() => expect(document.querySelector(".webhookArea")).not.toBeNull());

	(document.querySelector(".webhookArea") as HTMLElement).click();
	button(I18n.webhooks.deleteWebhook()).click();
	button(I18n.yes()).click();

	await vi.waitFor(() =>
		expect(document.body.textContent).toContain(I18n.requestFailed("Missing Permissions")),
	);
	expect(hide).not.toHaveBeenCalled();
});

it("a listed webhook formats its creation date with I18n.locale", async () => {
	vi.spyOn(navigator, "languages", "get").mockReturnValue(["en-GB"]);
	I18n.lang = "en";
	captureRequests(LIST, () => Response.json([hook]));

	openPane();
	await vi.waitFor(() => expect(document.querySelector(".webhookArea")).not.toBeNull());

	const stamp = Number((BigInt(hook.id) >> 22n) + 1420070400000n);
	expect(document.querySelector(".webhookArea .flexttb > span")?.textContent).toBe(
		I18n.webhooks.createdAt(new Intl.DateTimeFormat("en-GB").format(stamp)),
	);
});

it("a WebhookResponse without token/url and with null name/user renders without undefined leaks", async () => {
	captureRequests(LIST, () =>
		Response.json([
			{
				id: "1553128655016763450",
				name: null,
				avatar: null,
				type: 2,
				channel_id: "c1",
				application_id: null,
				user: null,
			},
		]),
	);

	openPane();
	await vi.waitFor(() => expect(document.querySelector(".webhookArea")).not.toBeNull());

	(document.querySelector(".webhookArea") as HTMLElement).click();
	const text = document.body.textContent ?? "";
	expect(text).not.toContain("undefined");
	expect(text).not.toContain(I18n.webhooks.createdBy());
});

it("a prefixed webhook url without a separate token field does not duplicate the prefix", async () => {
	const prefixedApi = "http://hooks.test/prefix";
	const prefixedList = prefixedApi + "/api/v9/guilds/g1/webhooks";
	captureRequests(prefixedList, () =>
		Response.json([
			{
				id: "1553128655016763450",
				name: "Prefixed Hook",
				type: 1,
				channel_id: "c1",
				url: "http://hooks.test/prefix/webhooks/1553128655016763450/tok123",
			},
		]),
	);

	const localuser = Object.assign(Object.create(Localuser.prototype), {
		info: {api: prefixedApi, cdn: "http://hooks.test"},
		headers: {Authorization: "t"},
	});
	const guild = Object.assign(Object.create(Guild.prototype), {
		id: "g1",
		channels: [{id: "c1", name: "general", type: 0, hasPermission: () => true}],
		headers: {Authorization: "t"},
		owner: localuser,
	});
	const pane = new Settings("").addButton("Webhooks");
	document.body.append(pane.generateHTML());
	void webhookMenu(guild, prefixedList, pane);
	await vi.waitFor(() => expect(document.querySelector(".webhookArea")).not.toBeNull());

	(document.querySelector(".webhookArea") as HTMLElement).click();
	const text = document.body.textContent ?? "";
	expect(text).toContain("http://hooks.test/prefix/api/v9/webhooks/1553128655016763450/tok123");
	expect(text).not.toContain("/prefix/api/v9/prefix/");
});

it("a server-sent webhook url that matches no known path pattern and lacks a token is preserved (PR #317(3))", async () => {
	const customUrl = "http://hooks.test/custom-incoming/opaque-hook";
	captureRequests(LIST, () =>
		Response.json([
			{
				id: "1553128655016763450",
				name: "Custom Hook",
				type: 1,
				channel_id: "c1",
				url: customUrl,
			},
		]),
	);

	openPane();
	await vi.waitFor(() => expect(document.querySelector(".webhookArea")).not.toBeNull());

	(document.querySelector(".webhookArea") as HTMLElement).click();
	const text = document.body.textContent ?? "";
	expect(text).toContain(customUrl);
	expect(button(I18n.webhooks.copyURL())).toBeDefined();
});

it.each([
	["a javascript: address", "javascript:alert(1)//"],
	["a javascript: address shaped like a webhook path", "javascript:/api/webhooks/1/tok"],
	["an address that doesn't parse", "http://"],
])("%s from the server is not offered as the webhook's URL (L148)", async (_, url) => {
	const {token: _token, ...tokenless} = hook;
	captureRequests(LIST, () => Response.json([{...tokenless, url}]));

	openPane();
	await vi.waitFor(() => expect(document.querySelector(".webhookArea")).not.toBeNull());
	(document.querySelector(".webhookArea") as HTMLElement).click();

	expect(document.body.textContent).toContain(I18n.webhooks.deleteWebhook());
	expect(document.body.textContent).not.toContain(url);
	expect(button(I18n.webhooks.copyURL())).toBeUndefined();
});

it("a webhook with a token and an unusable address gets the URL its token makes (L148)", async () => {
	captureRequests(LIST, () => Response.json([{...hook, url: "javascript:/api/webhooks/1/tok"}]));

	openPane();
	await vi.waitFor(() => expect(document.querySelector(".webhookArea")).not.toBeNull());
	(document.querySelector(".webhookArea") as HTMLElement).click();

	expect(document.body.textContent).toContain(`${API}/webhooks/${hook.id}/${hook.token}`);
	expect(document.body.textContent).not.toContain("javascript:");
});
