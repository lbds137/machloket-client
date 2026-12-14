import {describe, expect, it, vi} from "vitest";
import {captureRequests} from "../test/setup";
import {API, dmMessage, messageIn} from "../test/interactionFixture";

// The app's modules import each other in cycles that evaluate correctly only in the entry's
// order (index.ts imports localuser first); the fixture loads localuser first.
const {Components} = await import("./compontents");
const {Command} = await import("./commands.js");

describe("component and command interactions in a DM", () => {
	it("a button click sends no guild_id", async () => {
		const sent = captureRequests(API + "/interactions");
		const {message} = dmMessage();
		const button = new Components([{type: 2, style: 1, custom_id: "go", label: "Go"}], message)
			.components[0] as unknown as {clickEvent: () => Promise<void>};

		await button.clickEvent();

		expect(sent).toHaveLength(1);
		expect(sent[0]).not.toHaveProperty("guild_id");
		expect(sent[0]).toMatchObject({
			type: 3,
			channel_id: "200",
			application_id: "300",
			message_id: "500",
			session_id: "session-1",
			data: {component_type: 2, custom_id: "go"},
		});
	});

	it("a select submit sends no guild_id", async () => {
		const sent = captureRequests(API + "/interactions");
		const {message} = dmMessage();
		const select = new Components(
			[
				{
					type: 3,
					custom_id: "pick",
					options: [
						{label: "Large", value: "l", default: true},
						{label: "Small", value: "s"},
					],
				},
			],
			message,
		).components[0] as unknown as {submit: (values: string[]) => Promise<void>};

		await select.submit(["l"]);

		expect(sent).toHaveLength(1);
		expect(sent[0]).not.toHaveProperty("guild_id");
		expect(sent[0]).toMatchObject({
			type: 3,
			channel_id: "200",
			application_id: "300",
			message_id: "500",
			data: {component_type: 3, custom_id: "pick", values: ["l"]},
		});
	});

	it("a button click in a guild still sends the guild's id", async () => {
		const sent = captureRequests(API + "/interactions");
		const {message} = messageIn("1553128655016763450");
		const button = new Components([{type: 2, style: 1, custom_id: "go", label: "Go"}], message)
			.components[0] as unknown as {clickEvent: () => Promise<void>};

		await button.clickEvent();

		expect(sent).toHaveLength(1);
		expect(sent[0]).toMatchObject({
			guild_id: "1553128655016763450",
			type: 3,
			channel_id: "200",
		});
	});

	it("a slash command sends no guild_id", async () => {
		const sent = captureRequests(API + "/interactions");
		const {localuser, channel} = dmMessage();
		const command = new Command(
			{
				id: "900",
				type: 1,
				application_id: "300",
				name: "ask",
				description: "",
				dm_permission: true,
				nsfw: false,
				global_popularity_rank: 0,
				handler: 1,
				version: "1",
				options: [{type: 3, name: "msg", description: "", required: true}],
			},
			localuser,
		);
		command.state.set(channel as never, [{option: command.options[0], state: "hi"}]);

		await command.submit(document.createElement("div"), channel as never);

		expect(sent).toHaveLength(1);
		expect(sent[0]).not.toHaveProperty("guild_id");
		expect(sent[0]).toMatchObject({
			type: 2,
			channel_id: "200",
			application_id: "300",
		});
	});

	it("a refused slash command names the field the validator rejected", async () => {
		// The body as a real server answers an extra field on this route.
		captureRequests(API + "/interactions", () =>
			Response.json(
				{
					code: 50035,
					message: "Invalid Form Body",
					errors: {
						"": {
							_errors: [
								{message: "must NOT have additional properties", code: "additionalProperties"},
							],
						},
					},
					_ajvErrors: [
						{
							instancePath: "",
							schemaPath: "#/additionalProperties",
							keyword: "additionalProperties",
							params: {additionalProperty: "not_a_field"},
							message: "must NOT have additional properties",
						},
					],
					request: "POST /api/v9/interactions",
				},
				{status: 400},
			),
		);
		const {localuser, channel} = dmMessage();
		const command = new Command(
			{
				id: "900",
				type: 1,
				application_id: "300",
				name: "ask",
				description: "",
				dm_permission: true,
				nsfw: false,
				global_popularity_rank: 0,
				handler: 1,
				version: "1",
				options: [{type: 3, name: "msg", description: "", required: true}],
			},
			localuser,
		);
		command.state.set(channel as never, [{option: command.options[0], state: "hi"}]);
		const box = document.createElement("div");
		const html = box.appendChild(document.createElement("div"));

		expect(await command.submit(html, channel as never)).toBe(false);

		const {I18n} = await import("../i18n");
		await I18n.done;
		expect(box.querySelector(".commandError")?.textContent).toBe(
			I18n.requestFailed("Invalid Form Body (not_a_field)"),
		);
	});
});

describe("a reply in a DM", () => {
	it("sends no '@me' guild_id in its message_reference", async () => {
		const {Channel} = await import("../channel");
		const {message, channel} = dmMessage();
		const bodies: unknown[] = [];
		class FakeXHR {
			upload = {onprogress: null};
			responseType = "";
			status = 200;
			response = {};
			onload: (() => void) | null = null;
			onerror: (() => void) | null = null;
			open() {}
			setRequestHeader() {}
			send(body: string) {
				bodies.push(JSON.parse(body));
				queueMicrotask(() => this.onload?.());
			}
		}
		vi.stubGlobal("XMLHttpRequest", FakeXHR);
		try {
			const sender = Object.assign({makeFakeMessage: async () => undefined}, channel);
			await Channel.prototype.sendMessage.call(sender as never, "hi", {
				replyingto: message,
			});
		} finally {
			vi.unstubAllGlobals();
		}
		expect(bodies).toHaveLength(1);
		const ref = (bodies[0] as {message_reference: Record<string, unknown>}).message_reference;
		expect(ref).toMatchObject({channel_id: "200", message_id: "500"});
		expect(ref).not.toHaveProperty("guild_id", "@me");
	});
});
