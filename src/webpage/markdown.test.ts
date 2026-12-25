import {describe, expect, it, vi} from "vitest";
import type {Channel} from "./channel";
import type {Guild} from "./guild";
import type {Localuser} from "./localuser";

// The app's modules import each other in cycles that evaluate correctly only in the entry's
// order (index.ts imports localuser first).
const {Localuser: LocaluserRuntime} = await import("./localuser");
const {Guild: GuildRuntime} = await import("./guild");
const {MarkDown, asSeen} = await import("./markdown");
const {I18n} = await import("./i18n");
const {drain} = await import("./test/setup");
await I18n.done;

/** The composer's view of a draft: keep mode renders the markers so the box text round-trips. */
const kept = (txt: string) => new MarkDown(txt, undefined, {keep: true}).makeHTML().textContent;

describe("bullet lists in the composer (keep mode)", () => {
	it("keep the inline markers inside a bullet line", () => {
		// A bullet line lost its ** in the box, so what was sent changed under the user.
		expect(kept("- **hi** there")).toBe("- **hi** there");
		expect(kept("* _a_ `b`")).toBe("* _a_ `b`");
	});

	it("still render the formatting in a sent message", () => {
		const html = new MarkDown("- **hi** there", undefined).makeHTML();
		expect(html.querySelector("li b, li strong")?.textContent).toBe("hi");
	});
});

describe("triple-backtick code", () => {
	const code = (txt: string) =>
		new MarkDown(txt, undefined).makeHTML().querySelector("pre")?.textContent;
	it("a single line keeps all its words (the language tag needs a newline)", () => {
		expect(code("```hello```")).toBe("hello");
		expect(code("```hello world```")).toBe("hello world");
	});
	it("a language tag on its own line is still dropped", () => {
		expect(code("```js\nlet a = 1;```")).toBe("let a = 1;");
	});
	it("the composer keeps the source as typed", () => {
		expect(kept("```hello world```")).toBe("```hello world```");
		expect(kept("```js\nlet a```")).toBe("```js\nlet a```");
	});
	it("the composer keeps the line break typed after a block", () => {
		expect(kept("```a```\nnext")).toBe("```a```\nnext");
	});
	it("a sent message still starts the next line right under the block", () => {
		const html = new MarkDown("```a```\nnext", undefined).makeHTML();
		const after = html.querySelector("pre")?.nextSibling;
		expect(after?.textContent).toBe("next");
	});
});

describe("MarkDown.relTime", () => {
	const DAY = 86_400_000;
	const fmt = () => new Intl.RelativeTimeFormat(I18n.locale, {style: "short"});

	it("labels by days up to a year, then years", () => {
		expect(MarkDown.relTime(new Date(Date.now() - 29 * DAY))).toBe(fmt().format(-29, "day"));
		expect(MarkDown.relTime(new Date(Date.now() - 60 * DAY))).toBe(fmt().format(-2, "month"));
		expect(MarkDown.relTime(new Date(Date.now() - 400 * DAY))).toBe(fmt().format(-1, "year"));
	});

	it("labels sub-second offsets as now", () => {
		expect(MarkDown.relTime(new Date(Date.now() + 200))).toBe(
			new Intl.RelativeTimeFormat(I18n.locale, {numeric: "auto"}).format(0, "second"),
		);
	});

	it("keeps a rendered <t:X:R> timestamp current", () => {
		vi.useFakeTimers();
		const host = document.createElement("div");
		document.body.append(host);
		try {
			const unix = Math.floor(Date.now() / 1000) - 50;
			host.append(new MarkDown(`<t:${unix}:R>`, undefined).makeHTML());
			vi.advanceTimersByTime(15_000);
			expect(host.querySelector(".markdown-timestamp")?.textContent).toBe(
				MarkDown.relTime(new Date(Date.now() - 65_000)),
			);
		} finally {
			host.remove();
			vi.useRealTimers();
		}
	});

	it("schedules the next label change inside setTimeout's range, at the right edge", () => {
		const timeout = vi.spyOn(globalThis, "setTimeout");
		const delay = () => timeout.mock.calls.at(-1)![1] as number;
		try {
			for (const date of [new Date(Date.now() - 30 * DAY), new Date(Date.now() + 30 * DAY)]) {
				MarkDown.relTime(date, () => {});
				expect(delay()).toBeGreaterThanOrEqual(1000);
				expect(delay()).toBeLessThanOrEqual(2 ** 31 - 1);
			}
			// 5m20s ago reads "5 min. ago" until 6m, 40s on; 5m20s ahead reads "in 5 min."
			// until under 5m, 20s on.
			MarkDown.relTime(new Date(Date.now() - 320_000), () => {});
			expect(Math.abs(delay() - 40_000)).toBeLessThan(200);
			MarkDown.relTime(new Date(Date.now() + 320_000), () => {});
			expect(Math.abs(delay() - 20_000)).toBeLessThan(200);
		} finally {
			timeout.mockRestore();
		}
	});

	it("turns 30 days into a month, and re-labels a past time as a year at 365 days, not later", () => {
		expect(MarkDown.relTime(new Date(Date.now() - 30 * DAY))).toBe(fmt().format(-1, "month"));
		const timeout = vi.spyOn(globalThis, "setTimeout");
		try {
			// 362 days ago reads "12 mo. ago"; the next whole month would be day 390.
			MarkDown.relTime(new Date(Date.now() - 362 * DAY), () => {});
			const delay = timeout.mock.calls.at(-1)![1] as number;
			expect(Math.abs(delay - 3 * DAY)).toBeLessThan(200);
		} finally {
			timeout.mockRestore();
		}
	});
});

