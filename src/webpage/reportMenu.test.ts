import {afterEach, expect, it, onTestFinished, vi} from "vitest";
import {captureRequests} from "./test/setup";

// The app's modules import each other in cycles that evaluate correctly only in the entry's
// order (index.ts imports localuser first).
await import("./localuser");
const {ReportMenu} = await import("./reporting/report");
const {I18n} = await import("./i18n");
await I18n.done;

const API = "http://rep.test/api/v9";
const POSTBACK = API + "/reporting/guild";

afterEach(() => {
	vi.restoreAllMocks();
	document.querySelectorAll(".background, dialog, .PopUp").forEach((e) => e.remove());
});

const node = (id: number, header: string, extra: Record<string, unknown> = {}) => ({
	id,
	key: header,
	header,
	subheader: null,
	info: null,
	button: null,
	elements: [],
	report_type: null,
	children: [],
	is_multi_select_required: false,
	is_auto_submit: false,
	...extra,
});

/** Root → "Spam" → a reasons checklist with Submit; success and fail screens. */
function guildReport(
	rootButton: unknown = null,
	success: Record<string, unknown> = {},
	fail: Record<string, unknown> = {},
) {
	const json = {
		version: "1.0",
		name: "guild",
		variant: "1",
		postback_url: POSTBACK,
		root_node_id: 1,
		success_node_id: 3,
		fail_node_id: 4,
		nodes: {
			0: node(0, "Start over"),
			1: node(1, "What's wrong?", {children: [["Spam", 2]], button: rootButton}),
			2: node(2, "Which kind?", {
				button: {type: "submit", target: null},
				elements: [
					{
						name: "reasons",
						type: "checkbox",
						data: [
							["ads", "Ads"],
							["scam", "Scam"],
						],
						should_submit_data: true,
						skip_if_unlocalized: false,
						is_localized: true,
					},
				],
			}),
			3: node(3, "Thanks for reporting", success),
			4: node(4, "Report failed", fail),
		},
	};
	const menu = new ReportMenu(
		json as never,
		{info: {api: API}, headers: {}} as never,
		{
			guild: {id: "g1"},
		} as never,
	);
	menu.spawnMenu();
	return menu;
}

const menuText = () => document.querySelector(".reportMenu")!.textContent;
const button = (text: string) =>
	[...document.querySelectorAll<HTMLButtonElement>(".reportMenu button")].find(
		(b) => b.textContent === text,
	)!;
const after = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function pickScamAndSubmit() {
	button("Spam").click();
	document.querySelectorAll<HTMLElement>(".checkCard")[1].click();
	button(document.querySelector(".reportButtonDiv button:last-child")!.textContent!).click();
	await after(50);
}

it("the reasons picked on the last screen are sent", async () => {
	const sent = captureRequests(POSTBACK, () => new Response(null, {status: 204}));
	guildReport();

	await pickScamAndSubmit();

	expect(sent).toEqual([expect.objectContaining({elements: {reasons: ["scam"]}})]);
	expect(menuText()).toContain("Thanks for reporting");
});

const words = () => document.querySelector<HTMLTextAreaElement>(".reportWords textarea")!;
function type(text: string) {
	words().value = text;
	words().dispatchEvent(new Event("input", {bubbles: true}));
}
const press = (text: string) => {
	// The screen before stays in the page while it fades out: take the newest one's button.
	const screens = document.querySelectorAll(".reportElm");
	[...screens[screens.length - 1].querySelectorAll("button")]
		.find((b) => b.textContent === text)!
		.click();
};

it("what the reporter writes is sent with the report", async () => {
	const sent = captureRequests(POSTBACK, () => new Response(null, {status: 204}));
	guildReport();
	button("Spam").click();

	expect(words().maxLength).toBe(4000);
	expect(words().labels![0].textContent).toBe("Anything else we should know? (optional)");
	type("  They post links to pirated films.\nEvery day.  ");
	press("Submit");
	await after(50);

	expect(sent).toEqual([
		expect.objectContaining({description: "They post links to pirated films.\nEvery day."}),
	]);
});

it.each(["", " \n "])("a box left blank (%j) sends no description", async (text) => {
	const sent = captureRequests(POSTBACK, () => new Response(null, {status: 204}));
	guildReport();
	button("Spam").click();
	type(text);
	press("Submit");
	await after(50);

	expect(sent).toHaveLength(1);
	expect(sent[0]).not.toHaveProperty("description");
});

it("only the screen that sends the report asks for words", () => {
	guildReport();

	expect(words()).toBeNull();
});

