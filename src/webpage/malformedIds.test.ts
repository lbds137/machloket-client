import {afterEach, expect, it, vi} from "vitest";
import {captureRequests} from "./test/setup";

// The app's modules import each other in cycles that evaluate correctly only in the entry's
// order (index.ts imports localuser first).
const {Localuser} = await import("./localuser");
const {Guild, makeBanList} = await import("./guild");
const {Role} = await import("./role");
const {Rights} = await import("./rights");
const {Settings} = await import("./settings");
const {webhookMenu} = await import("./webhooks");
const {I18n} = await import("./i18n");
await I18n.done;

// One id or bitfield the server got wrong costs its own row's detail, never the rows after it.
const API = "http://malformed.test/api/v9";
const info = {api: API, cdn: "http://malformed.test"};
const headers = {Authorization: "t"};

afterEach(() => {
	vi.restoreAllMocks();
	document.body.replaceChildren();
});

it("a ban with a malformed user id gets the first default avatar and keeps the bans after it", async () => {
	const ban = (id: string, username: string) => ({
		user: {id, username, avatar: null, discriminator: "0"},
		reason: null,
	});
	captureRequests(API + "/guilds/g1/bans", () =>
		Response.json([ban("oops", "alice"), ban("4194304", "bob")]),
	);
	const guild = {id: "g1", headers, info, localuser: {userMap: new Map(), guilds: []}};
	const root = makeBanList(
		new Settings("").addButton("bans"),
		guild as unknown as InstanceType<typeof Guild>,
	);
	document.body.append(root);

	await vi.waitFor(() => expect(root.querySelectorAll(".bandiv")).toHaveLength(2));
	expect([...root.querySelectorAll("img")].map((img) => img.src)).toEqual([
		"http://malformed.test/embed/avatars/0.png",
		"http://malformed.test/embed/avatars/1.png",
	]);
});

it("a webhook with a malformed id is listed without a creation date, with the webhooks after it", async () => {
	const hook = (id: string, name: string) => ({id, name, type: 1, channel_id: "c1", token: "t"});
	captureRequests(API + "/guilds/g1/webhooks", () =>
		Response.json([hook("oops", "First"), hook("1553128655016763450", "Second")]),
	);
	const localuser = Object.assign(Object.create(Localuser.prototype), {info, headers});
	const guild = Object.assign(Object.create(Guild.prototype), {
		id: "g1",
		channels: [{id: "c1", name: "general", type: 0, hasPermission: () => true}],
		headers,
		owner: localuser,
	});
	const pane = new Settings("").addButton("Webhooks");
	document.body.append(pane.generateHTML());
	void webhookMenu(guild, API + "/guilds/g1/webhooks", pane);

	await vi.waitFor(() => expect(document.querySelectorAll(".webhookArea")).toHaveLength(2));
	const [first, second] = document.querySelectorAll(".webhookArea");
	expect(first.querySelector("img")!.src).toBe("http://malformed.test/embed/avatars/0.png");
	const created = I18n.webhooks.createdAt("").trim();
	expect(first.textContent).not.toContain(created);
	expect(second.textContent).toContain(created);
});

it("a role update with malformed permissions grants nothing instead of throwing", () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	const role = Object.assign(Object.create(Role.prototype), {
		id: "1",
		permissions: {allow: 8n},
		roleLoad: () => {},
	}) as InstanceType<typeof Role>;

	role.newJson({id: "1", permissions: "oops"} as Parameters<typeof role.newJson>[0]);

	expect(role.permissions.allow).toBe(0n);
});

it("roles in the same place rank by id, a malformed one below the rest", () => {
	const at = (id: string) => ({id, position: 1});
	expect(Role.compare("g", at("2"), at("10"))).toBeGreaterThan(0);
	expect(Role.compare("g", at("10"), at("2"))).toBeLessThan(0);
	expect(Role.compare("g", at("oops"), at("2"))).toBeLessThan(0);
	expect(Role.compare("g", at("2"), at("oops"))).toBeGreaterThan(0);
});

it("malformed rights are never the same as the ones held", () => {
	const rights = new Rights("8");
	expect(rights.isSameAs("8")).toBe(true);
	expect(rights.isSameAs("oops")).toBe(false);
});