describe("a link url that doesn't parse", () => {
	it("leaves the element inert instead of throwing", () => {
		const a = document.createElement("a");
		expect(() => MarkDown.safeLink(a, "not a url")).not.toThrow();
		expect(a.getAttribute("href")).toBeNull();
		expect(a.onclick).toBeNull();
		expect(a.onauxclick).toBeNull();
	});

	it("doesn't stop a bot's rich embed from rendering", async () => {
		const {Embed} = await import("./embed");
		type Args = ConstructorParameters<typeof Embed>;
		const embed = new Embed(
			{type: "rich", author: {name: "bot", url: "not a url"}} as Args[0],
			{} as Args[1],
		);
		const html = embed.generateHTML();
		expect(html.querySelector(".username")?.textContent).toBe("bot");
	});
});

describe("parsing hostile or nested input", () => {
	const render = (txt: string) => new MarkDown(txt, undefined).makeHTML();

	it("still reads masked links and timestamps", () => {
		const link = render("see [docs](https://example.com/a) after").querySelector("a");
		expect(link?.textContent).toBe("docs");
		expect(link?.title).toContain("https://example.com/a");
		expect(render("[x](<https://example.com/b>)").querySelector("a")?.textContent).toBe("x");
		expect(render("[no] (https://example.com/c)").querySelector("a")?.textContent).not.toBe("no");
		const time = render("at <t:0:d> ok").textContent ?? "";
		expect(time).not.toContain("<t:");
		expect(time.endsWith(" ok")).toBe(true);
		expect(render("<t:12345678901234567:d>").textContent).toBe("<t:12345678901234567:d>");
		// The longest valid timestamp still fits the bounded look-ahead.
		expect(render("<t:0000000000000001:R>").textContent).not.toContain("<t:");
	});

	it.each([
		["[", "[".repeat(8000)],
		["<:", "<:".repeat(4000)],
		["<t:", "<t:".repeat(2666)],
	])(
		"renders a run of unmatched %s within 3x of plain text of the same length",
		(token, txt) => {
			// Plain text is the baseline because render's own cost grows with length on any input;
			// a per-token re-scan to the end of the message multiplies on top of it. Measured on the
			// Deck: the old char-by-char scans give "<t:" 4.4x, "<:" 6.4x, "[" 8.6x; a correct parser
			// stayed under 1.4x quiet and 1.9x with every core busy (10 trials each; memory pressure
			// not measured), so 3 splits the two. Each token runs in its own test with balanced
			// alternating pairs (plain-first then run-first) capped by a wall-clock budget after the
			// first pair so a heavily loaded runner still finishes and judges on the ratio, not timeout.
			const ms = (t: string) => {
				const t0 = performance.now();
				render(t);
				return performance.now() - t0;
			};
			render("[a](https://example.com) <:x:12345678901> <t:1>"); // warm up
			const plainTxt = "a".repeat(txt.length);
			let plain = Infinity;
			let run = Infinity;
			const started = performance.now();
			for (let pair = 0; pair < 3; pair++) {
				if (pair > 0 && performance.now() - started >= 4000) break;
				plain = Math.min(plain, ms(plainTxt));
				run = Math.min(run, ms(txt));
				run = Math.min(run, ms(txt));
				plain = Math.min(plain, ms(plainTxt));
			}
			// Guards a zero reading on a coarse timer; plain takes ~27 ms at this length.
			expect(run / Math.max(plain, 2), JSON.stringify(token)).toBeLessThan(3);
		},
		30000,
	);

	it("renders a :word: before the emoji list has loaded", () => {
		const emoji = MarkDown.emoji!;
		const loaded = emoji.emojis;
		const cached = MarkDown._emojiMap;
		emoji.emojis = undefined as unknown as typeof loaded;
		MarkDown._emojiMap = null;
		try {
			expect(render("hi :smile: and <t:0:d>").textContent).toContain(":smile:");
		} finally {
			emoji.emojis = loaded;
			MarkDown._emojiMap = cached;
		}
	});

	it("shows a quote or heading line whose content fails to render as its text, not nothing", () => {
		const original = MarkDown.prototype.markdown;
		const spy = vi.spyOn(MarkDown.prototype, "markdown").mockImplementation(function (
			this: InstanceType<typeof MarkDown>,
			txt,
			opts,
		) {
			if (txt === "boom") throw new Error("render failed");
			return original.call(this, txt, opts);
		});
		const logged = vi.spyOn(console, "error").mockImplementation(() => {});
		try {
			const html = render("first\n> boom\nlast");
			expect(html.textContent).toContain("boom");
			expect(html.textContent).toContain("last");
			expect(logged).toHaveBeenCalled();
		} finally {
			spy.mockRestore();
			logged.mockRestore();
		}
	});
});

describe("a mailto link's leaving dialog", () => {
	it("shows the address, not a blank host", () => {
		const a = document.createElement("a");
		MarkDown.safeLink(a, "mailto:lila@example.org");
		a.dispatchEvent(new MouseEvent("click", {button: 0, bubbles: true, cancelable: true}));

		try {
			// The dialog opened (a refused/no-op handler would fail here too).
			expect(document.querySelector(".background")).not.toBeNull();
			expect(document.body.textContent).toContain("lila@example.org");
		} finally {
			document.querySelectorAll(".background").forEach((e) => e.remove());
		}
	});
});

describe("a lone marker inside a formatting pair", () => {
	it("stays where it was typed in the composer", () => {
		// The box re-renders in keep mode on every keystroke, so a moved marker changes what's sent.
		expect(kept("**a*b**")).toBe("**a*b**");
		expect(kept("__my_var__")).toBe("__my_var__");
		expect(kept("~~a~b~~")).toBe("~~a~b~~");
		expect(kept("||a|b||")).toBe("||a|b||");
		expect(kept("***a**b***")).toBe("***a**b***");
	});

	it("renders italic nested inside bold around the right words", () => {
		const html = new MarkDown("**Note: *this* matters**", undefined).makeHTML();
		expect(html.querySelector("b")?.textContent).toBe("Note: this matters");
		expect(html.querySelector("b i, b em")?.textContent).toBe("this");
	});
});

