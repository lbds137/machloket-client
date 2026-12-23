import {afterEach, beforeAll, describe, expect, it, vi} from "vitest";
import {captureRequests} from "./test/setup";

// The app's modules import each other in cycles that evaluate correctly only in the entry's
// order (index.ts imports localuser first).
await import("./localuser");
const {Guild} = await import("./guild");
const {Channel} = await import("./channel");
const {Permissions} = await import("./permissions");
const {Role, RoleList} = await import("./role");
const {webhookMenu} = await import("./webhooks");
const {Dialog, Options, Settings} = await import("./settings");
const {I18n} = await import("./i18n");

type FormT = ReturnType<InstanceType<typeof Options>["addForm"]>;

const API = "http://changes.test/api/v9";
const URL_ = "http://changes.test/thing";

beforeAll(() => I18n.done);
afterEach(() => {
	vi.restoreAllMocks();
	document.querySelectorAll("dialog, .PopUp, .background, .fixedsearch").forEach((e) => e.remove());
});

/** Changes a form's field directly, without its input: what submit reads is the element's value. */
function set(form: FormT, name: string, value: unknown) {
	const input = form.names.get(name) as unknown as Record<string, unknown>;
	expect(input, name).toBeDefined();
	if ("options" in input && "index" in input) input.index = value;
	else input.value = value;
}

const picked = (text: string) => {
	const data = new DataTransfer();
	data.items.add(new File([text], "a.png", {type: "image/png"}));
	return data.files;
};

describe("a form that sends only changes", () => {
	function editForm({method = "PATCH", onlyChanged = true} = {}) {
		const calls: object[] = [];
		const form = new Dialog("").options.addForm("", (res: object) => void calls.push(res), {
			fetchURL: URL_,
			method,
			onlyChanged,
		});
		form.addTextInput("Name", "name", {initText: "old"});
		form.addMDInput("Topic", "topic", {initText: "talk"});
		form.addCheckboxInput("Nsfw", "nsfw", {initState: true});
		form.addSelect("Mode", "mode", ["a", "b"], {defaultIndex: 1});
		form.addImageInput("Icon", "icon", {clear: true});
		return {form, calls};
	}

	it("sends the changed field alone", async () => {
		const sent = captureRequests(URL_);
		const {form} = editForm();

		set(form, "name", "new");
		await form.submit();

		expect(sent).toEqual([{name: "new"}]);
	});

	it("a form without the option still sends every field", async () => {
		const sent = captureRequests(URL_);
		const {form} = editForm({method: "POST", onlyChanged: false});

		await form.submit();

		expect(sent).toEqual([{name: "old", topic: "talk", nsfw: true, mode: "b"}]);
	});

	it("after a save, a field put back to its first value is a change again", async () => {
		const sent = captureRequests(URL_);
		const {form} = editForm();

		set(form, "nsfw", false);
		await form.submit();
		set(form, "nsfw", true);
		await form.submit();

		expect(sent).toEqual([{nsfw: false}, {nsfw: true}]);
	});

	it("a refused save leaves its change to be sent again", async () => {
		const sent = captureRequests(URL_, () => Response.json({message: "no"}, {status: 403}));
		const {form} = editForm();

		set(form, "name", "new");
		await form.submit();
		await form.submit();

		expect(sent).toEqual([{name: "new"}, {name: "new"}]);
	});

	it("a change typed while a save is out is still sent by the next one", async () => {
		let answer!: (res: Response) => void;
		const sent = captureRequests(URL_, () => new Promise<Response>((res) => (answer = res)));
		const {form} = editForm();

		set(form, "name", "one");
		const first = form.submit();
		await vi.waitFor(() => expect(sent).toHaveLength(1));
		set(form, "name", "two");
		answer(Response.json({}));
		await first;
		void form.submit();

		await vi.waitFor(() => expect(sent).toEqual([{name: "one"}, {name: "two"}]));
		answer(Response.json({}));
		await form.idle();
	});

	it("an edit to a field hidden at save time is sent once the field is back", async () => {
		const sent = captureRequests(URL_);
		const {form} = editForm();
		const topic = form.names.get("topic")!;

		set(form, "topic", "news");
		form.setHidden(topic, true);
		set(form, "name", "new");
		await form.submit();
		form.setHidden(topic, false);
		await form.submit();

		expect(sent).toEqual([{name: "new"}, {topic: "news"}]);
	});

	it("with nothing changed it sends no request and still finishes", async () => {
		const sent = captureRequests(URL_);
		const {form, calls} = editForm();

		await form.submit();

		expect(sent).toEqual([]);
		expect(calls).toEqual([{}]);
	});

	it("a saved picture isn't uploaded again, and clearing it is sent", async () => {
		const sent = captureRequests(URL_);
		const {form} = editForm();
		const icon = form.names.get("icon") as unknown as {
			input: WeakRef<HTMLInputElement>;
			clearbutton: HTMLButtonElement;
		};
		const picker = icon.input.deref()!;
		const read = vi.spyOn(FileReader.prototype, "readAsDataURL");

		picker.files = picked("x");
		picker.dispatchEvent(new Event("input"));
		await form.submit();
		set(form, "name", "new");
		await form.submit();
		// A second read could fail (the file has moved since) and block an unrelated save.
		expect(read).toHaveBeenCalledTimes(1);
		icon.clearbutton.click();
		await form.submit();

		expect(sent).toEqual([
			{icon: expect.stringMatching(/^data:image\/png/)},
			{name: "new"},
			{icon: null},
		]);
	});
});

