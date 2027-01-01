import {afterEach, describe, expect, it} from "vitest";
import {userEvent} from "vitest/browser";

await import("./localuser");
const {MarkDown} = await import("./markdown");
const {creditLine} = await import("./utils/sourceOffer");
const {Channel} = await import("./channel");
const {Message} = await import("./message");
const {Tag} = await import("./tag");
const {messageIn} = await import("./test/interactionFixture");

// @ts-expect-error Vite's ?inline import returns the stylesheet text.
const {default: style} = await import("./public/style.css?inline");
// @ts-expect-error Vite's ?inline import returns the stylesheet text.
const {default: themes} = await import("./themes.css?inline");

// Match app.html load order: style.css first, themes.css second.
document.head.insertAdjacentHTML("beforeend", `<style>${style}</style><style>${themes}</style>`);

const ACCENTS = [
	"#8B6CF6", // the default primary
	"#5865F2", // legacy default
	"#000000",
	"#ffffff",
	"#ff0000",
	"#ffff00",
	"#00ffff",
	"#ff00ff",
	"#00ff00",
	"#0000ff",
	"#f5a9b8",
	"#5800f2",
	"#800000",
];
const SECONDARIES = [
	"#F5A623", // the default secondary
	"#000000",
	"#ffffff",
	"#ffff00",
	"#00ffff",
	"#ff00ff",
	"#ff0000",
	"#00ff00",
	"#8C6DF5",
	"#111111",
	"#121212",
];
const ACCENT_PAIRS: [string, string][] = [
	["#8B6CF6", "#F5A623"],
	["#1A9E8F", "#F26D5B"],
	["#000000", "#000000"],
	["#ffffff", "#ffffff"],
	["#000000", "#ffffff"],
	["#ffffff", "#000000"],
	["#ffff00", "#00ffff"],
	["#8B6CF6", "#8C6DF5"],
	["#111111", "#121212"],
	["#fefefe", "#fdfdfd"],
];
// Dark-Accent mixes the accent into every surface; darkThemeContrast.test.ts holds its floors.
const THEMES = [
	"Dark",
	"no",
	"WHITE",
	"Light",
	"Onyx",
	"Fuzzy",
	"BetMidrash",
	"BetMidrash-Light",
	"BetMidrash-AMOLED",
];

afterEach(() => {
	document.body.replaceChildren();
	document.body.className = "";
	document.documentElement.style.removeProperty("--accent-color");
	document.documentElement.style.removeProperty("--accent-secondary");
});

function use(theme: string, accent: string, secondary?: string) {
	document.documentElement.style.setProperty("--accent-color", accent);
	if (secondary !== undefined) {
		document.documentElement.style.setProperty("--accent-secondary", secondary);
	} else {
		document.documentElement.style.removeProperty("--accent-secondary");
	}
	document.body.className = theme + "-theme";
}

type Rgba = [number, number, number, number];
const canvas = document.createElement("canvas");
canvas.width = canvas.height = 1;
const paint = canvas.getContext("2d", {willReadFrequently: true})!;
/** What the browser paints for a computed colour, whatever colour space it is written in. */
function rgba(color: string): Rgba {
	paint.clearRect(0, 0, 1, 1);
	paint.fillStyle = "#010203";
	paint.fillStyle = color;
	expect(paint.fillStyle, `canvas takes ${color}`).not.toBe("#010203");
	paint.fillRect(0, 0, 1, 1);
	const [r, g, b, a] = paint.getImageData(0, 0, 1, 1).data;
	return [r, g, b, a / 255];
}
/** A theme colour as an element paints it. */
function themeColor(name: string): Rgba {
	const probe = document.createElement("div");
	probe.style.backgroundColor = `var(${name})`;
	document.body.append(probe);
	const color = getComputedStyle(probe).backgroundColor;
	probe.remove();
	return rgba(color);
}
function over(top: Rgba, under: Rgba): Rgba {
	const mix = (i: 0 | 1 | 2) => top[i] * top[3] + under[i] * (1 - top[3]);
	return [mix(0), mix(1), mix(2), 1];
}
function luminance([r, g, b]: Rgba) {
	const lin = (v: number) =>
		v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4;
	return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}
function contrast(a: Rgba, b: Rgba) {
	const [x, y] = [luminance(a), luminance(b)];
	return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}