describe("shortcode emoji", () => {
	it("still resolve once the emoji list loads, after a lookup made before it", () => {
		const loaded = MarkDown.emoji!.emojis;
		MarkDown._emojiMap = null;
		MarkDown.emoji!.emojis = [];
		try {
			// Rendering "at 12:30 or 13:00" looks up ":30 or 13:" before emoji.bin has arrived.
			expect(MarkDown.getEmoji("smile")).toBeUndefined();

			MarkDown.emoji!.emojis = [{name: "people", emojis: [{name: "smile", emoji: "😄"}]}];
			expect(MarkDown.getEmoji("smile")?.emoji).toBe("😄");
		} finally {
			MarkDown.emoji!.emojis = loaded;
			MarkDown._emojiMap = null;
		}
	});
});

describe("user mentions", () => {
	/** A message's text as drawn for a user whose friend "Ada" (id 123) is mentioned. */
	function drawn(txt: string) {
		const localuser = {
			user: {id: "me"},
			userMap: new Map(),
			getUser: async (id: string) => (id === "123" ? {name: "Ada", bind: () => {}} : undefined),
		};
		return new MarkDown(txt, localuser as never).makeHTML();
	}

	it("the older nickname form <@!id> is a mention too", async () => {
		const html = drawn("hi <@!123>");

		await vi.waitFor(() => expect(html.querySelector(".mentionMD")?.textContent).toBe("@Ada"));
		expect(html.textContent).not.toContain("<@!");
	});

	it("<@> with no id stays text", () => {
		const html = drawn("hi <@>");

		expect(html.querySelector(".mentionMD")).toBeNull();
		expect(html.textContent).toBe("hi <@>");
	});

	it("caps distinct uncached mention resolutions per message at 100 and caches misses across re-renders", async () => {
		const API = "http://mentions.test/api/v9";
		const fetched: string[] = [];
		const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
			const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
			if (url.startsWith(`${API}/users/`)) {
				fetched.push(url);
				return new Response(JSON.stringify({code: 10013, message: "Unknown User"}), {
					status: 404,
					headers: {"Content-Type": "application/json"},
				});
			}
			throw new Error(`unexpected fetch: ${url}`);
		});
		try {
			const lu = Object.assign(Object.create(LocaluserRuntime.prototype), {
				info: {api: API, cdn: "http://mentions.test/cdn"},
				headers: {},
				userMap: new Map(),
				userResMap: new Map(),
				guilds: [],
				user: {id: "me"},
			}) as Localuser;
			// 130 distinct post-epoch snowflakes so User.resolve asks the server.
			const ids = Array.from({length: 130}, (_, i) => String(1553128655016763450n + BigInt(i)));
			const text = ids.map((id) => `<@${id}>`).join(" ");

			const first = new MarkDown(text, lu).makeHTML();
			await vi.waitFor(() => expect(fetched).toHaveLength(100));
			await drain();
			expect(fetched).toHaveLength(100);
			const chips = [...first.querySelectorAll(".mentionMD")];
			expect(chips).toHaveLength(130);
			// Mentions past the cap render as unknown without fetching.
			expect(chips[129].textContent).toBe(I18n.userping.unknown());

			// Re-rendering the exact same message hits the negative cache: 0 new fetches.
			new MarkDown(text, lu).makeHTML();
			await drain();
			expect(fetched).toHaveLength(100);
		} finally {
			fetchSpy.mockRestore();
		}
	});

	it("counts duplicate mentions of the same user once toward the per-message cap", async () => {
		const requested: string[] = [];
		const lu = {
			user: {id: "me"},
			userMap: new Map(),
			getUser: async (id: string) => {
				requested.push(id);
				return {name: `user-${id}`, bind: () => {}};
			},
		};
		const text = `${"<@1553128655016763450> ".repeat(110)}<@1553128655016763451>`;
		const html = new MarkDown(text, lu as never).makeHTML();

		await vi.waitFor(() => {
			const chips = [...html.querySelectorAll(".mentionMD")];
			expect(chips[110]?.textContent).toBe("@user-1553128655016763451");
		});
		expect(new Set(requested)).toEqual(new Set(["1553128655016763450", "1553128655016763451"]));
	});

	it("does not count cached userMap hits against the cap, handles rejections, and skips bind/member lookup for id 0", async () => {
		const cachedMap = new Map<string, {id: string; name: string; bind: ReturnType<typeof vi.fn>}>();
		for (let i = 0; i < 105; i++) {
			const id = String(1553128655016763450n + BigInt(i));
			cachedMap.set(id, {id, name: `cached-${i}`, bind: vi.fn()});
		}
		const notFoundBind = vi.fn();
		const resolveMember = vi.fn(async () => undefined);
		const lu = {
			user: {id: "me"},
			userMap: cachedMap,
			getUser: async (id: string) => {
				if (cachedMap.has(id)) return cachedMap.get(id);
				if (id === "1553128655016764000") throw new Error("HTTP 500");
				if (id === "1553128655016764001") {
					return {id: "0", name: I18n.friends.notfound(), bind: notFoundBind};
				}
				return {id, name: "fetched-extra", bind: vi.fn()};
			},
		};
		const guild = Object.assign(Object.create(GuildRuntime.prototype), {
			id: "g1",
			owner: lu,
			roleids: new Map(),
			resolveMember,
		}) as Guild;
		const cachedText = [...cachedMap.keys()].map((id) => `<@${id}>`).join(" ");
		const html = new MarkDown(
			`${cachedText} <@1553128655016764000> <@1553128655016764001> <@1553128655016764002>`,
			guild,
		).makeHTML();

		await vi.waitFor(() => {
			const chips = [...html.querySelectorAll(".mentionMD")];
			expect(chips[105]?.textContent).toBe(I18n.userping.unknown());
			expect(chips[106]?.textContent).toBe(`@${I18n.friends.notfound()}`);
			expect(chips[107]?.textContent).toBe("@fetched-extra");
		});
		expect(notFoundBind).not.toHaveBeenCalled();
		expect(resolveMember).not.toHaveBeenCalledWith(expect.objectContaining({id: "0"}));
	});

	it("catches guild.resolveMember rejections without emitting an unhandled rejection", async () => {
		const unhandled: unknown[] = [];
		const onUnhandled = (e: PromiseRejectionEvent) => {
			e.preventDefault();
			unhandled.push(e.reason);
		};
		window.addEventListener("unhandledrejection", onUnhandled);
		try {
			const lu = {
				user: {id: "me"},
				userMap: new Map(),
				getUser: async (id: string) => ({id, name: "alice", bind: () => {}}),
			};
			const guild = Object.assign(Object.create(GuildRuntime.prototype), {
				id: "g1",
				owner: lu,
				roleids: new Map(),
				resolveMember: vi.fn(async () => {
					throw new Error("member lookup failed");
				}),
			}) as Guild;
			const html = new MarkDown("<@1553128655016763450>", guild).makeHTML();

			await vi.waitFor(() => {
				expect(html.querySelector(".mentionMD")?.textContent).toBe("@alice");
				expect(guild.resolveMember).toHaveBeenCalledOnce();
			});
			await drain();
			expect(unhandled).toEqual([]);
		} finally {
			window.removeEventListener("unhandledrejection", onUnhandled);
		}
	});
});