it("Back and forth keeps what the reporter wrote", async () => {
	guildReport();
	button("Spam").click();
	type("Look at #general");
	press("Back");
	await after(600);
	press("Spam");

	expect(words().value).toBe("Look at #general");
});

it("a refused report can be gone back to and sent again, words and all", async () => {
	let status = 502;
	const sent = captureRequests(POSTBACK, () => new Response(null, {status}));
	guildReport(null, {}, {button: {type: "done", target: null}});
	button("Spam").click();
	type("Look at #general");
	press("Submit");
	await after(600);
	expect(menuText()).toContain("Report failed");

	press("Back");
	await after(600);
	expect(words().value).toBe("Look at #general");
	status = 204;
	press("Submit");
	await after(600);

	expect(sent).toHaveLength(2);
	expect(sent[1]).toEqual(sent[0]);
	expect(menuText()).toContain("Thanks for reporting");
});

it("Back from a failed automatic report leads to the choice that sent it", async () => {
	let status = 502;
	const sent = captureRequests(POSTBACK, () => new Response(null, {status}));
	const menu = guildReport(null, {}, {button: {type: "done", target: null}});
	const sender = menu.reportNodes[2];
	sender.isAutoSubmit = true;
	sender.buttonType = "done";
	button("Spam").click();
	await after(600);
	expect(menuText()).toContain("Report failed");

	// Not to the screen that sends by itself, which would send again unasked.
	press("Back");
	await after(600);
	expect(menuText()).toContain("What's wrong?");
	expect(sent).toHaveLength(1);

	status = 204;
	press("Spam");
	await after(600);
	expect(sent).toHaveLength(2);
	expect(sent[1]).toEqual(sent[0]);
	expect(menuText()).toContain("Which kind?");
});

it("Back does nothing while the report is being sent", async () => {
	let answer!: (response: Response) => void;
	captureRequests(POSTBACK, () => new Promise<Response>((done) => (answer = done)));
	guildReport(null, {}, {button: {type: "done", target: null}});
	button("Spam").click();
	type("Look at #general");
	press("Submit");
	await after(50);
	press("Back");
	answer(new Response(null, {status: 502}));
	await after(600);
	expect(menuText()).toContain("Report failed");

	press("Back");
	await after(600);
	expect(words().value).toBe("Look at #general");
});

it("words are left out of a report sent from a screen that doesn't show them", async () => {
	const sent = captureRequests(POSTBACK, () => new Response(null, {status: 204}));
	const menu = guildReport();
	button("Spam").click();
	type("Look at #general");
	press("Back");
	await after(600);
	await menu.submit();

	expect(sent).toHaveLength(1);
	expect(sent[0]).not.toHaveProperty("description");
});

it("a text selection that ends outside the menu doesn't close it", async () => {
	guildReport();
	button("Spam").click();
	const background = document.querySelector<HTMLElement>(".background")!;
	// The browser gives the click to what holds both ends of the drag.
	words().dispatchEvent(new PointerEvent("pointerdown", {bubbles: true}));
	background.dispatchEvent(new PointerEvent("pointerup", {bubbles: true}));
	background.click();
	await after(600);
	expect(document.querySelector(".reportMenu")).not.toBeNull();

	background.dispatchEvent(new PointerEvent("pointerdown", {bubbles: true}));
	background.click();
	await after(600);
	expect(document.querySelector(".reportMenu")).toBeNull();
});

it("a double tap on Submit sends one report", async () => {
	const sent = captureRequests(POSTBACK, async () => {
		await after(50);
		return new Response(null, {status: 204});
	});
	guildReport();
	button("Spam").click();
	const submit = document.querySelector<HTMLButtonElement>(".reportButtonDiv button:last-child")!;

	submit.click();
	submit.click();
	await after(120);

	expect(sent).toHaveLength(1);
});

it("a refusal that isn't JSON still shows the failure screen", async () => {
	captureRequests(POSTBACK, () => new Response("<html>bad gateway</html>", {status: 502}));
	guildReport();

	await pickScamAndSubmit();

	expect(menuText()).toContain("Report failed");
});

it("an unreachable instance shows the failure screen", async () => {
	vi.spyOn(globalThis, "fetch").mockRejectedValue(new TypeError("Failed to fetch"));
	guildReport();

	await pickScamAndSubmit();

	expect(menuText()).toContain("Report failed");
});

it("Escape closes the menu", async () => {
	guildReport();

	document.activeElement!.dispatchEvent(
		new KeyboardEvent("keydown", {key: "Escape", bubbles: true}),
	);
	await after(600);

	expect(document.querySelector(".reportMenu")).toBeNull();
});