/** Every reading below its floor, so one run shows them all. */
function expectFloor(floor: number, readings: Record<string, number>) {
	const low = Object.entries(readings)
		.filter(([, ratio]) => !(ratio >= floor))
		.map(([name, ratio]) => `${name}: ${ratio.toFixed(2)}`);
	expect(low.join("\n")).toBe("");
}
/** What a message's text can sit on. */
function messageBackdrops(): Record<string, Rgba> {
	const page = themeColor("--primary-bg");
	const row = document.createElement("div");
	row.className = "messagediv mentioned";
	document.body.append(row);
	const mentioned = rgba(getComputedStyle(row).backgroundColor);
	row.remove();
	return {
		page,
		hovered: over(themeColor("--primary-hover"), page),
		mentioned: over(mentioned, page),
		jumped: over(themeColor("--message-jump-bg"), page),
	};
}

// TASK-227 + TASK-132.
describe.each(THEMES)("the %s theme", (theme) => {
	it("keeps links and quiet text at 4.5:1 on every panel shade, whatever the accent", () => {
		const readings: Record<string, number> = {};
		for (const accent of ACCENTS) {
			use(theme, accent);
			const backdrops = messageBackdrops();
			for (const panel of ["--secondary-bg", "--channels-bg", "--typebox-bg", "--dock-bg"]) {
				backdrops[panel] = themeColor(panel);
			}
			for (const text of ["--link", "--primary-text-soft"]) {
				for (const [name, backdrop] of Object.entries(backdrops)) {
					readings[`${text} on ${name} at ${accent}`] = contrast(themeColor(text), backdrop);
				}
			}
		}
		expectFloor(4.5, readings);
	});

	it("keeps the focus outline at 3:1 on every panel shade, whatever the accent", () => {
		const readings: Record<string, number> = {};
		for (const accent of ACCENTS) {
			use(theme, accent);
			const backdrops = messageBackdrops();
			for (const panel of [
				"--secondary-bg",
				"--channels-bg",
				"--channel-selected",
				"--typebox-bg",
				"--dock-bg",
				"--servers-bg",
			]) {
				backdrops[panel] = themeColor(panel);
			}
			for (const [name, backdrop] of Object.entries(backdrops)) {
				readings[`${name} at ${accent}`] = contrast(themeColor("--focus"), backdrop);
			}
		}
		expectFloor(3, readings);
	});

	it("keeps a mention's text at 4.5:1, at rest and hovered, whatever the accent", () => {
		const readings: Record<string, number> = {};
		for (const accent of ACCENTS) {
			use(theme, accent);
			const chip = document.createElement("span");
			chip.className = "mentionMD";
			document.body.append(chip);
			const rest = rgba(getComputedStyle(chip, "::before").backgroundColor);
			const hover = themeColor("--mention");
			expect(rest[3]).toBeGreaterThan(0);
			expect(hover[3]).toBeGreaterThan(rest[3]);
			const text = themeColor("--primary-text");
			for (const [name, backdrop] of Object.entries(messageBackdrops())) {
				readings[`rest, ${name}, ${accent}`] = contrast(text, over(rest, backdrop));
				readings[`hover, ${name}, ${accent}`] = contrast(text, over(hover, backdrop));
			}
		}
		expectFloor(4.5, readings);
	});
});

describe.each([...THEMES, "Dark-Accent"])("accent-filled labels in the %s theme", (theme) => {
	it("keep their text at 4.5:1, whatever the accent", () => {
		const readings: Record<string, number> = {};
		for (const accent of ACCENTS) {
			use(theme, accent);
			const badge = document.createElement("span");
			badge.className = "bot";
			const tabs = document.createElement("div");
			tabs.className = "gifProviderTabs";
			const tab = document.createElement("button");
			tab.className = "active";
			tabs.append(tab);
			document.body.append(badge, tabs);
			const backdrops = {...messageBackdrops(), members: themeColor("--channels-bg")};
			for (const [label, el] of Object.entries({badge, tab})) {
				const {color, backgroundColor} = getComputedStyle(el);
				for (const [name, backdrop] of Object.entries(backdrops)) {
					const fill = over(rgba(backgroundColor), backdrop);
					readings[`${label}, ${name}, ${accent}`] = contrast(rgba(color), fill);
				}
			}
			document.body.replaceChildren();
		}
		expectFloor(4.5, readings);
	});
});

/** The colour behind an element's content: every background from the page up, one over the other. */
function fillOf(el: Element | null): Rgba {
	if (!el) return [255, 255, 255, 1];
	return over(rgba(getComputedStyle(el).backgroundColor), fillOf(el.parentElement));
}
/** An element's text against its own fill. */
function labelContrast(el: Element) {
	const fill = fillOf(el);
	return contrast(over(rgba(getComputedStyle(el).color), fill), fill);
}
/** Puts `html` on the page with no transitions, so a read never lands mid-fade. */
function mount(html: string) {
	document.body.innerHTML = `<style>* { transition: none !important; }</style>${html}`;
	return <T extends HTMLElement = HTMLElement>(selector: string) =>
		document.body.querySelector<T>(selector)!;
}
function focusByKey(el: HTMLElement) {
	el.focus({focusVisible: true} as FocusOptions);
	expect(el.matches(":focus-visible")).toBe(true);
}