describe("the composer's text after a code block", () => {
	it("goes out with the line break typed after the block, once", () => {
		const box = document.createElement("div");
		box.append(new MarkDown("```a```\nnext", undefined, {keep: true}).makeHTML());

		expect(MarkDown.gatherBoxText(box)).toBe("```a```\nnext");
	});
});

describe("a line right after a code block", () => {
	it("can open a quote", () => {
		const html = new MarkDown("```a```\n> quoted", undefined).makeHTML();
		expect(html.querySelector(".quote")?.textContent).toBe("quoted");
	});
	it("can be a heading", () => {
		const html = new MarkDown("```a```\n# Title", undefined).makeHTML();
		expect(html.querySelector("h1")?.textContent).toBe("Title");
	});
});

describe("a quote or heading right after a code block", () => {
	it("draws no break before itself, since the block already ends its line", () => {
		for (const typed of ["```a```\n> q", "```a```\n>>> q", "```a```\n# T", "```a```\n-# s"]) {
			expect(new MarkDown(typed, undefined).makeHTML().querySelectorAll("br")).toHaveLength(0);
			const box = document.createElement("div");
			box.append(new MarkDown(typed, undefined, {keep: true}).makeHTML());
			expect(MarkDown.gatherBoxText(box)).toBe(typed);
		}
	});
	it("still breaks when text came between the block and the line", () => {
		expect(
			new MarkDown("```a```x`\n> q", undefined).makeHTML().querySelectorAll("br"),
		).toHaveLength(1);
	});
});

describe("a line-start marker followed by a space", () => {
	it("still marks its line", () => {
		const draw = (typed: string) => new MarkDown(typed, undefined).makeHTML();
		expect(draw("> foo").querySelector(".quote")?.textContent).toBe("foo");
		expect(draw("# foo").querySelector("h1")?.textContent).toBe("foo");
		expect(draw("### foo").querySelector("h3")?.textContent).toBe("foo");
		expect(draw("-# foo").querySelector("small")?.textContent).toBe("foo");
	});
	it("previews apart from the line before it, and with no leading space", () => {
		const preview = (typed: string) =>
			new MarkDown(typed, undefined, {stdsize: true}).makeHTML().textContent;
		expect(preview("intro\n> q")).toBe("intro q");
		expect(preview("intro\n# T")).toBe("intro T");
		expect(preview("intro\n-# s")).toBe("intro s");
		expect(preview(">>> one")).toBe("one");
	});
});

describe("a line-start marker followed by a newline or tab", () => {
	it("stays as typed, in the message and from the composer", () => {
		for (const typed of [">\nfoo", "#\nfoo", "-#\nfoo", "##\tfoo", ">\tfoo"]) {
			const html = new MarkDown(typed, undefined).makeHTML();
			expect(html.querySelector(".quote, h1, h2, h3, small")).toBeNull();
			const box = document.createElement("div");
			box.append(new MarkDown(typed, undefined, {keep: true}).makeHTML());
			expect(MarkDown.gatherBoxText(box)).toBe(typed);
		}
	});
});

describe("a message that starts with a newline", () => {
	it("still marks its second line", () => {
		const draw = (typed: string) => new MarkDown(typed, undefined).makeHTML();
		expect(draw("\n> q").querySelector(".quote")?.textContent).toBe("q");
		expect(draw("\n# T").querySelector("h1")?.textContent).toBe("T");
		expect(draw("\n-# s").querySelector("small")?.textContent).toBe("s");
		expect(draw("\n>>> q").querySelector(".quote")?.textContent).toBe("q");
		expect(draw("\n\n> q").querySelector(".quote")?.textContent).toBe("q");
		expect(draw("\n* item").querySelector("li")?.textContent).toBe("item");
	});
	it("previews on one line without a leading space", () => {
		// The one-line preview joins lines with a space; with nothing before the first
		// marked line there is nothing to separate it from.
		const preview = (typed: string) =>
			new MarkDown(typed, undefined, {stdsize: true}).makeHTML().textContent;
		expect(preview("\n> q")).toBe("q");
		expect(preview("\n# T")).toBe("T");
		expect(preview("a\n> q")).toBe("a q");
		expect(preview("> a \n> b")).toBe("a b");
		expect(preview("\n\n> q")).toBe("q");
		// Plain lines take the same rule.
		expect(preview("\n\nx")).toBe("x");
		expect(preview("a\nb")).toBe("a b");
	});
	it("keeps its markers in the composer's round trip", () => {
		for (const typed of ["\n> q", "\n# T", "\n-# s", "\n>>> q", "\n* item"]) {
			const box = document.createElement("div");
			box.append(new MarkDown(typed, undefined, {keep: true}).makeHTML());
			expect(MarkDown.gatherBoxText(box)).toBe(typed);
		}
	});
});

