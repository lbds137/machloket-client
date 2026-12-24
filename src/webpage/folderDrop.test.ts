import {afterEach, expect, it, vi} from "vitest";
import {captureRequests} from "./test/setup";

// The app's modules import each other in cycles that evaluate correctly only in the entry's
// order (index.ts imports localuser first).
const {Localuser} = await import("./localuser");
const {Guild} = await import("./guild");
const {I18n} = await import("./i18n");

const API = "http://folderdrop.test/api/v9";

afterEach(() => {
	vi.restoreAllMocks();
	document.body.replaceChildren();
});

const guildNamed = (id: string) => Object.assign(Object.create(Guild.prototype), {id});

/** A server list holding one server and, below it, a folder with another server in it. */
function serverList({closed = false} = {}) {
	const [loose, inside] = [guildNamed("loose"), guildNamed("inside")];
	const folder = {id: 1, name: "Folder", color: 0, guilds: [inside]};
	const user = Object.assign(Object.create(Localuser.prototype), {
		info: {api: API, cdn: API},
		headers: {},
		userinfo: {localuserStore: {folderStates: {1: {state: closed}}}},
		dragMap: new WeakMap(),
		guildOrder: [loose, folder],
	}) as InstanceType<typeof Localuser>;
	vi.spyOn(Guild.prototype, "generateGuildIcon").mockImplementation(() => {
		const icon = document.createElement("div");
		icon.style.height = "48px";
		return icon as never;
	});
	const icon = user.makeGuildIcon(loose);
	const folderDiv = user.makeFolder(folder);
	const button = folderDiv.querySelector<HTMLElement>(".folder-icon-div")!;
	button.style.height = "48px";
	const servers = document.createElement("div");
	servers.id = "servers";
	servers.append(icon, folderDiv);
	document.body.append(servers);
	return {user, folder, loose, inside, icon, folderDiv, button};
}

function dropInMiddle(dragged: HTMLElement, target: HTMLElement) {
	dragged.dispatchEvent(new Event("dragstart"));
	const offsetY = target.getBoundingClientRect().height / 2;
	target.dispatchEvent(Object.assign(new Event("drop"), {offsetY}));
	dragged.dispatchEvent(new Event("dragend"));
}

it("a server dropped on a folder is put away when the folder closes", async () => {
	await I18n.done;
	const saves = captureRequests(API + "/users/@me/settings", () => new Response("{}"));
	const {folder, loose, inside, icon, folderDiv, button} = serverList();

	dropInMiddle(icon, folderDiv);
	await vi.waitFor(() => expect(saves).toHaveLength(1));
	expect(folder.guilds).toEqual([inside, loose]);
	expect(folderDiv.contains(icon)).toBe(true);

	button.click();
	await vi.waitFor(() =>
		expect(folderDiv.getBoundingClientRect().height, "only the folder's own icon is left").toBe(48),
	);
	expect(icon.closest("[inert]"), "and the server is out of reach").not.toBeNull();
});

// The height it opens to is what the opening animates.
it("a folder that starts closed opens to the height of all its servers", async () => {
	await I18n.done;
	const saves = captureRequests(API + "/users/@me/settings", () => new Response("{}"));
	const {icon, folderDiv, button} = serverList({closed: true});
	const part = folderDiv.querySelector<HTMLElement>(".guilds-div-folder")!;
	await vi.waitFor(() => expect(part.style.height).toBe("0px"));

	button.click();
	expect(part.style.height).toBe("48px");

	button.click();
	await vi.waitFor(() => expect(part.style.height).toBe("0px"));
	dropInMiddle(icon, folderDiv);
	await vi.waitFor(() => expect(saves).toHaveLength(1));
	button.click();
	expect(part.style.height, "with the one dropped while it was closed").toBe("96px");
});