// TASK-319.
describe.each([...THEMES, "Dark-Accent"])("filled controls in the %s theme", (theme) => {
	const BOT_BUTTONS = ["Primary", "Secondary", "Success", "Danger", "Link", "Premium"];

	it("a bot's buttons keep their label at 4.5:1, whatever the accent", async () => {
		const readings: Record<string, number> = {};
		for (const accent of ACCENTS) {
			use(theme, accent);
			const find = mount(
				BOT_BUTTONS.map((s) => `<button class="interButton button${s}">Go</button>`).join(""),
			);
			for (const style of BOT_BUTTONS) {
				const button = find(`.button${style}`);
				readings[`${style} at rest, ${accent}`] = labelContrast(button);
				focusByKey(button);
				readings[`${style} in focus, ${accent}`] = labelContrast(button);
				button.blur();
				if (accent !== ACCENTS[0]) continue;
				const rest = fillOf(button);
				await userEvent.hover(button);
				expect(button.matches(":hover")).toBe(true);
				expect(fillOf(button), `${style} under the pointer`).not.toEqual(rest);
				readings[`${style} under the pointer`] = labelContrast(button);
				await userEvent.unhover(button);
			}
		}
		expectFloor(4.5, readings);
	});

	it("labels on the theme's red and green read at 4.5:1", () => {
		use(theme, ACCENTS[0]);
		const readings: Record<string, number> = {};
		const find = mount(
			`<button class="joinb">Join</button><button class="emojiJoin">Join</button><button class="acceptinvbutton">Join</button><button class="leave">Leave</button><div class="commandError">No</div><span id="inboxCount">3</span><div class="unread notiunread pinged">3</div>`,
		);
		for (const control of [".joinb", ".emojiJoin", ".acceptinvbutton", ".leave"]) {
			const button = find(control);
			const rest = fillOf(button);
			readings[`${control} at rest`] = labelContrast(button);
			focusByKey(button);
			expect(fillOf(button), `${control} in focus`).not.toEqual(rest);
			readings[`${control} in focus`] = labelContrast(button);
		}
		for (const label of [".commandError", "#inboxCount", ".pinged"]) {
			readings[label] = labelContrast(find(label));
		}
		expectFloor(4.5, readings);
	});

	it("a coloured button that is off fades as a whole, not its label a second time", () => {
		use(theme, ACCENTS[0]);
		const coloured = ["Primary", "Success", "Danger", "Premium"];
		const find = mount(
			`<button class="acceptinvbutton" disabled>Joined</button>` +
				coloured
					.map((s) => `<button class="interButton button${s}" disabled>Off</button>`)
					.join(""),
		);
		const readings: Record<string, number> = {};
		for (const name of [".acceptinvbutton", ...coloured.map((s) => `.button${s}`)]) {
			expect(Number(getComputedStyle(find(name)).opacity), name).toBeLessThan(1);
			readings[name] = labelContrast(find(name));
		}
		expectFloor(4.5, readings);
	});

	it("the picked search order reads at 4.5:1 and stands out from the other at 3:1", async () => {
		const labels: Record<string, number> = {};
		const steps: Record<string, number> = {};
		for (const accent of ACCENTS) {
			use(theme, accent);
			const find = mount(
				`<div class="sortBar"><button class="selectedB">New</button><button id="other">Old</button></div>`,
			);
			const [picked, other] = [find(".selectedB"), find("#other")];
			const read = (state: string) => {
				labels[`label ${state}, ${accent}`] = labelContrast(picked);
				steps[`step ${state}, ${accent}`] = contrast(fillOf(picked), fillOf(other));
			};
			read("at rest");
			focusByKey(picked);
			read("in focus");
			picked.blur();
			if (accent !== ACCENTS[0]) continue;
			await userEvent.hover(picked);
			expect(picked.matches(":hover")).toBe(true);
			read("under the pointer");
			await userEvent.unhover(picked);
		}
		expect.soft(Object.keys(labels)).toHaveLength(2 * ACCENTS.length + 1);
		expectFloor(4.5, labels);
		expectFloor(3, steps);
	});

	it("the selected command row keeps all its text at 4.5:1", () => {
		const readings: Record<string, number> = {};
		for (const accent of ACCENTS) {
			use(theme, accent);
			const find = mount(
				`<div class="searchPanel"><div class="commandRow commandRowSelected"><div class="commandRowText"><span class="commandRowName"><span class="commandRowBase">/a</span><span class="commandRowSubs"> b</span></span><span class="commandRowDesc">c</span></div><span class="commandRowApp">d</span></div></div>`,
			);
			for (const part of ["Base", "Subs", "Desc", "App"]) {
				readings[`${part}, ${accent}`] = labelContrast(find(`.commandRow${part}`));
			}
		}
		expectFloor(4.5, readings);
	});

	it("a typed command's highlighted row keeps all its text at 4.5:1", async () => {
		const readings: Record<string, number> = {};
		const row = (cls: string) =>
			`<span class="${cls}"><span class="commandRow"><span class="commandRowName"><span class="commandRowBase">/a</span><span class="commandRowSubs"> b</span></span><span class="commandRowApp">c</span></span></span>`;
		for (const accent of ACCENTS) {
			use(theme, accent);
			const find = mount(
				`<div class="searchOptions flexttb">${row("selected")}${row("other")}</div>`,
			);
			const read = (cls: string, state: string) => {
				for (const part of ["Base", "Subs", "App"]) {
					const text = find(`.${cls} .commandRow${part}`);
					readings[`${part} ${state}, ${accent}`] = labelContrast(text);
				}
			};
			read("selected", "selected");
			if (accent !== ACCENTS[0]) continue;
			await userEvent.hover(find(".other .commandRowBase"));
			expect(find(".other").matches(":hover")).toBe(true);
			read("other", "under the pointer");
			await userEvent.unhover(find(".other"));
		}
		expectFloor(4.5, readings);
	});

	it("an offline member's name reads at 4.5:1, and the row still looks dimmed", () => {
		const readings: Record<string, number> = {};
		for (const accent of ACCENTS) {
			use(theme, accent);
			const row = (list: string) =>
				`<div class="memberList ${list}"><div class="flexttb"><div class="flexltr liststyle memberListStyle" tabindex="0"><div class="pfpDiv"></div><span class="ellipsis">Name</span></div></div></div>`;
			const find = mount(
				`<div style="background: var(--channels-bg)">${row("online")}${row("offline")}</div>`,
			);
			const opacity = (selector: string) => Number(getComputedStyle(find(selector)).opacity);
			const name = (list: string) => {
				// The name is its background, clipped to the letters.
				const {backgroundImage, color} = getComputedStyle(find(`.${list} span`));
				expect(rgba(color)[3]).toBe(0);
				const [r, g, b, a] = rgba(backgroundImage.match(/^linear-gradient\((.+)\)$/)![1]);
				const under = fillOf(find(`.${list}`));
				const text = over([r, g, b, a * opacity(`.${list} .liststyle`)], under);
				return contrast(text, under);
			};
			readings[`at ${accent}`] = name("offline");
			expect(name("offline")).toBeLessThan(name("online"));
			const picture = (list: string) =>
				opacity(`.${list} .pfpDiv`) * opacity(`.${list} .liststyle`);
			expect(picture("offline")).toBeLessThan(picture("online"));
			focusByKey(find(".offline .liststyle"));
			expect(picture("offline"), "in focus").toBe(1);
		}
		expectFloor(4.5, readings);
	});

	it("the other controls that take the button's hover fill stay readable on it", () => {
		const text: Record<string, number> = {};
		const icons: Record<string, number> = {};
		for (const accent of ACCENTS) {
			use(theme, accent);
			const find = mount(
				`<button class="removerole">x</button><div class="rolesbox"><button class="addrole">+</button></div><div class="copycontainer" tabindex="0"><span class="copybutton svgicon svg-copy"></span></div><div class="friendlyButton" tabindex="0"><span class="svgicon svg-x"></span></div>`,
			);
			for (const control of [".removerole", ".addrole"]) {
				focusByKey(find(control));
				text[`${control}, ${accent}`] = labelContrast(find(control));
			}
			for (const control of [".copycontainer", ".friendlyButton"]) {
				focusByKey(find(control));
				const icon = rgba(getComputedStyle(find(`${control} span`)).backgroundColor);
				const fill = fillOf(find(control));
				icons[`${control}, ${accent}`] = contrast(over(icon, fill), fill);
			}
		}
		expectFloor(4.5, text);
		expectFloor(3, icons);
	});
});