describe("blank lines after a code block", () => {
	it("still show as a blank line", () => {
		const html = new MarkDown("```a```\n\nnext", undefined).makeHTML();
		expect(html.querySelectorAll("br")).toHaveLength(1);
	});
});

describe("lists and round trips after a code block", () => {
	it("a bullet list right after a block is a list, with no break before it", () => {
		const html = new MarkDown("```a```\n- item", undefined).makeHTML();
		expect(html.querySelector("ul li")?.textContent).toBe("item");
		expect(html.querySelector("br")).toBeNull();
	});
	it("the composer sends a quote after a block as typed", () => {
		const box = document.createElement("div");
		box.append(new MarkDown("```a```\n> q", undefined, {keep: true}).makeHTML());
		expect(MarkDown.gatherBoxText(box)).toBe("```a```\n> q");
	});
});

describe("a >>> block quote", () => {
	it("quotes every line after it, blank lines included", () => {
		const html = new MarkDown("intro\n>>> one\ntwo\n\nthree", undefined).makeHTML();
		const quotes = html.querySelectorAll(".quote");
		expect(quotes).toHaveLength(1);
		expect(quotes[0].textContent).toBe("onetwothree");
		expect(quotes[0].querySelectorAll("br")).toHaveLength(3);
		expect(html.textContent).toBe("introonetwothree");
	});
	it("is sent from the composer as typed", () => {
		const box = document.createElement("div");
		box.append(new MarkDown("intro\n>>> one\ntwo", undefined, {keep: true}).makeHTML());
		expect(MarkDown.gatherBoxText(box)).toBe("intro\n>>> one\ntwo");
	});
	it("opens at the start of a message, and round-trips blank lines from the composer", () => {
		expect(new MarkDown(">>> one", undefined).makeHTML().querySelector(".quote")?.textContent).toBe(
			"one",
		);
		const box = document.createElement("div");
		box.append(new MarkDown(">>> one\n\nthree", undefined, {keep: true}).makeHTML());
		expect(MarkDown.gatherBoxText(box)).toBe(">>> one\n\nthree");
	});
	it("needs a space after it: a newline or tab there stays as typed", () => {
		for (const typed of [">>>\nfoo", ">>>\tfoo"]) {
			expect(new MarkDown(typed, undefined).makeHTML().querySelector(".quote")).toBeNull();
			const box = document.createElement("div");
			box.append(new MarkDown(typed, undefined, {keep: true}).makeHTML());
			expect(MarkDown.gatherBoxText(box)).toBe(typed);
		}
	});
	it("previews as one line", () => {
		const html = new MarkDown(">>> one\ntwo", undefined, {stdsize: true}).makeHTML();
		expect(html.textContent).toBe("one two");
	});
	it("previews apart from the line before it", () => {
		const html = new MarkDown("intro\n>>> one", undefined, {stdsize: true}).makeHTML();
		expect(html.textContent).toBe("intro one");
	});
});

describe("a reply's one-line preview", () => {
	const preview = (txt: string) =>
		new MarkDown(txt, undefined, {stdsize: true}).makeHTML().textContent;

	it("keeps a masked link's words", () => {
		expect(preview("see [the docs](https://example.com/docs) first")).toBe("see the docs first");
	});
	it("keeps the words of separate lines apart", () => {
		expect(preview("line one\nline two")).toBe("line one line two");
	});
});

describe("a reply's one-line preview, more", () => {
	const draw = (txt: string) => new MarkDown(txt, undefined, {stdsize: true}).makeHTML();
	it("shows a masked link's words without a live link", () => {
		expect(
			draw("[docs](https://example.com/docs)").querySelector("a")?.getAttribute("href"),
		).toBeNull();
	});
	it("keeps an explicit URL link's words without a live link", () => {
		const link = draw("<https://example.test/a>").querySelector("a");
		expect(link?.textContent).toBe("https://example.test/a");
		expect(link?.getAttribute("href")).toBeNull();
	});
	it("puts one space between lines, however many breaks", () => {
		expect(draw("a\n\nb").textContent).toBe("a b");
		expect(draw("a \nb").textContent).toBe("a b");
	});
});

describe("MarkDown with a Guild owner (member bios)", () => {
	const guildOwner = {
		info: {cdn: "http://cdn.test"},
		localuser: {user: {id: "me"}},
		roleids: new Map([["222", {id: "222", name: "Knights"}]]),
	} as unknown as Guild;

	it("a guild owner is not a channel", () => {
		expect(new MarkDown("hi", guildOwner).channel).toBeUndefined();
	});

	it("a guild owner is the guild; a localuser is no guild; a channel carries its own", () => {
		expect(new MarkDown("hi", guildOwner).guild).toBe(guildOwner);
		expect(new MarkDown("hi", undefined).guild).toBeUndefined();
		// The confusable `{user: …}` shape: "no guild" must come from the Localuser arm, not
		// only from the void the middle line passes.
		expect(new MarkDown("hi", {user: {id: "me"}} as unknown as Localuser).guild).toBeUndefined();
		expect(
			new MarkDown("hi", {guild: guildOwner, localuser: {user: {id: "me"}}} as unknown as Channel)
				.guild,
		).toBe(guildOwner);
	});

	it("a role mention resolves against the guild's roles", () => {
		expect(new MarkDown("hi <@&222>", guildOwner).makeHTML().textContent).toContain("@Knights");
	});

	it("a role mention the guild lacks says so instead of vanishing", () => {
		expect(new MarkDown("hi <@&333>", guildOwner).makeHTML().textContent).toContain(
			I18n.guild.unknownRole(),
		);
	});

	it("a user mention resolves the member nickname against the guild", async () => {
		const owned = {
			info: {cdn: "http://cdn.test"},
			localuser: {
				user: {id: "me"},
				userMap: new Map(),
				getUser: () => ({name: "alice", bind: () => {}}),
			},
			roleids: new Map(),
			resolveMember: () => Promise.resolve({name: "AliceInWonderland"}),
		} as unknown as Guild;
		const mention = new MarkDown("hi <@1553128655016763450>", owned)
			.makeHTML()
			.querySelector(".mentionMD")!;
		await vi.waitFor(() => expect(mention.textContent).toBe("@AliceInWonderland"));
	});
});