it("Escape closes the menu from a later screen", async () => {
	guildReport();
	const choice = button("Spam");
	choice.focus();
	choice.click();
	await after(600); // the first screen, and the button that had focus, are gone

	document.activeElement!.dispatchEvent(
		new KeyboardEvent("keydown", {key: "Escape", bubbles: true}),
	);
	await after(600);

	expect(document.querySelector(".reportMenu")).toBeNull();
});

it("a Next button can lead to screen 0", () => {
	guildReport({type: "next", target: 0});

	document.querySelector<HTMLButtonElement>(".reportButtonDiv button:last-child")!.click();

	expect(menuText()).toContain("Start over");
});

it("a report missing what it's about shows the failure screen", async () => {
	const sent = captureRequests(POSTBACK, () => new Response(null, {status: 204}));
	const menu = guildReport();
	menu.infoMap.guild = undefined;

	await pickScamAndSubmit();

	expect(sent).toEqual([]);
	expect(menuText()).toContain("Report failed");
});

// The stock menus put these on their success screens.
it("a screen shows no raw type names for the parts this client doesn't draw", async () => {
	captureRequests(POSTBACK, () => new Response(null, {status: 204}));
	const types = ["success", "settings_upsells", "delete_message", "leave_guild", "deauthorize_app"];
	guildReport(null, {
		elements: types.map((type) => ({
			name: type,
			type,
			data: null,
			should_submit_data: false,
			skip_if_unlocalized: false,
			is_localized: true,
		})),
	});

	await pickScamAndSubmit();

	expect(menuText()).toContain("Thanks for reporting");
	expect(types.filter((type) => menuText()!.includes(type))).toEqual([]);
});

// The stock menu calls the line's heading `header`; the type we inherited says `title`.
it.each(["header", "title"])("a crisis text line shows, with its heading in `%s`", async (key) => {
	captureRequests(POSTBACK, () => new Response(null, {status: 204}));
	const line = {body: "Someone is there now.", sms: "741741", sms_body: "HOME & HELP"};
	guildReport(null, {
		elements: [
			{
				name: "self_harm_help",
				type: "text_line_resource",
				data: {is_localized: true, [key]: "Crisis Text Line", ...line},
				should_submit_data: false,
				skip_if_unlocalized: true,
				is_localized: true,
			},
		],
	});

	await pickScamAndSubmit();

	expect(menuText()).toContain("Crisis Text Line");
	expect(menuText()).toContain("Someone is there now.");
	const link = document.querySelector<HTMLAnchorElement>(".reportMenu a")!;
	expect(link.textContent).toBe("Text HOME & HELP to 741741");
	expect(link.href).toBe("sms:741741?body=HOME%20%26%20HELP");
});

it("a finished report's Done button closes the menu", async () => {
	captureRequests(POSTBACK, () => new Response(null, {status: 204}));
	guildReport(null, {button: {type: "done", target: null}});
	await pickScamAndSubmit();
	expect(menuText()).toContain("Thanks for reporting");

	expect(button("Done")).toBeDefined();
	button("Done").click();
	await after(600);

	expect(document.querySelector(".reportMenu")).toBeNull();
});

it("an instance with no reporting route says so in words", async () => {
	captureRequests(API + "/reporting/menu/guild", () =>
		Response.json({message: "404: Not Found", code: 0}, {status: 404}),
	);

	const menu = await ReportMenu.makeReport("guild", {info: {api: API}, headers: {}} as never);

	expect(document.body.textContent).toContain("This instance doesn't take this kind of report");
	expect(menu).toBeUndefined();
});

it("a refused report-menu GET says why and returns undefined", async () => {
	captureRequests(API + "/reporting/menu/guild", () =>
		Response.json({message: "boom"}, {status: 403}),
	);

	const menu = await ReportMenu.makeReport("guild", {info: {api: API}, headers: {}} as never);

	expect(document.body.textContent).toContain(I18n.requestFailed("boom"));
	expect(menu).toBeUndefined();
});

it("an offline report-menu GET says the network failed with no unhandled rejection", async () => {
	const unhandled = vi.fn();
	window.addEventListener("unhandledrejection", unhandled);
	onTestFinished(() => window.removeEventListener("unhandledrejection", unhandled));
	captureRequests(API + "/reporting/menu/guild", () => Promise.reject(new TypeError("offline")));

	const menu = await ReportMenu.makeReport("guild", {info: {api: API}, headers: {}} as never);

	expect(document.body.textContent).toContain(I18n.requestFailed("offline"));
	expect(menu).toBeUndefined();
	expect(unhandled).not.toHaveBeenCalled();
});