it("the default accent's focus outline, mentions and jump flash keep the accent where it already reads", () => {
	use("Onyx", "#5865F2");
	expect(
		themeColor("--message-jump-bg")
			.slice(0, 3)
			.map((v) => Math.round(v / 5)),
	).toEqual([18, 20, 48]);
	expect(themeColor("--mention")[3]).toBeCloseTo(0.8, 1);
});

// TASK-132: colour can't be the only thing that tells a link from the text around it.
describe("links in running text", () => {
	const line = (el: Element) => getComputedStyle(el).textDecorationLine;
	function show(...els: Node[]) {
		document.body.className = "Dark-theme";
		const box = document.createElement("div");
		box.append(...els);
		document.body.append(box);
		return box;
	}

	it("are underlined at rest: bare, in angle brackets, with words, and in a credit line", () => {
		const box = show(
			new MarkDown(
				"see https://a.example/x and <https://b.example/y> or [this](https://c.example/z)",
			).makeHTML(),
			creditLine((link) => `Source: ${link}`, "https://d.example/"),
		);
		const links = [...box.querySelectorAll("a")];
		expect(links).toHaveLength(4);
		expect(links.map(line)).toEqual(Array(4).fill("underline"));
	});

	it("show no underline while a spoiler hides them", () => {
		const box = show(new MarkDown("||https://a.example/x||").makeHTML());
		expect(line(box.querySelector(".spoiler a")!)).toBe("none");
		box.querySelector<HTMLElement>(".spoiler")!.click();
		expect(line(box.querySelector(".unspoiled a")!)).toBe("underline");
	});

	it("show none in a one-line preview, where they can't be clicked", () => {
		const reply = document.createElement("span");
		reply.className = "replytext";
		const inbox = document.createElement("div");
		inbox.className = "inboxPreview";
		for (const preview of [reply, inbox]) {
			preview.append(new MarkDown("https://a.example/x").makeHTML({stdsize: true}));
		}
		const box = show(reply, inbox);
		expect([...box.querySelectorAll("a")].map(line)).toEqual(["none", "none"]);
	});

	it("leave links that already look like buttons, chips or titles alone", () => {
		const own = [
			"mentionMD",
			"embedtitle",
			"username",
			"TitleButtons",
			"heroCta",
			"settingsFeedback",
		];
		const box = show(
			...own.map((name) => {
				const a = document.createElement("a");
				a.className = name;
				return a;
			}),
		);
		expect([...box.children].map((a) => `${a.className} ${line(a)}`)).toEqual(
			own.map((name) => `${name} none`),
		);
	});
});