describe("masked link label host check", () => {
	const render = (txt: string) => new MarkDown(txt, undefined).makeHTML();

	it("words that are a URL of another host show as the plain source", () => {
		const src = "[https://google.com](https://evil.example/x)";
		const html = render(src);

		expect(html.textContent).toBe(src);
		expect(html.querySelector("a a")).toBeNull();
	});

	it("words that are a bare domain of another host show as the plain source", () => {
		const src = "[paypal.com/login](https://evil.example/login)";

		expect(render(src).textContent).toBe(src);
	});

	it("formatting does not hide the address from the check", () => {
		const html = render("[**https://google.com**](https://evil.example)");

		expect(html.textContent).toContain("https://evil.example");
	});

	it("an address of the link's own host stays a masked link, with no link inside it", () => {
		const html = render("[https://example.com/docs](https://example.com/a)");

		expect(html.querySelectorAll("a")).toHaveLength(1);
		expect(html.querySelector("a")?.textContent).toBe("https://example.com/docs");
		expect(render("[www.example.com](https://example.com)").querySelector("a")?.textContent).toBe(
			"www.example.com",
		);
	});

	it("words that only contain dots stay a masked link", () => {
		expect(render("[v1.2 notes](https://example.com)").querySelector("a")?.textContent).toBe(
			"v1.2 notes",
		);
	});

	it("draws no mention inside the words", () => {
		const html = render("[@everyone](https://example.com)");

		expect(html.querySelector("a")?.textContent).toBe("@everyone");
		expect(html.querySelector(".mentionMD")).toBeNull();
	});

	it("names the real target first in the tooltip, before the sender's title", () => {
		const html = render('[docs](https://example.com/a "\n\n\n\nofficial")');

		expect(html.querySelector("a")?.title.startsWith("https://example.com/a")).toBe(true);
	});

	const showsTarget = (src: string) =>
		expect(render(src).textContent, src).toContain("https://evil.example");

	it("an address that doesn't parse still counts as another host", () => {
		showsTarget("[https://google.com|](https://evil.example)");
		showsTarget("[https://google.com^](https://evil.example)");
		showsTarget("[https://google.com%zz](https://evil.example)");
	});

	it("every address in the words is checked, wherever it sits", () => {
		showsTarget("[http://evil.example https://google.com](https://evil.example)");
		showsTarget("[paypal.com login](https://evil.example)");
		showsTarget("[Log in at paypal.com](https://evil.example)");
		showsTarget("[paypal.com.](https://evil.example)");
		showsTarget("[(paypal.com)](https://evil.example)");
		showsTarget("[google.com!](https://evil.example)");
		showsTarget("[support@google.com](https://evil.example)");
		showsTarget("[8.8.8.8](https://evil.example)");
	});

	it("lookalike and hidden characters are normalized before checking", () => {
		showsTarget("[\u0430pple.com](https://evil.example)");
		showsTarget("[\uff47\uff4f\uff4f\uff47\uff4c\uff45.com](https://evil.example)");
		showsTarget("[goo\u200bgle.com](https://evil.example)");
		showsTarget("[\u202egoogle.com](https://evil.example)");
		showsTarget("[google\u3002com](https://evil.example)");
		showsTarget("[\u043f\u0440\u0438\u043c\u0435\u0440.\u0440\u0444](https://evil.example)");
	});

	it("draws no link inside the words, in any link form", () => {
		expect(
			render("[<https://example.com/x>](https://example.com)").querySelector("a a"),
		).toBeNull();
		expect(render("[[a](https://x.example)](https://example.com)").querySelector("a a")).toBeNull();
	});

	it("draws no user mention inside the words", () => {
		const localuser = {user: {id: "me"}, getUser: async () => ({name: "Ada", bind: () => {}})};
		const html = new MarkDown("[<@123>](https://example.com)", localuser as never).makeHTML();

		expect(html.querySelector(".mentionMD")).toBeNull();
	});

	it("file and product names, and the target's own address with punctuation, stay links", () => {
		const words = (src: string) => render(src).querySelector("a")?.textContent;
		expect(words("[Node.js](https://nodejs.org)")).toBe("Node.js");
		expect(words("[https://example.com.](https://example.com)")).toBe("https://example.com.");
		expect(words("[(https://example.com)](https://example.com)")).toBe("(https://example.com)");
		expect(words("[Promise.all docs](https://example.com)")).toBe("Promise.all docs");
		expect(words("[example.com/docs/file.md](https://example.com/docs/file.md)")).toBe(
			"example.com/docs/file.md",
		);
	});

	it("an address glued to other text is still found", () => {
		showsTarget("[paypal.com|login](https://evil.example)");
		showsTarget("[login|paypal.com](https://evil.example)");
		showsTarget("[paypal.com,login](https://evil.example)");
		showsTarget("[paypal.com\u2013login](https://evil.example)");
		showsTarget("[paypal.com\u2800login](https://evil.example)");
		showsTarget("[paypal.com-login.x](https://evil.example)");
		showsTarget("[\u043f\u0440\u0438\u043c\u0435\u0440.xn--p1ai](https://evil.example)");
		showsTarget("[https://localhost](https://evil.example)");
	});

	it("an @ in a path doesn't hide the address before it", () => {
		showsTarget("[paypal.com/@me](https://evil.example)");
		showsTarget("[paypal.com/login?u=a@b](https://evil.example)");
		showsTarget("[paypal.com/a@evil.example](https://evil.example)");
	});

	it("combining marks and control characters are stripped before checking", () => {
		showsTarget("[p\u0308aypal.com](https://evil.example)");
		showsTarget("[paypal.com\u0300](https://evil.example)");
		showsTarget("[paypal.com\u0085](https://evil.example)");
		showsTarget("[\u0001paypal.com](https://evil.example)");
		showsTarget("[paypal\ua4f8com](https://evil.example)");
	});

	it("real top-level domains that look like file endings are addresses", () => {
		showsTarget("[notion.so](https://evil.example)");
		showsTarget("[docs.rs](https://evil.example)");
		showsTarget("[google.zip](https://evil.example)");
		showsTarget("[install.sh](https://evil.example/get)");
		showsTarget("[paypal\\.com](https://evil.example)");
		showsTarget("[<https://google.com>](https://evil.example)");
	});

	it("a one-line preview shows rejected words as the plain source too", () => {
		const src = "[https://google.com](https://evil.example)";

		expect(new MarkDown(src, undefined, {stdsize: true}).makeHTML().textContent).toBe(src);
	});

	it("the target's own path can't vouch for an address in the words", () => {
		showsTarget("[paypal.com](https://evil.example/paypal.com)");
		const src = "[README.md](https://github.com/x/y/blob/main/README.md)";
		expect(render(src).textContent).toBe(src);
	});

	it("a lookalike or non-Latin top-level domain still counts as an address", () => {
		showsTarget("[paypal.c\u043em](https://evil.example)");
		showsTarget("[bank.\u0441\u0430\u0439\u0442](https://evil.example)");
		showsTarget("[paypal.\u092d\u093e\u0930\u0924](https://evil.example)");
		showsTarget("[shop.\u4e2d\u6587\u7f51](https://evil.example)");
	});

	it("text reordered by bidi controls is rejected, while plain RTL marks without an address stay links", () => {
		showsTarget("[\u202emoc.lapyap\u202c](https://evil.example)");
		showsTarget("[\u2067moc.lapyap\u2069](https://evil.example)");
		showsTarget("[\u200fcom\u200f.\u200fpaypal](https://evil.example)");
		expect(render("[\u200fקישור](https://example.com)").querySelector("a")?.textContent).toBe(
			"\u200fקישור",
		);
	});

	it("hyphen and dot lookalikes join an address as their plain forms do", () => {
		expect(render("[paypal\u2010evil.com](https://evil.com)").textContent).toContain(
			"https://evil.com",
		);
		expect(render("[my\u2010site.com](https://my-site.com)").querySelector("a")?.textContent).toBe(
			"my\u2010site.com",
		);
		showsTarget("[paypal\u2219com](https://evil.example)");
		showsTarget("[paypal\u22c5com](https://evil.example)");
		showsTarget("[paypal\u02d9com](https://evil.example)");
		showsTarget("[\u24df\u24d0\u24e8\u24df\u24d0\u24db.com](https://evil.example)");
	});

	it("an address's own path passes, other glue between addresses doesn't", () => {
		const words = (src: string) => render(src).querySelector("a")?.textContent;
		expect(words("[example.com/paypal.com](https://example.com)")).toBe("example.com/paypal.com");
		showsTarget("[evil.example paypal.com](https://evil.example)");
		showsTarget("[evil.example:80@paypal.com](https://evil.example)");
		showsTarget("[evil.example\u2215paypal.com](https://evil.example)");
		showsTarget("[https://paypal.com@evil.example](https://evil.example)");
	});

	it("renders a long run of letters in link words linearly against plain text", () => {
		const txt = "[" + "a".repeat(20000) + "](https://example.com)";
		const ms = (t: string) => {
			let best = Infinity;
			for (let round = 0; round < 3; round++) {
				const t0 = performance.now();
				render(t);
				best = Math.min(best, performance.now() - t0);
			}
			return Math.max(best, 2);
		};
		render("[aa](https://example.com)");

		expect(ms(txt) / ms("a".repeat(txt.length))).toBeLessThan(10);
	}, 20000);

	it("the top-level domain list holds whole lowercase labels, IDN ones as xn--", async () => {
		const {TLDS} = await import("./utils/tlds");

		expect([...TLDS].filter((t) => !/^[a-z0-9]+(?:-[a-z0-9]+|--[a-z0-9-]+)*$/.test(t))).toEqual([]);
		for (const t of ["com", "so", "xn--p1ai", "xn--6frz82g", "xn--zfr164b", "xn--fiq228c5hs"]) {
			expect(TLDS.has(t), t).toBe(true);
		}
	});

	it("a rejected link leaves the next link in the message alone", () => {
		const html = render(
			"[https://google.com](https://evil.example) and [docs](https://example.com/d)",
		);

		expect([...html.querySelectorAll("a")].some((a) => a.textContent === "docs")).toBe(true);
	});

	it("renders a run of [ before rejected words within 10x of plain text", () => {
		const txt = "[".repeat(2000) + "https://google.com](https://evil.example)";
		const ms = (t: string) => {
			let best = Infinity;
			for (let round = 0; round < 5; round++) {
				const t0 = performance.now();
				render(t);
				best = Math.min(best, performance.now() - t0);
			}
			return Math.max(best, 2);
		};
		render(txt.slice(-50));

		expect(ms(txt) / ms("a".repeat(txt.length))).toBeLessThan(10);
	}, 20000);

	it("a space or invisible character beside a dot doesn't hide the address", () => {
		showsTarget("[paypal\u200a.com](https://evil.example)");
		showsTarget("[paypal.\u2009com](https://evil.example)");
		showsTarget("[paypal\u202f.com](https://evil.example)");
		showsTarget("[paypal\u200b\u2219com](https://evil.example)");
		showsTarget("[paypal\u2219\u2060com](https://evil.example)");
		showsTarget("[..paypal.com](https://evil.example)");
		showsTarget("[\u2026paypal.com](https://evil.example)");
	});

	it("dot-shaped digits and letters count as dots", () => {
		showsTarget("[paypal\u0660com](https://evil.example)");
		showsTarget("[paypal\u06f0com](https://evil.example)");
		showsTarget("[paypal\ua78fcom](https://evil.example)");
	});

	it("folding a long run of non-ASCII spaces stays linear", () => {
		const ms = (t: string) => {
			let best = Infinity;
			for (let round = 0; round < 3; round++) {
				const t0 = performance.now();
				asSeen(t);
				best = Math.min(best, performance.now() - t0);
			}
			return Math.max(best, 2);
		};
		expect(ms("\u00a0".repeat(20000)) / ms("a".repeat(20000))).toBeLessThan(10);
	}, 30000);

	it("a sentence's own spaces still keep its words apart", () => {
		expect(
			render("[read the docs. click here](https://example.com)").querySelector("a")?.textContent,
		).toBe("read the docs. click here");
	});

	it("long runs of punctuation after a scheme, or of words after a path, stay linear", () => {
		const ms = (t: string) => {
			let best = Infinity;
			for (let round = 0; round < 3; round++) {
				const t0 = performance.now();
				render(t);
				best = Math.min(best, performance.now() - t0);
			}
			return Math.max(best, 2);
		};
		const punct = "[https://" + "!".repeat(20000) + "](https://example.com)";
		const runs =
			"[example.com/" + "a".repeat(10000) + " " + "a.b ".repeat(2500) + "](https://example.com)";
		render("[aa](https://example.com)");

		expect(ms(punct) / ms("a".repeat(punct.length))).toBeLessThan(10);
		expect(ms(runs) / ms("a".repeat(runs.length))).toBeLessThan(10);
	}, 30000);
});

