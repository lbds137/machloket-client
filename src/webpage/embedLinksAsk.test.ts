import {afterEach, beforeEach, describe, expect, it, onTestFinished, vi} from "vitest";
import {dmMessage} from "./test/interactionFixture";

// The app's modules import each other in cycles that evaluate correctly only in the entry's
// order (index.ts imports localuser first); the fixture loads localuser first.
const {Embed} = await import("./embed");
const {Components} = await import("./interactions/compontents");
const {MarkDown} = await import("./markdown");

type Args = ConstructorParameters<typeof Embed>;

const TRUSTED = "trusted.example";
const owner = {
	channel: {guild: {localuser: {refreshIfNeeded: vi.fn(async (url: string) => url)}}},
};

function draw(json: object) {
	const html = new Embed(json as unknown as Args[0], owner as unknown as Args[1]).generateHTML();
	document.body.append(html);
	return html;
}

const tap = (el: Element) =>
	el.dispatchEvent(new MouseEvent("click", {button: 0, bubbles: true, cancelable: true}));

/** The sender chose these words, so even a trusted host asks first and names where it goes. */
function expectAsks(el: Element | null | undefined) {
	expect(el).toBeTruthy();
	const opened = vi.spyOn(window, "open").mockReturnValue(null);
	expect(el!.getAttribute("href")).toBeNull();
	tap(el!);
	const dialog = document.querySelector(".background");
	expect(dialog).not.toBeNull();
	expect(dialog?.textContent).toContain(TRUSTED);
	expect(opened).not.toHaveBeenCalled();
}

beforeEach(() => MarkDown.trustedDomains.add(TRUSTED));
afterEach(() => {
	MarkDown.trustedDomains.delete(TRUSTED);
	document.querySelectorAll(".background, .embed, table").forEach((e) => e.remove());
	vi.restoreAllMocks();
});

describe("words an embed's sender chose over a link ask before opening", () => {
	it("a rich embed's author name", () => {
		const html = draw({
			type: "rich",
			author: {name: "Official support", url: `https://${TRUSTED}/a`},
		});
		expectAsks([...html.querySelectorAll("a")].find((a) => a.textContent === "Official support"));
	});

	it("a rich embed's title", () => {
		const html = draw({type: "rich", title: "Claim your prize", url: `https://${TRUSTED}/t`});
		expectAsks(html.querySelector(".embedtitle"));
	});

	it("a link embed's title", () => {
		const html = draw({
			type: "link",
			title: "Your bank",
			url: `https://${TRUSTED}/l`,
			provider: {name: "p"},
		});
		expectAsks(html.querySelector(".embedtitle"));
	});

	it("an article embed's title", () => {
		const html = draw({
			type: "article",
			title: "Breaking news",
			url: `https://${TRUSTED}/n`,
			provider: {name: "p"},
		});
		expectAsks(html.querySelector(".embedtitle"));
	});

	it("while an article embed with no title shows its own address and opens in one tap", () => {
		const url = `https://${TRUSTED}/n`;
		const html = draw({type: "article", url, provider: {name: "p"}});
		const a = html.querySelector(".embedtitle");

		expect(a?.textContent).toBe(url);
		expect(a?.getAttribute("href")).toBe(url);
	});
});

describe("a link button asks before opening", () => {
	it("names its real host, even when that host is trusted", () => {
		const {message} = dmMessage();
		const [button] = new Components(
			// A link button (style 5) carries a url and no custom_id; the local type requires one.
			[{type: 2, style: 5, label: "Verify account", url: `https://${TRUSTED}/v`}] as never,
			message,
		).components as unknown as [{getHTML: () => HTMLElement}];
		const el = button.getHTML();
		document.body.append(el);
		onTestFinished(() => el.remove());

		expectAsks(el);
	});
});