describe("the home page's footer", () => {
	// Its shape in index.html.
	function footer() {
		const foot = document.createElement("div");
		foot.id = "homeFooter";
		const links = document.createElement("div");
		links.id = "homeFooterLinks";
		const link = document.createElement("a");
		link.href = "https://a.example/";
		link.textContent = "GitHub";
		links.append(link);
		const text = document.createElement("span");
		text.textContent = "Machloket";
		foot.append(links, text);
		document.body.append(foot);
		return {foot, link, text};
	}

	it("underlines its links at rest", () => {
		use("Dark", ACCENTS[0]);
		expect(getComputedStyle(footer().link).textDecorationLine).toBe("underline");
	});

	it.each([...THEMES, "Dark-Accent"])(
		"keeps its links and text at 4.5:1 in the %s theme, as painted",
		(theme) => {
			const readings: Record<string, number> = {};
			for (const accent of ACCENTS) {
				use(theme, accent);
				const {foot, link, text} = footer();
				const page = rgba(getComputedStyle(document.body).backgroundColor);
				const faded = Number(getComputedStyle(foot).opacity);
				for (const [name, el] of Object.entries({link, text})) {
					const [r, g, b, a] = rgba(getComputedStyle(el).color);
					readings[`${name} at ${accent}`] = contrast(over([r, g, b, a * faded], page), page);
				}
				foot.remove();
			}
			expectFloor(4.5, readings);
		},
	);
});

it.each([...THEMES, "Dark-Accent"])(
	"the focus outline reads at 3:1 in a server folder too, whatever the accent (%s)",
	(theme) => {
		const readings: Record<string, number> = {};
		for (const accent of ACCENTS) {
			use(theme, accent);
			const folder = document.createElement("div");
			folder.className = "folder-div";
			const icon = document.createElement("button");
			folder.append(icon);
			document.body.append(folder);
			focusByKey(icon);
			const ring = rgba(getComputedStyle(icon).outlineColor);
			const fill = rgba(getComputedStyle(folder).backgroundColor);
			folder.remove();
			const backdrop = over(fill, themeColor("--servers-bg"));
			readings[`${theme} at ${accent}`] = contrast(ring, backdrop);
		}
		expectFloor(3, readings);
	},
);