it("a report-menu 200 that isn't JSON says why and returns undefined", async () => {
	captureRequests(API + "/reporting/menu/guild", () => new Response("<html>"));

	const menu = await ReportMenu.makeReport("guild", {info: {api: API}, headers: {}} as never);

	expect(document.body.textContent).toContain(I18n.requestFailed("HTTP 200"));
	expect(menu).toBeUndefined();
});

it("a report-menu 200 of the wrong shape says why and returns undefined", async () => {
	captureRequests(API + "/reporting/menu/guild", () => Response.json({version: "2.0"}));

	const menu = await ReportMenu.makeReport("guild", {info: {api: API}, headers: {}} as never);

	expect(document.body.textContent).toContain(I18n.requestFailed("HTTP 200"));
	expect(menu).toBeUndefined();
});

it("a report-menu 200 whose node children isn't an array says why and returns undefined", async () => {
	captureRequests(API + "/reporting/menu/guild", () =>
		Response.json({
			version: "1.0",
			name: "guild",
			variant: "1",
			postback_url: POSTBACK,
			root_node_id: 1,
			success_node_id: 1,
			fail_node_id: 1,
			nodes: {1: node(1, "x", {children: "nope"})},
		}),
	);

	const menu = await ReportMenu.makeReport("guild", {info: {api: API}, headers: {}} as never);

	expect(document.body.textContent).toContain(I18n.requestFailed("HTTP 200"));
	expect(menu).toBeUndefined();
});

it("a report-menu 200 whose node child entry isn't a tuple says why and returns undefined", async () => {
	captureRequests(API + "/reporting/menu/guild", () =>
		Response.json({
			version: "1.0",
			name: "guild",
			variant: "1",
			postback_url: POSTBACK,
			root_node_id: 1,
			success_node_id: 1,
			fail_node_id: 1,
			nodes: {1: node(1, "x", {children: [1]})},
		}),
	);

	const menu = await ReportMenu.makeReport("guild", {info: {api: API}, headers: {}} as never);

	expect(document.body.textContent).toContain(I18n.requestFailed("HTTP 200"));
	expect(menu).toBeUndefined();
});

it("a report-menu 200 whose node child entry is an empty array says why and returns undefined", async () => {
	captureRequests(API + "/reporting/menu/guild", () =>
		Response.json({
			version: "1.0",
			name: "guild",
			variant: "1",
			postback_url: POSTBACK,
			root_node_id: 1,
			success_node_id: 1,
			fail_node_id: 1,
			nodes: {1: node(1, "x", {children: [[]]})},
		}),
	);

	const menu = await ReportMenu.makeReport("guild", {info: {api: API}, headers: {}} as never);

	expect(document.body.textContent).toContain(I18n.requestFailed("HTTP 200"));
	expect(menu).toBeUndefined();
});

it("a report-menu 200 whose node child entry is missing its target id says why and returns undefined", async () => {
	captureRequests(API + "/reporting/menu/guild", () =>
		Response.json({
			version: "1.0",
			name: "guild",
			variant: "1",
			postback_url: POSTBACK,
			root_node_id: 1,
			success_node_id: 1,
			fail_node_id: 1,
			nodes: {1: node(1, "x", {children: [["x"]]})},
		}),
	);

	const menu = await ReportMenu.makeReport("guild", {info: {api: API}, headers: {}} as never);

	expect(document.body.textContent).toContain(I18n.requestFailed("HTTP 200"));
	expect(menu).toBeUndefined();
});

it("a report-menu 200 whose node element is null says why and returns undefined", async () => {
	captureRequests(API + "/reporting/menu/guild", () =>
		Response.json({
			version: "1.0",
			name: "guild",
			variant: "1",
			postback_url: POSTBACK,
			root_node_id: 1,
			success_node_id: 1,
			fail_node_id: 1,
			nodes: {1: node(1, "x", {elements: [null]})},
		}),
	);

	const menu = await ReportMenu.makeReport("guild", {info: {api: API}, headers: {}} as never);

	expect(document.body.textContent).toContain(I18n.requestFailed("HTTP 200"));
	expect(menu).toBeUndefined();
});