/** Every form built while `open` runs, by the URL it saves to. */
function formsFrom(open: () => void) {
	const forms: FormT[] = [];
	for (const method of ["addForm", "addSubForm"] as const) {
		const real = Options.prototype[method] as (...args: unknown[]) => FormT;
		vi.spyOn(Options.prototype, method).mockImplementation(function (
			this: unknown,
			...args: unknown[]
		) {
			const form = real.apply(this, args);
			forms.push(form);
			return form;
		} as never);
	}
	open();
	return forms;
}

const localuser = {
	info: {api: API, cdn: location.origin},
	headers: {},
	instanceConfig: undefined,
};

describe("channel settings", () => {
	function channelForm(extra: Record<string, unknown> = {}) {
		const guild = Object.assign(Object.create(Guild.prototype), {
			id: "g1",
			owner: localuser,
			headers: {},
			roleids: new Map(),
			channels: [],
			member: {hasPermission: () => false},
		});
		const channel = Object.assign(Object.create(Channel.prototype), {
			id: "c1",
			name: "general",
			type: 0,
			topic: "",
			nsfw: true,
			rate_limit_per_user: 0,
			owner: guild,
			headers: {},
			permissions: [],
			permission_overwritesar: [],
			getOverwrites: async () => [],
			isThread: () => false,
			isForum: () => false,
			...extra,
		}) as InstanceType<typeof Channel>;
		const sent = captureRequests(API + "/channels/c1", () => Response.json({}));
		captureRequests(API + "/channels/c1/webhooks", () => Response.json([]));
		return {sent, form: formsFrom(() => channel.generateSettings())[0]};
	}

	it("a rename sends the name alone", async () => {
		const {sent, form} = channelForm({rate_limit_per_user: 45});

		set(form, "name", "lobby");
		await form.submit();

		expect(sent).toEqual([{name: "lobby"}]);
	});

	it("a changed type still goes out as its number", async () => {
		const {sent, form} = channelForm();

		set(form, "type", 2);
		await form.submit();

		expect(sent).toEqual([{type: 5}]);
	});

	it.each([
		[45, "45s"],
		[75, "1m 15s"],
		[90000, "1d 1h"],
	])("a slowmode of %i seconds shows as %s", (seconds, label) => {
		const {form} = channelForm({rate_limit_per_user: seconds});
		const select = form.names.get("rate_limit_per_user") as unknown as {
			options: string[];
			index: number;
		};

		expect(select.options[select.index]).toBe(label);
		expect(select.options).toHaveLength(15);
	});

	it.each([
		[2880, "2d"],
		[undefined, "3d"],
	])("a thread hide time of %s minutes shows as %s", (minutes, label) => {
		const {form} = channelForm({defaultAutoArchiveDuration: minutes});
		const select = form.names.get("default_auto_archive_duration") as unknown as {
			options: string[];
			index: number;
		};

		expect(select.options[select.index]).toBe(label);
	});
});