// TASK-327.
describe.each([...THEMES, "Dark-Accent"])("polls and forum tags in the %s theme", (theme) => {
	const STILL = "<style>* { transition: none !important; }</style>";

	/** A poll someone voted in, drawn by the message itself: 3 votes to 7. */
	function poll() {
		const {channel, localuser} = messageIn("@me");
		Object.assign(localuser, {
			user: {id: "me"},
			userMap: new Map(),
			subToPollUpdate: () => {},
		});
		const message = Object.assign(Object.create(Message.prototype), {
			mentions: new Set<string>(),
			id: "500",
			flags: 0,
			author: {id: "300", username: "Someone"},
			owner: channel,
			headers: {},
			reactions: [],
			embeds: [],
			attachments: [],
			stickers: [],
			edited_timestamp: null,
			content: {
				makeHTML: () => document.createElement("div"),
				rawString: "",
				textContent: "",
				onUpdate: () => {},
			},
			poll: {
				question: {text: "Which day?"},
				answers: [
					{answer_id: 1, poll_media: {text: "A long answer that fills the whole row of the poll"}},
					{answer_id: 2, poll_media: {text: "No"}},
				],
				expiry: new Date(Date.now() + 86_400_000).toISOString(),
				allow_multiselect: false,
				results: {
					is_finalized: false,
					answer_counts: [
						{id: 1, count: 3, me_voted: true},
						{id: 2, count: 7, me_voted: false},
					],
				},
			},
		}) as InstanceType<typeof Message>;
		document.body.innerHTML = `${STILL}<div id="page" style="background: var(--primary-bg); width: 340px"></div>`;
		const div = document.createElement("div");
		document.querySelector("#page")!.append(div);
		message.generateMessage(undefined, false, div);
		return div;
	}
	/** What fills an answer's row beside its bar, and every colour the bar is painted with. */
	function rowFills(area: Element) {
		const row = fillOf(area);
		const bars = getComputedStyle(area)
			.backgroundImage.split("linear-gradient(")
			.slice(1)
			.map((bar) => over(rgba(bar.match(/(?:rgba?|color|oklab)\([^()]*\)/)![0]), row));
		return {row, bars};
	}

	it("a poll's text reads at 4.5:1 on its bars and beside them", () => {
		const readings: Record<string, number> = {};
		for (const accent of ACCENTS) {
			use(theme, accent);
			const div = poll();
			for (const plain of [".pollBody h3", ".pollBody > span"]) {
				readings[`${plain}, ${accent}`] = labelContrast(div.querySelector(plain)!);
			}
			const area = div.querySelector(".answerArea")!;
			const {row, bars} = rowFills(area);
			expect(bars.length).toBeGreaterThan(0);
			for (const [name, text] of Object.entries({
				answer: area.querySelector("span")!,
				count: area.querySelector(".countpollspan")!,
			})) {
				const color = rgba(getComputedStyle(text).color);
				readings[`${name} beside the bar, ${accent}`] = contrast(color, row);
				// The last one drawn lies under the whole text.
				readings[`${name} on the bar, ${accent}`] = contrast(color, bars.at(-1)!);
			}
		}
		expectFloor(4.5, readings);
	});

	it("a poll's bar has an edge at 3:1 to its row", () => {
		const readings: Record<string, number> = {};
		for (const accent of ACCENTS) {
			use(theme, accent);
			const {row, bars} = rowFills(poll().querySelector(".answerArea")!);
			readings[accent] = Math.max(...bars.map((bar) => contrast(bar, row)));
		}
		expectFloor(3, readings);
	});

	it("a poll's bar ends at the answer's share of the votes", () => {
		use(theme, ACCENTS[0]);
		const sizes = [...poll().querySelectorAll(".answerArea")].map((area) =>
			getComputedStyle(area)
				.backgroundSize.split(", ")
				// The row's own colour is a layer too, with no size.
				.filter((size) => size !== "auto")
				.map((size) => size.split(" ")[0]),
		);
		expect(sizes).toEqual([
			["30%", "30%"],
			["70%", "70%"],
		]);
	});

	it("a long answer wraps clear of its count", () => {
		use(theme, ACCENTS[0]);
		const area = poll().querySelector(".answerArea")!;
		const answer = area.querySelector("span")!.getBoundingClientRect();
		const count = area.querySelector(".countpollspan")!.getBoundingClientRect();
		const box = area.querySelector("input")!.getBoundingClientRect();
		expect(answer.right).toBeLessThanOrEqual(count.left);
		expect(count.right).toBeLessThanOrEqual(box.left);
	});

	/** The tag list of a post, "Bug" picked and "Docs" not, on one of the fills it's used on. */
	function tags(fill: string) {
		const parent = Object.create(Channel.prototype) as InstanceType<typeof Channel>;
		parent.availableTags = [
			new Tag({id: "t1", name: "Bug", moderated: false}, parent),
			new Tag({id: "t2", name: "Docs", moderated: false}, parent),
		];
		const post = Object.assign(Object.create(Channel.prototype), {
			id: "th1",
			headers: {},
			appliedTags: ["t1"],
			parent,
			owner: {info: {api: "http://tags.test/api/v9"}},
			hasPermission: () => true,
		}) as InstanceType<typeof Channel>;
		post.editTags();
		const list = document.querySelector(".forumTagSelect")!;
		document.body.innerHTML = `${STILL}<div id="page" style="background: var(${fill})"></div>`;
		document.querySelector("#page")!.append(list);
		const [picked, other] = list.querySelectorAll<HTMLElement>(".forumTag");
		return {picked, other};
	}

	it("a forum tag, picked or not, reads at 4.5:1 and shows which it is", async () => {
		const labels: Record<string, number> = {};
		const marks: Record<string, number> = {};
		for (const accent of ACCENTS) {
			for (const fill of ["--primary-bg", "--secondary-bg", "--channels-bg"]) {
				use(theme, accent);
				const {picked, other} = tags(fill);
				for (const [name, tag] of Object.entries({picked, other})) {
					const read = (state: string) => {
						labels[`${name} ${state} on ${fill}, ${accent}`] = labelContrast(tag);
						if (name === "other") return;
						// Not by colour alone: a mark the other tag hasn't got.
						const mark = getComputedStyle(tag, "::before");
						const seen = parseFloat(mark.width) > 0 ? rgba(mark.backgroundColor) : fillOf(tag);
						marks[`${state} on ${fill}, ${accent}`] = contrast(seen, fillOf(tag));
					};
					read("at rest");
					tag.focus({focusVisible: true} as FocusOptions);
					read("in focus");
					tag.blur();
					if (accent !== ACCENTS[0]) continue;
					await userEvent.hover(tag);
					expect(tag.matches(":hover")).toBe(true);
					read("under the pointer");
					await userEvent.unhover(tag);
				}
				expect(getComputedStyle(other, "::before").content).toBe("none");
				expect(picked.getBoundingClientRect().height).toBeGreaterThanOrEqual(24);
			}
		}
		expect.soft(Object.keys(marks)).toHaveLength(3 * (2 * ACCENTS.length + 1));
		expect
			.soft(Object.values(marks).filter((ratio) => ratio < 3).length, "marks under 3:1")
			.toBe(0);
		expectFloor(4.5, labels);
	});
});