describe("masked links always confirm before opening", () => {
	const click = (a: Element) => (a as HTMLElement).click();

	it("names its real host, even when that host is trusted", () => {
		MarkDown.trustedDomains.add("trusted.example");
		try {
			const a = new MarkDown("[docs](https://trusted.example/d)", undefined)
				.makeHTML()
				.querySelector("a")!;
			click(a);

			expect(document.querySelector(".background")).not.toBeNull();
			expect(document.body.textContent).toContain("trusted.example");
		} finally {
			document.querySelectorAll(".background").forEach((e) => e.remove());
			MarkDown.trustedDomains.delete("trusted.example");
		}
	});

	it("while a pasted link to a trusted host still opens in one tap", () => {
		MarkDown.trustedDomains.add("trusted.example");
		try {
			const a = new MarkDown("https://trusted.example/d", undefined).makeHTML().querySelector("a")!;

			expect(a.getAttribute("href")).toBe("https://trusted.example/d");
		} finally {
			MarkDown.trustedDomains.delete("trusted.example");
		}
	});

	it("has no address of its own to open, and opens only from the dialog", () => {
		MarkDown.trustedDomains.add("trusted.example");
		const opened = vi.spyOn(window, "open").mockReturnValue(null);
		try {
			const a = new MarkDown("[docs](https://trusted.example/d)", undefined)
				.makeHTML()
				.querySelector("a")!;
			expect(a.getAttribute("href")).toBeNull();

			click(a);
			expect(opened).not.toHaveBeenCalled();
			const buttons = [...document.querySelectorAll(".background button")];
			expect(buttons.some((b) => b.textContent === I18n.goThereTrust())).toBe(false);
			const go = buttons.find((b) => b.textContent === I18n.goThere()) as HTMLElement;
			go.click();
			expect(opened).toHaveBeenCalledWith("https://trusted.example/d", "_blank");
		} finally {
			opened.mockRestore();
			document.querySelectorAll(".background").forEach((e) => e.remove());
			MarkDown.trustedDomains.delete("trusted.example");
		}
	});

	it("names the host it opens, not one written before an @", () => {
		MarkDown.trustedDomains.add("trusted.example");
		try {
			const a = new MarkDown("[docs](https://trusted.example@evil.example/)", undefined)
				.makeHTML()
				.querySelector("a")!;
			click(a);
			const dialog = document.querySelector(".background")?.textContent ?? "";

			expect(dialog).toContain("evil.example");
			expect(dialog).not.toContain("trusted.example");
		} finally {
			document.querySelectorAll(".background").forEach((e) => e.remove());
			MarkDown.trustedDomains.delete("trusted.example");
		}
	});

	it("opens a linked channel that has no messages yet", () => {
		const goToChannel = vi.fn();
		const localuser = {
			info: {},
			guildids: new Map([["1", {getChannel: () => ({id: "2", name: "general"})}]]),
			goToChannel,
		};
		const link = document.createElement("a");
		MarkDown.safeLink(link, location.origin + "/channels/1/2", localuser as never);
		click(link);
		expect(goToChannel).toHaveBeenCalledWith("2");
	});

	it("jumps in-app for own-origin channel links without replacing the label, while confirming non-channel own links", () => {
		const focus = vi.fn();
		const localuser = {
			info: {},
			guildids: new Map([
				[
					"1",
					{getChannel: () => ({name: "general", focus, goToBottom: focus, lastmessageid: "3"})},
				],
			]),
		};
		const channelLink = document.createElement("a");
		const label = MarkDown.safeLink(
			channelLink,
			location.origin + "/channels/1/2",
			localuser as never,
			{masked: true},
		);

		expect(label).toBeUndefined();
		click(channelLink);
		expect(focus).toHaveBeenCalledOnce();
		expect(document.querySelector(".background")).toBeNull();

		const otherOwn = document.createElement("a");
		MarkDown.safeLink(otherOwn, location.origin + "/other-page", localuser as never, {
			masked: true,
		});
		try {
			click(otherOwn);
			expect(document.querySelector(".background")).not.toBeNull();
		} finally {
			document.querySelectorAll(".background").forEach((e) => e.remove());
		}
	});
});