describe("server settings", () => {
	function guildForms(properties: Record<string, unknown> = {}) {
		captureRequests(API + "/guilds/g1/widget", () => Response.json({}));
		captureRequests(API + "/guilds/g1/templates", () => Response.json([]));
		captureRequests(API + "/guilds/g1/invites", () => Response.json([]));
		captureRequests(API + "/guilds/g1/welcome-screen", () => Response.json({}));
		const guild = Object.assign(Object.create(Guild.prototype), {
			id: "g1",
			owner: localuser,
			headers: {},
			properties: {
				name: "G",
				features: ["COMMUNITY"],
				system_channel_flags: 0,
				system_channel_id: null,
				rules_channel_id: null,
				default_message_notifications: 0,
				...properties,
			},
			channels: [
				{id: "t1", name: "rules", type: 0},
				{id: "t2", name: "chat", type: 0},
			],
			roles: [],
			roleids: new Map(),
			emojis: [],
			stickers: [],
			member: {hasPermission: (perm: string) => perm === "MANAGE_GUILD"},
		}) as InstanceType<typeof Guild>;
		const sent = captureRequests(API + "/guilds/g1", () => Response.json({}));
		const forms = formsFrom(() => guild.generateSettings());
		return {
			sent,
			guild,
			overview: forms.find((f) => f.names.has("s1"))!,
			community: forms.find((f) => f.names.has("rules_channel_id"))!,
		};
	}

	it("has no region box: a server has no region of its own", () => {
		const {overview} = guildForms();

		expect([...overview.names.keys()]).toContain("name");
		expect([...overview.names.keys()]).not.toContain("region");
	});

	it("a rename sends the name alone: no flags or features", async () => {
		const {sent, overview} = guildForms({system_channel_flags: 32});

		set(overview, "name", "H");
		await overview.submit();

		expect(sent).toEqual([{name: "H"}]);
	});

	it("a welcome switch moves its own bit and keeps the ones it doesn't know", async () => {
		const {sent, guild, overview} = guildForms({system_channel_flags: 32 | 2});
		// Changed elsewhere while the form is open.
		guild.properties.system_channel_flags = 32 | 2 | 8;

		set(overview, "s1", false);
		await overview.submit();

		expect(sent).toEqual([{system_channel_flags: 32 | 2 | 8 | 1}]);
	});

	it("a second switch builds on the first save's answer", async () => {
		const {overview} = guildForms();
		const sent = captureRequests(API + "/guilds/g1", () =>
			Response.json({system_channel_flags: 1, features: ["COMMUNITY"]}),
		);

		set(overview, "s1", false);
		await overview.submit();
		set(overview, "s2", false);
		await overview.submit();

		expect(sent).toEqual([{system_channel_flags: 1}, {system_channel_flags: 3}]);
	});

	it("disabling invites keeps the features as they stand now", async () => {
		const {sent, guild, overview} = guildForms({features: ["COMMUNITY"]});
		guild.properties.features = ["BANNER", "COMMUNITY"];

		set(overview, "invDis", true);
		await overview.submit();

		expect(sent).toEqual([{features: ["BANNER", "COMMUNITY", "INVITES_DISABLED"]}]);
	});

	it("changing how people join keeps invites disabled", async () => {
		const {sent, overview} = guildForms({features: ["BANNER", "INVITES_DISABLED"]});

		set(overview, "features", 1);
		await overview.submit();

		expect(sent).toEqual([{features: ["BANNER", "COMMUNITY", "INVITES_DISABLED"]}]);
	});

	// "Invite only", the last way to join, is neither of the others; turning even invites off is
	// the checkbox.
	it("picking invite only takes the other ways to join away and leaves invites on", async () => {
		const {sent, overview} = guildForms({features: ["BANNER", "DISCOVERABLE", "COMMUNITY"]});

		set(overview, "features", 2);
		await overview.submit();

		expect(sent).toEqual([{features: ["BANNER"]}]);
	});

	it("a server with none of the ways to join shows as invite only", () => {
		const {overview} = guildForms({features: ["BANNER"]});
		const select = overview.names.get("features") as unknown as {index: number; options: string[]};

		expect(select.options[select.index]).toBe(I18n.guild.INVITES_DISABLED());
	});

	it("taking the rules channel away sends null", async () => {
		const {sent, community} = guildForms({rules_channel_id: "t1"});

		set(community, "rules_channel_id", 2);
		await community.submit();

		expect(sent).toEqual([{rules_channel_id: null}]);
	});

	it("a rules channel that isn't in the list can still be taken away", async () => {
		const {sent, community} = guildForms({rules_channel_id: "gone"});

		set(community, "rules_channel_id", 2);
		await community.submit();

		expect(sent).toEqual([{rules_channel_id: null}]);
	});
});