// TASK-406: secondary accent, nav icon, paired rows, and primary buttons across all themes.
describe.each([...THEMES, "Dark-Accent"])(
	"secondary accent and primary buttons in the %s theme",
	(theme) => {
		it("keeps --accent-secondary-edge at 3:1 on panels, selected rows, and own reactions", () => {
			const readings: Record<string, number> = {};
			for (const [primary, secondary] of ACCENT_PAIRS) {
				use(theme, primary, secondary);
				const edge = themeColor("--accent-secondary-edge");
				for (const surface of [
					"--primary-bg",
					"--secondary-bg",
					"--reaction-reacted-bg",
					"--channel-selected",
				]) {
					const bg = themeColor(surface);
					readings[`${primary}/${secondary} on ${surface}`] = contrast(edge, bg);
				}
			}
			expectFloor(3, readings);
		});

		it("keeps --icon at 3:1 on --blank-bg across all primaries", () => {
			const readings: Record<string, number> = {};
			for (const accent of ACCENTS) {
				use(theme, accent);
				readings[accent] = contrast(themeColor("--icon"), themeColor("--blank-bg"));
			}
			expectFloor(3, readings);
		});

		it("keeps .mentioned and .replying text/soft/link at 4.5:1 for all primary/secondary pairs", () => {
			const readings: Record<string, number> = {};
			for (const [primary, secondary] of ACCENT_PAIRS) {
				use(theme, primary, secondary);
				const page = themeColor("--primary-bg");
				const find = mount(
					`<div class="messagediv mentioned"></div><div class="messagediv replying"></div>`,
				);
				for (const cls of [".mentioned", ".replying"]) {
					const backdrop = over(rgba(getComputedStyle(find(cls)).backgroundColor), page);
					for (const token of ["--primary-text", "--primary-text-soft", "--link"]) {
						readings[`${cls} ${token} (${primary}/${secondary})`] = contrast(
							themeColor(token),
							backdrop,
						);
					}
				}
			}
			expectFloor(4.5, readings);
		});

		it("keeps secondary edge distinct on every secondary pick", () => {
			const readings: Record<string, number> = {};
			for (const secondary of SECONDARIES) {
				use(theme, "#8B6CF6", secondary);
				readings[secondary] = contrast(
					themeColor("--accent-secondary-edge"),
					themeColor("--primary-bg"),
				);
			}
			expectFloor(3, readings);
		});

		it("keeps verify-email primary and BetMidrash auth submit buttons at 4.5:1 at rest and hover/focus", async () => {
			const readings: Record<string, number> = {};
			for (const [primary, secondary] of ACCENT_PAIRS) {
				use(theme, primary, secondary);
				const find = mount(
					`<div class="verifyEmailActions"><button type="button" class="primary">Resend</button></div>` +
						`<div class="dialogModal"><div class="authBrand"></div><form class="FormSettings"><button type="submit">Login</button></form></div>`,
				);
				const targets: [string, HTMLElement][] = [
					[".verifyEmailActions button.primary", find(".verifyEmailActions button.primary")],
				];
				if (
					theme === "BetMidrash" ||
					theme === "BetMidrash-Light" ||
					theme === "BetMidrash-AMOLED"
				) {
					targets.push([".dialogModal auth submit", find(".dialogModal .FormSettings > button")]);
				}
				for (const [name, btn] of targets) {
					readings[`${name} rest (${primary}/${secondary})`] = labelContrast(btn);
					focusByKey(btn);
					readings[`${name} focus (${primary}/${secondary})`] = labelContrast(btn);
					btn.blur();
					if (primary === "#8B6CF6" && secondary === "#F5A623") {
						await userEvent.hover(btn);
						expect(btn.matches(":hover"), name).toBe(true);
						readings[`${name} hover`] = labelContrast(btn);
						await userEvent.unhover(btn);
					}
				}
			}
			expectFloor(4.5, readings);
		});

		it("routes native controls and selection markers through --focus across primaries", () => {
			for (const primary of ["#8B6CF6", "#1A9E8F", "#000000"]) {
				use(theme, primary);
				const focus = themeColor("--focus");
				const find = mount(
					`<input type="checkbox" id="cb" />` +
						`<input type="radio" id="rb" />` +
						`<input type="range" id="rg" />` +
						`<progress id="pr" value="50" max="100"></progress>` +
						`<div class="Mplayer"><input type="range" id="mp" /></div>` +
						`<div class="selectSheetRow selectSheetSelected">` +
						`<input type="checkbox" class="selectSheetMarker" id="smCb" />` +
						`<span class="selectSheetMarker" id="smSpan"></span>` +
						`</div>`,
				);
				for (const sel of ["#cb", "#rb", "#rg", "#pr", "#mp", "#smCb"]) {
					const raw = getComputedStyle(find(sel)).accentColor;
					expect(raw, `${sel} accent-color is set at ${primary}`).not.toBe("auto");
					expect(rgba(raw), `${sel} accent-color at ${primary}`).toEqual(focus);
				}
				expect(
					rgba(getComputedStyle(find("#smSpan")).borderTopColor),
					`#smSpan border-color at ${primary}`,
				).toEqual(focus);
			}
		});

		it("keeps filled primary buttons at a >= 3:1 visible edge even at black/near-black primary", () => {
			const readings: Record<string, number> = {};
			for (const [primary, secondary] of ACCENT_PAIRS) {
				use(theme, primary, secondary);
				const find = mount(
					`<div id="verifyHost" style="background: var(--secondary-bg)" class="verifyEmailActions">` +
						`<button type="button" class="primary">Resend</button></div>` +
						`<div id="botHost" style="background: var(--primary-bg)">` +
						`<button type="button" class="interButton buttonPrimary">Go</button></div>` +
						`<div id="authHostCard" class="dialogModal" style="background: var(--card-bg)">` +
						`<div class="authBrand"></div><form class="FormSettings"><button type="submit">Login</button></form></div>` +
						`<div id="authHostSec" class="dialogModal" style="background: var(--secondary-bg)">` +
						`<div class="authBrand"></div><form class="FormSettings"><button type="submit">Login</button></form></div>`,
				);
				const targets: [string, HTMLElement, HTMLElement][] = [
					[
						".verifyEmailActions button.primary",
						find(".verifyEmailActions button.primary"),
						find("#verifyHost"),
					],
					[".buttonPrimary", find(".buttonPrimary"), find("#botHost")],
				];
				if (
					theme === "BetMidrash" ||
					theme === "BetMidrash-Light" ||
					theme === "BetMidrash-AMOLED"
				) {
					targets.push(
						[
							"auth submit on --card-bg",
							find("#authHostCard .FormSettings > button"),
							find("#authHostCard"),
						],
						[
							"auth submit on --secondary-bg",
							find("#authHostSec .FormSettings > button"),
							find("#authHostSec"),
						],
					);
				}
				for (const [name, btn, host] of targets) {
					const cs = getComputedStyle(btn);
					expect(cs.borderTopStyle, `${name} (${primary}/${secondary}) style`).toBe("solid");
					expect(
						parseFloat(cs.borderTopWidth),
						`${name} (${primary}/${secondary}) width`,
					).toBeGreaterThanOrEqual(1);
					const hostBg = fillOf(host);
					readings[`${name} (${primary}/${secondary})`] = contrast(
						over(rgba(cs.borderTopColor), hostBg),
						hostBg,
					);
				}
			}
			expectFloor(3, readings);
		});
	},
);