it("an accepted report-menu GET returns a ReportMenu (the control)", async () => {
	captureRequests(API + "/reporting/menu/guild", () =>
		Response.json({
			version: "1.0",
			name: "guild",
			variant: "1",
			postback_url: POSTBACK,
			root_node_id: 1,
			success_node_id: 1,
			fail_node_id: 1,
			nodes: {1: node(1, "Root")},
		}),
	);

	const menu = await ReportMenu.makeReport("guild", {info: {api: API}, headers: {}} as never);

	expect(menu).toBeInstanceOf(ReportMenu);
	expect(document.body.textContent?.trim()).toBe("");
});

const escape = () =>
	document.activeElement!.dispatchEvent(
		new KeyboardEvent("keydown", {key: "Escape", bubbles: true}),
	);
const clickOutside = () =>
	document.querySelector(".reportMenu")!.parentElement!.dispatchEvent(new MouseEvent("click"));
const question = () => document.querySelector<HTMLElement>(".background[role=dialog]");
const answer = (text: string) =>
	[...question()!.querySelectorAll("button")].find((b) => b.textContent === text)!.click();

it.each([
	["Escape", escape],
	["a click outside", clickOutside],
])("%s asks before dropping what the reporter wrote", async (_, leave) => {
	guildReport();
	button("Spam").click();
	type("Look at #general");
	words().focus();

	leave();
	await after(600);
	expect(document.querySelector(".reportMenu")).not.toBeNull();
	expect(question()?.getAttribute("aria-label")).toBe("Discard what you wrote?");
	// So that a stray Enter keeps the words.
	expect(document.activeElement!.textContent).toBe("Keep writing");

	answer("Keep writing");
	await after(600);
	expect(question()).toBeNull();
	expect(words().value).toBe("Look at #general");
	expect(document.activeElement).toBe(words());

	leave();
	answer("Discard");
	await after(600);
	expect(question()).toBeNull();
	expect(document.querySelector(".reportMenu")).toBeNull();
});

it("Escape on the question keeps the report", async () => {
	guildReport();
	button("Spam").click();
	type("Look at #general");

	escape();
	expect(question()).not.toBeNull();
	escape();
	await after(600);

	expect(question()).toBeNull();
	expect(words().value).toBe("Look at #general");
});

it("a report with only spaces written closes at once", async () => {
	guildReport();
	button("Spam").click();
	type("  \n");

	escape();
	await after(600);

	expect(question()).toBeNull();
	expect(document.querySelector(".reportMenu")).toBeNull();
});

it("Cancel asks too, for words written on another screen", async () => {
	guildReport({type: "cancel", target: null});
	button("Spam").click();
	type("Look at #general");
	press("Back");
	await after(600);

	press("Cancel");
	await after(600);

	expect(question()).not.toBeNull();
	expect(document.querySelector(".reportMenu")).not.toBeNull();
});

it("Done asks when the report with the words failed, not when they were sent", async () => {
	let status = 500;
	captureRequests(POSTBACK, () => new Response(null, {status}));
	const done = {button: {type: "done", target: null}};
	guildReport(null, done, done);
	button("Spam").click();
	type("Look at #general");
	press("Submit");
	await vi.waitFor(() => expect(menuText()).toContain("Report failed"));
	press("Done");
	expect(question()).not.toBeNull();
	answer("Keep writing");
	await after(600);

	press("Back");
	await after(600);
	status = 204;
	press("Submit");
	await vi.waitFor(() => expect(menuText()).toContain("Thanks for reporting"));
	press("Done");
	await after(600);

	expect(question()).toBeNull();
	expect(document.querySelector(".reportMenu")).toBeNull();
});

it("leaving while the words are being sent waits for the answer", async () => {
	let respond!: (res: Response) => void;
	captureRequests(POSTBACK, () => new Promise<Response>((r) => (respond = r)));
	guildReport(null, {}, {button: {type: "done", target: null}});
	button("Spam").click();
	type("Look at #general");
	press("Submit");
	await vi.waitFor(() => expect(respond).toBeDefined());

	escape();
	await after(600);
	expect(question()).toBeNull();
	expect(document.querySelector(".reportMenu")).not.toBeNull();

	respond(new Response(null, {status: 500}));
	await vi.waitFor(() => expect(menuText()).toContain("Report failed"));
	escape();
	expect(question()).not.toBeNull();
});

it("the question isn't asked twice", async () => {
	guildReport();
	button("Spam").click();
	type("Look at #general");
	const outside = document.querySelector<HTMLElement>(".reportMenu")!.parentElement!;

	escape();
	// Shift+Tab can take the focus back to the report under the question.
	outside.focus();
	escape();
	expect(document.querySelectorAll(".background[role=dialog]")).toHaveLength(1);

	answer("Keep writing");
	await after(600);
	escape();
	expect(question()).not.toBeNull();
});