describe("role display settings", () => {
	function roleForm(extra: Record<string, unknown> = {}) {
		const guild = Object.assign(Object.create(Guild.prototype), {
			id: "g1",
			owner: localuser,
			headers: {},
			roleids: new Map(),
			roles: [],
		}) as InstanceType<typeof Guild>;
		const role = Object.assign(Object.create(Role.prototype), {
			id: "r1",
			name: "Mods",
			color: 0xff0000,
			hoist: false,
			mentionable: false,
			permissions: new Permissions("1"),
			owner: guild,
			...extra,
		}) as InstanceType<typeof Role>;
		guild.roleids.set("r1", role);
		const list = new RoleList([[role, role.permissions]], guild, () => {}, false);
		list.curid = "r1";
		// A switch flipped in the permission editor and not saved there.
		list.permission.allow = 8n;
		const sent = captureRequests(API + "/guilds/g1/roles/r1", () => Response.json({}));
		const options = new Options("", list);
		let button!: () => void;
		vi.spyOn(options, "addButtonInput").mockImplementation(
			((_: string, __: string, f: () => void) => (button = f)) as never,
		);
		list.makeguildmenus(options);
		const form = formsFrom(() => button())[0];
		const count = form.options.options.find(
			(o) => "watchForChange" in o && "index" in o,
		) as unknown as {onchange: (i: number) => void};
		return {sent, form, count};
	}

	it("a rename sends no permissions and no colours", async () => {
		const {sent, form} = roleForm();

		set(form, "name", "Admins");
		await form.submit();

		expect(sent).toEqual([{name: "Admins"}]);
	});

	it("a new colour goes out in both colour fields", async () => {
		const {sent, form} = roleForm();
		const picker = form.names.get("color")!.generateHTML().querySelector("input")!;

		picker.value = "#0000ff";
		picker.dispatchEvent(new Event("input"));
		await form.submit();

		expect(sent).toEqual([
			{
				color: 255,
				colors: {primary_color: 255, secondary_color: null, tertiary_color: null},
			},
		]);
	});

	it("going back to one colour clears the second", async () => {
		const {sent, form, count} = roleForm({
			colors: {primary_color: 0xff0000, secondary_color: 255, tertiary_color: null},
		});

		count.onchange(0);
		await form.submit();

		expect(sent).toEqual([
			{
				color: 0xff0000,
				colors: {primary_color: 0xff0000, secondary_color: null, tertiary_color: null},
			},
		]);
	});
});

it("an unchanged webhook save sends nothing (the server refuses an empty update)", async () => {
	const LIST = API + "/guilds/g1/webhooks";
	const lists = captureRequests(LIST, () =>
		Response.json([{id: "1100000000000000001", type: 1, name: "Hook", channel_id: "t1"}]),
	);
	const sent = captureRequests(API + "/webhooks/1100000000000000001", () => Response.json({}));
	const guild = Object.assign(Object.create(Guild.prototype), {
		id: "g1",
		headers: {},
		owner: localuser,
		channels: [{id: "t1", name: "chat", type: 0, hasPermission: () => true}],
	});
	const pane = new Settings("").addButton("Webhooks");
	document.body.append(pane.generateHTML());
	const forms = formsFrom(() => void webhookMenu(guild, LIST, pane));
	const row = await vi.waitFor(() => {
		const found = [...document.querySelectorAll<HTMLElement>(".webhookArea")].at(-1);
		expect(found).toBeDefined();
		return found!;
	});
	row.click();

	await forms[0].submit();

	await vi.waitFor(() => expect(lists).toHaveLength(2));
	expect(sent).toEqual([]);
	pane.container.deref()?.parentElement?.remove();
});
