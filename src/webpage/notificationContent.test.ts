import {afterEach, describe, expect, it, vi} from "vitest";
// The fixture loads localuser first: the app's modules evaluate correctly only in that order.
import {dmMessage} from "./test/interactionFixture";

const {NotificationHandler} = await import("./notificationHandler");
const {MarkDown} = await import("./markdown");
const {I18n} = await import("./i18n");
await I18n.done;

const PROXY = "https://media.example/";
const media = (name: string) => ({
	url: `https://origin.example/${name}`,
	proxy_url: PROXY + name,
	content_type: "image/png",
});
const words = {type: 10, content: "words"};
const gallery = {type: 12, items: [{media: media("a.png")}]};
const attachment = (filename: string) => ({...media(filename), id: filename, filename, size: 1});

/** The notification of a real message holding `json`. */
async function notified(json: {
	content?: string;
	attachments?: object[];
	embeds?: object[];
	components?: object[];
	forward?: {
		content?: string;
		attachments?: object[];
		embeds?: object[];
		components?: object[];
	};
}) {
	const shown = vi.spyOn(NotificationHandler, "show").mockResolvedValue(undefined);
	const {message, channel} = dmMessage();
	Object.assign(channel, {
		name: "general",
		notititle: () => "#general",
		infinite: {snapBottom: () => () => {}},
	});
	Object.assign(message, {
		attachments: [],
		embeds: [],
		stickers: [],
		reactions: [],
		content: new MarkDown("", channel as never),
		author: {getpfpsrc: () => "/icon.png"},
	});
	const {forward, content = "", attachments = [], embeds = [], components} = json;
	message.giveData({
		author: {},
		content,
		attachments,
		embeds,
		components,
		message_snapshots: forward && [{message: forward}],
	} as never);
	await NotificationHandler.sendMessageNotification(message);
	return shown.mock.lastCall![1] as NotificationOptions & {image?: string};
}

afterEach(() => vi.restoreAllMocks());

describe("what a notification says and shows", () => {
	it("a bot message's panel gives its text, one line per block, and its picture", async () => {
		const panel = {type: 17, components: [{type: 10, content: "# Title"}, words, gallery]};
		const {body, image} = await notified({components: [panel]});
		expect(body).toBe("Title\nwords");
		expect(image).toBe(PROXY + "a.png");
	});

	it("a forwarded bot message gives its panel's text and picture too", async () => {
		const {body, image} = await notified({forward: {components: [words, gallery]}});
		expect(body).toBe("words");
		expect(image).toBe(PROXY + "a.png");
	});

	it("a forwarded message gives the text that was forwarded", async () => {
		const forward = {content: "the forwarded words"};
		expect((await notified({forward})).body).toBe("the forwarded words");
	});

	it("a forwarded embed gives its title", async () => {
		const forward = {embeds: [{type: "rich", title: "A link's title"}]};
		expect((await notified({forward})).body).toBe("A link's title");
	});

	it("the message's own text comes before its components' text", async () => {
		expect((await notified({content: "own", components: [words]})).body).toBe("own");
	});

	it("a section gives its text and its thumbnail", async () => {
		const accessory = {type: 11, media: media("t.png")};
		const {body, image} = await notified({components: [{type: 9, components: [words], accessory}]});
		expect(body).toBe("words");
		expect(image).toBe(PROXY + "t.png");
	});

	for (const [what, json] of [
		["bot picture", {components: [gallery]}],
		["bot file", {components: [{type: 13, file: media("b.png"), name: "b.png", size: 1}]}],
		["picture", {attachments: [attachment("c.png")]}],
		["forwarded picture", {forward: {attachments: [attachment("c.png")]}}],
	] as const) {
		it(`a ${what} with no text says an attachment was sent`, async () => {
			expect((await notified(json as never)).body).toBe(I18n.message.attached());
		});
	}

	it("a forwarded picture shows in the notification", async () => {
		const {image} = await notified({forward: {attachments: [attachment("c.png")]}});
		expect(image).toBe(PROXY + "c.png");
	});

	it("a message that holds nothing to preview still says it's blank", async () => {
		const button = {type: 2, style: 1, label: "Vote", custom_id: "vote"};
		const {body} = await notified({components: [{type: 1, components: [button]}]});
		expect(body).toBe(I18n.blankMessage());
	});

	it("a covered panel gives neither its words nor its picture", async () => {
		const panel = {type: 17, spoiler: true, components: [words, gallery]};
		const {body, image} = await notified({components: [panel]});
		expect(body).toBe(I18n.spoiler());
		expect(image).toBeUndefined();
	});

	for (const [what, json] of [
		["attachment", {attachments: [attachment("SPOILER_c.png")]}],
		[
			"gallery picture",
			{components: [{type: 12, items: [{media: media("a.png"), spoiler: true}]}]},
		],
		[
			"thumbnail",
			{
				components: [
					{
						type: 9,
						components: [words],
						accessory: {type: 11, spoiler: true, media: media("t.png")},
					},
				],
			},
		],
	] as const) {
		it(`a covered ${what} stays out of the notification`, async () => {
			expect((await notified({content: "hi", ...json} as never)).image).toBeUndefined();
		});
	}

	it("shows the first picture that isn't covered", async () => {
		const items = [{media: media("hidden.png"), spoiler: true}, {media: media("open.png")}];
		expect((await notified({components: [{type: 12, items}]})).image).toBe(PROXY + "open.png");
	});

	it("never fetches a bot's picture from the address the bot gave", async () => {
		const {url, content_type} = media("a.png");
		const {body, image} = await notified({
			components: [{type: 12, items: [{media: {url, content_type}}]}],
		});
		expect(body).toBe(I18n.message.attached());
		expect(image).toBeUndefined();
	});

	for (const [where, json] of [
		["a message", {content: "it was ||the butler||"}],
		["a panel", {components: [{type: 10, content: "it was ||the butler||"}]}],
		["an embed's title", {embeds: [{type: "rich", title: "it was ||the butler||"}]}],
		["the title of an embed with no type", {embeds: [{title: "it was ||the butler||"}]}],
	] as const) {
		it(`words behind a spoiler in ${where} stay hidden`, async () => {
			expect((await notified(json as never)).body).toBe(`it was ${I18n.spoiler()}`);
		});
	}

	it("a stray spoiler bar in one block doesn't uncover the next block", async () => {
		const blocks = ["Hide things with ||", "||the butler||"];
		const {body} = await notified({components: blocks.map((content) => ({type: 10, content}))});
		expect(body).toBe(`Hide things with ||\n${I18n.spoiler()}`);
	});

	for (const [what, content, body] of [
		["lines", "one\ntwo", "one\ntwo"],
		["list items", "Options:\n- a\n- b", "Options:\na\nb"],
		["a code block and the line after it", "```\ncode\n```\nwords", "code\nwords"],
		["quoted lines", "> one\n> two\nwords", "one\ntwo\nwords"],
		["headings", "# One\n## Two\n### Three\nwords", "One\nTwo\nThree\nwords"],
		["small print lines", "-# one\n-# two\nwords", "one\ntwo\nwords"],
	]) {
		it(`keeps ${what} apart`, async () => {
			expect((await notified({content})).body).toBe(body);
		});
	}

	it("an attachment with a broken name or type still notifies", async () => {
		const nameless = {...attachment("c.png"), filename: undefined};
		expect((await notified({attachments: [nameless]})).image).toBe(PROXY + "c.png");
		const typeless = {...attachment("c.png"), content_type: 5};
		const forward = {attachments: [typeless]};
		expect((await notified({forward})).body).toBe(I18n.message.attached());
	});
});
