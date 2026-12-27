import {Localuser} from "./localuser.js";
import {Channel} from "./channel.js";
import {Emoji} from "./emoji.js";
import type {Guild} from "./guild.js";
import {I18n} from "./i18n.js";
import {Dialog} from "./settings.js";
import {Contextmenu} from "./contextmenu.js";
import {externalUrl, isLoopback} from "./utils/netUtils.js";
import {fieldAt} from "./utils/inputTarget.js";
import {showChatOnOpen} from "./utils/phoneLayout.js";
import {readItem, saveSetting} from "./utils/storage/settingOverlay.js";
import {TLDS} from "./utils/tlds.js";
import {instanceAddress, instanceLabel} from "./utils/instanceLabel.js";
import {
	getDefaultInstanceUrl,
	getStringURLMap,
	isDefaultInstance,
	pickedInstance,
} from "./utils/utils.js";

// The trusted-hosts default before owner ruling 11-10 (TASK-18): the upstream short-link host.
const OLD_SHORT_LINK_DEFAULT = "*.sbar.fyi";
// Set by every save of the trusted list: a list saved since holds only the user's own picks.
const SHORT_LINK_DROPPED = "trustedDomainsShortLinkDropped";

const ESCAPE_CHARS = new Set("\\`{}[]()<>*_#+-.!|@");
const BULLET_CHARS = new Set("*+- ");
const LINK_END_CHARS = new Set("\\<>|[] \n(){}");
const TRAILING_LINK_PUNCTUATION = new Set(".,:;\"'");
/** Longest tail after "<t:" ("1234567890123456:R>"), with room to spare. */
const MAX_TIMESTAMP_TAIL = 32;
/**
 * How far past "<:" / "<a:" to look for the ">". Discord caps names at 32 chars but Spacebar sets
 * no limit, so this allows ~268-char names (":", a 30-digit id and ">" take the rest).
 */
const MAX_EMOJI_TAIL = 300;
const NUMBERS = new Set(["0", "1", "2", "3", "4", "5", "6", "7", "8", "9"]);
const ANGLE_INVALID = new Set([">", "<"]);
const ALLOWED_PROTOCOLS = new Set(["https:", "http:"]);
const GRAPHEME_SEG = new Intl.Segmenter("en-US", {granularity: "grapheme"});
// One emoji grapheme: a pictograph (with any skin tone, VS16 or ZWJ sequence after it), a flag
// or a keycap. Digits, letters and punctuation aren't.
const EMOJI_GRAPHEME =
	/^(?:\p{Extended_Pictographic}|\p{Regional_Indicator}{2}$|[\d#*]\uFE0F?\u20E3$)/u;
const CUSTOM_OR_SHORTCODE = /(<a?:[A-Za-z\d_]*:\d*>|:[A-Za-z\d_]+:)/u;
/** Discord shows a message of emoji alone at jumbo size up to this many emoji. */
const JUMBO_LIMIT = 30;

/** The emoji a message consists of (each a custom `<:name:id>`, a `:shortcode:` or one emoji),
 * or undefined when it holds anything else (letters, punctuation, symbols that aren't emoji) or
 * more than JUMBO_LIMIT of them: such a message renders at text size. */
function jumboTokens(txt: string): string[] | undefined {
	const tokens: string[] = [];
	// split with a capture group: the odd parts are the custom emoji and shortcodes.
	for (const [i, part] of txt.split(CUSTOM_OR_SHORTCODE).entries()) {
		if (i % 2) {
			tokens.push(part);
			continue;
		}
		for (const {segment} of GRAPHEME_SEG.segment(part)) {
			if (/^\s+$/u.test(segment)) continue;
			if (!EMOJI_GRAPHEME.test(segment)) return undefined;
			tokens.push(segment);
		}
	}
	return tokens.length && tokens.length <= JUMBO_LIMIT ? tokens : undefined;
}

/** Dots a reader takes for "." in an address, letters and digits among them (Arabic-Indic
 * zeros, the Latin sinological dot). */
const DOT_LOOKALIKES =
	/[\u3002\uff0e\uff61\ua4f8\u00b7\u30fb\u0701\u0702\u2027\u0660\u06f0\ua78f]/g;
/** A run of dot-joined labels, starting where no label character precedes it (a dot may:
 * "\u2026paypal.com" still holds paypal.com). */
const HOST_LIKE = /(?<![\p{L}\p{N}_-])(?:[\p{L}\p{N}_-]+\.)+[\p{L}\p{N}_-]+/gu;
/** "scheme://authority" anywhere in the words. Starts only where no scheme character precedes
 * it: a long run of letters is then scanned once, not once per position. */
const SCHEME_AUTHORITY = /(?<![a-z\d+.-])[a-z][a-z\d+.-]*:\/\/([^\s/?#]*)/giu;
/** Explicit bidi embeddings, overrides and isolates: what is drawn isn't what is checked. */
const BIDI_REORDER = /[\u202a-\u202e\u2066-\u2069]/u;
/** Weak directional marks common in Hebrew/Arabic text: rejected only alongside an address. */
const BIDI_MARKS = /[\u061c\u200e\u200f]/u;
/** What may sit between an address and a later host-like run that is still that address's
 * path ("example.com/docs/file.md"): an optional port, then path characters only. */
const PATH_GAP = /^(?::\d+)?[/?#][\p{L}\p{N}\-._~!$&'()*+,;=:@%/?#]*$/u;

/** The words as a reader's eye takes them. Invisible characters go first, so they can't sit
 * between a letter and what follows it; then any dash reads as "-", a dot lookalike or any other
 * non-ASCII punctuation or symbol between two letters as "." ("paypal∙com"), and a non-ASCII
 * space beside a dot vanishes ("paypal .com"); marks and control characters are dropped and
 * lookalike letters folded to their plain forms; line and other breaks stay spaces. */
export function asSeen(words: string) {
	return (
		words
			.replace(/[\p{Cf}\p{Default_Ignorable_Code_Point}]/gu, "")
			.replace(/\p{Pd}/gu, "-")
			.replace(DOT_LOOKALIKES, ".")
			.replace(/(?<=[\p{L}\p{N}\p{M}])(?![\x00-\x7f])[\p{P}\p{S}](?=[\p{L}\p{N}])/gu, ".")
			// Each run is matched once and kept or dropped by what touches it: a lookahead for the dot
			// would back off a long run one space at a time (quadratic).
			.replace(/[^\S\x00-\x7f]+/gu, (run, at: number, all: string) =>
				all[at - 1] === "." || all[at + run.length] === "." ? "" : run,
			)
			.replace(/[\s\u0085]/gu, " ")
			.normalize("NFKD")
			.replace(/[\p{M}\p{Cc}]/gu, "")
			.normalize("NFKC")
			.replace(DOT_LOOKALIKES, ".")
	);
}

/** A hostname as compared: lowercase, no trailing dot, no leading "www.". */
function siteHost(hostname: string) {
	return hostname
		.toLowerCase()
		.replace(/\.$/, "")
		.replace(/^www\./, "");
}

/** The hostname "https://<host>" parses to, or undefined. */
function parsedHost(host: string) {
	return URL.canParse("https://" + host) ? new URL("https://" + host).hostname : undefined;
}

/** Whether a host-like run reads as an address: an IPv4 address, or a label after the first that
 * is not plain ASCII (a lookalike or a non-Latin domain: checked, never trusted to a list) or is
 * (or starts with) a delegated top-level domain. "Node.js" and "v1.2" aren't. */
function readsAsAddress(run: string) {
	const labels = run.split(".");
	if (labels.length === 4 && labels.every((l) => /^\d{1,3}$/.test(l))) return true;
	return labels.slice(1).some((label) => {
		if (/[^\x00-\x7f]/.test(label)) return true;
		const lead = label.match(/^\p{L}+/u)?.[0];
		return [label, lead].some((part) => {
			if (!part) return false;
			const ascii = parsedHost("x." + part)
				?.split(".")
				.pop();
			return ascii !== undefined && TLDS.has(ascii);
		});
	});
}

/**
 * Whether a masked link's shown words read as an address somewhere other than its target. Fails
 * closed: every address in the words, wherever it sits and whatever is glued to it, must name the
 * target's own host ("www." aside), and one that doesn't parse counts as another host. Only a
 * later run inside an already-checked address's own path passes. Words reordered by bidi
 * controls are rejected outright: the order drawn isn't the order checked.
 */
function namesOtherHost(words: string, target: string): boolean {
	if (BIDI_REORDER.test(words)) return true;
	const host = siteHost(new URL(target).hostname);
	const seen = asSeen(words);
	if (
		BIDI_MARKS.test(words) &&
		(seen.search(SCHEME_AUTHORITY) >= 0 || seen.search(HOST_LIKE) >= 0)
	) {
		return true;
	}
	for (const [, authority] of seen.matchAll(SCHEME_AUTHORITY)) {
		let named = authority.slice(authority.lastIndexOf("@") + 1).replace(/:\d*$/, "");
		// Trailing sentence punctuation, found in one backward pass ("https://example.com).").
		let end = named.length;
		while (end > 0 && /[\p{P}\p{S}]/u.test(named[end - 1])) end--;
		named = named.slice(0, end);
		const parsed = parsedHost(named);
		if (!named || parsed === undefined || siteHost(parsed) !== host) return true;
	}
	let pathFrom = -1;
	for (const match of seen.matchAll(HOST_LIKE)) {
		const run = match[0];
		const start = match.index;
		if (pathFrom >= 0 && PATH_GAP.test(seen.slice(pathFrom, start))) {
			pathFrom = start + run.length;
			continue;
		}
		// Past a break the path is over: later runs aren't measured from it again.
		pathFrom = -1;
		if (!readsAsAddress(run)) continue;
		const parsed = parsedHost(run);
		if (parsed === undefined || siteHost(parsed) !== host) return true;
		pathFrom = start + run.length;
	}
	return false;
}

let linkMenu: Contextmenu<string, void> | undefined;

function getLinkMenu() {
	if (!linkMenu) {
		linkMenu = new Contextmenu<string, void>("copyLink", true);
		linkMenu.addButton(
			() => I18n.copyRegLink(),
			function () {
				navigator.clipboard.writeText(this);
			},
			{group: "copyLink"},
		);
	}
	return linkMenu;
}

/** MarkDown's owner duck-types its model class: a Localuser declares `user`, a Guild declares
 * `roleids`, and the rest reads as a Channel. Structural on purpose — this module keeps its
 * Guild import type-only (guild.ts imports this module by value). */
function ownerIsGuild(owner: NonNullable<MarkDown["owner"]>): owner is Guild {
	return "roleids" in owner;
}

class MarkDown {
	static emoji?: typeof Emoji;
	txt: string;
	keep: boolean;
	stdsize: boolean;
	owner: Localuser | Channel | Guild | void;
	info: Localuser["info"] | void = undefined;
	/** Above 0 while a masked link's words render: no links or mentions inside them, so the
	 * words are never a second, different link. */
	private linkWordsDepth = 0;
	/** Whether "@everyone"/"@here" render as mentions. Anyone can type the words, so they only
	 * highlight where the ping is real: a message the server let ping everyone (asked when it
	 * renders, since the flag can arrive after the text), or the writer's own draft. */
	readonly everyoneChips: () => boolean;
	/** Whether these files, pasted into this text's box, go somewhere (the message box's draft).
	 * Any other box takes the text that came with them, as a plain text field does. */
	private readonly takesFiles: (files: File[]) => boolean;
	constructor(
		text: string | string[],
		owner: MarkDown["owner"],
		{
			keep = false,
			stdsize = false,
			everyoneChips = () => false,
			takesFiles = () => false,
		}: {
			keep?: boolean;
			stdsize?: boolean;
			everyoneChips?: () => boolean;
			takesFiles?: (files: File[]) => boolean;
		} = {},
	) {
		this.txt = typeof text === "string" ? text : text.join("");
		if (owner) {
			this.info = owner.info;
		}
		this.keep = keep;
		this.owner = owner;
		this.stdsize = stdsize;
		this.everyoneChips = everyoneChips;
		this.takesFiles = takesFiles;
	}
	/** A Guild owner must never read back as a Channel — this getter is kept as that
	 * routing's discrimination pin. */
	get channel() {
		if (!this.owner || "user" in this.owner || ownerIsGuild(this.owner)) return;
		return this.owner;
	}
	get guild(): Guild | void {
		if (!this.owner || "user" in this.owner) return;
		return ownerIsGuild(this.owner) ? this.owner : this.owner.guild;
	}
	get localuser() {
		if (!this.owner) return;
		if ("user" in this.owner) return this.owner;
		return this.owner.localuser;
	}
	get rawString() {
		return this.txt;
	}
	get textContent() {
		return this.makeHTML().textContent;
	}
	static getText() {
		return text;
	}
	static getCaretLength() {
		return caretLength;
	}
	/** Cap on distinct uncached `<@id>` lookups per rendered message. */
	static readonly MAX_MENTION_RESOLUTIONS = 100;
	private mentionResolutions?: Set<string>;
	makeHTML({keep = this.keep, stdsize = this.stdsize} = {}) {
		return this.markdown(this.txt, {keep, stdsize});
	}
	static _emojiMap: Map<string, {name: string; emoji: string}> | null = null;
	static getEmoji(name: string): {name: string; emoji: string} | undefined {
		// Before emoji.bin has loaded the list is empty (or unset): build the map on a later call.
		if (!this._emojiMap && this.emoji?.emojis?.length) {
			this._emojiMap = new Map();
			for (const group of this.emoji.emojis) {
				for (const e of group.emojis) {
					this._emojiMap.set(e.name, e);
				}
			}
		}
		return this._emojiMap?.get(name);
	}
	markdown(text: string | string[], opts: {keep?: boolean; stdsize?: boolean} = {}) {
		const owns = this.mentionResolutions === undefined;
		if (owns) this.mentionResolutions = new Set();
		try {
			return this.renderMarkdown(text, opts);
		} finally {
			if (owns) this.mentionResolutions = undefined;
		}
	}
	private renderMarkdown(text: string | string[], {keep = false, stdsize = false} = {}) {
		const txt = typeof text === "string" ? text : text.join("");
		if (!keep && !stdsize) {
			const span = document.createElement("span");
			span.classList.add("md-emoji", "bigemojiUni");

			const tokens = jumboTokens(txt);
			if (tokens) {
				let hasInvalid = false;
				for (const match of tokens) {
					const parts = match.match(/^<(a)?:\w+:(\d{10,30})>$/);
					if (parts) {
						const owner = this.guild ?? this.localuser;
						if (!owner) continue;
						const emoji = new Emoji(
							{name: match, id: parts[2], animated: Boolean(parts[1])},
							owner,
						);
						span.appendChild(emoji.getHTML(true, !keep));
						continue;
					} else if (match.match(/^:[A-Za-z\d_]+:$/)) {
						const emojiName = match.slice(1, -1);
						const systemEmoji = MarkDown.getEmoji(emojiName);
						if (systemEmoji) {
							const emoji = new Emoji({name: emojiName, emoji: systemEmoji.emoji}, undefined);
							span.appendChild(emoji.getHTML(true, !keep));
							continue;
						}
					} else if (!match.startsWith("<")) {
						span.append(match);
						continue;
					}
					hasInvalid = true;
					break;
				}
				if (!hasInvalid) {
					return span;
				}
			}
		}
		const span = document.createElement("span");
		let current = document.createElement("span");
		function appendcurrent() {
			if (current.innerHTML !== "") {
				span.append(current);
				current = document.createElement("span");
			}
		}
		function getCurLast(): Node | undefined {
			const nodes = span.childNodes;
			return nodes[nodes.length - 1];
		}
		/** Where the words of the last masked link shown as plain source end. */
		let rejectedUntil = -1;
		/** A one-line preview keeps the words of separate lines apart: a space before the next
		 * line, unless nothing came before it or the text already ends in one. */
		const needsPreviewGap = () => {
			const before = (span.textContent ?? "") + (current.textContent ?? "");
			return before !== "" && !before.endsWith(" ");
		};
		/** Whether the newline at `at` comes right after a code block, which already ends its line. */
		const endsLine = (at: number) =>
			getCurLast() instanceof HTMLPreElement && !current.textContent && txt[at - 1] === "`";
		for (let i = 0; i < txt.length; i++) {
			if (txt[i] === "\n" || i === 0) {
				// A leading newline is a line break like any other: its line's marker is the one after it.
				let first = i === 0 && txt[0] !== "\n";
				if (first) {
					i--;
				}
				let element: HTMLElement = document.createElement("span");
				let keepys = "";
				let toEnd = false;
				// Read before `i` moves past a line's marker.
				const afterBlock = endsLine(i);

				if (!keep && txt[i + 1] === "#") {
					if (txt[i + 2] === "#") {
						if (txt[i + 3] === "#" && txt[i + 4] === " ") {
							element = document.createElement("h3");
							keepys = "### ";
							i += 5;
						} else if (txt[i + 3] === " ") {
							element = document.createElement("h2");
							element.classList.add("h2md");
							keepys = "## ";
							i += 4;
						}
					} else if (txt[i + 2] === " ") {
						element = document.createElement("h1");
						keepys = "# ";
						i += 3;
					}
				} else if (txt.startsWith(">>> ", i + 1)) {
					// A ">>> " block quote runs to the end of the message. It needs a space: a newline
					// or tab after ">>>" would be eaten when the composer sends the text.
					element = document.createElement("div");
					const line = document.createElement("div");
					line.classList.add("quoteline");
					element.append(line);
					element.classList.add("quote");
					keepys = ">>> ";
					i += 5;
					toEnd = true;
				} else if (txt[i + 1] === ">" && txt[i + 2] === " ") {
					element = document.createElement("div");
					const line = document.createElement("div");
					line.classList.add("quoteline");
					element.append(line);
					element.classList.add("quote");
					keepys = "> ";
					i += 3;
				} else if (txt[i + 1] === "-" && txt[i + 2] === "#" && txt[i + 3] === " ") {
					element = document.createElement("small");
					element.classList.add("subtext");
					keepys = "-# ";
					i += 4;
				}
				if (keepys) {
					if (stdsize && needsPreviewGap()) {
						current.textContent += " ";
					}
					appendcurrent();
					// The composer keeps the break after a block: it is the newline the text sends.
					if (!first && !stdsize && (keep || !afterBlock)) {
						span.appendChild(document.createElement("br"));
					}
					const start = i;
					for (; i < txt.length && (toEnd || txt[i] !== "\n"); i++) {}
					const build = txt.slice(start, i);
					if (stdsize) {
						element = document.createElement("span");
					}
					if (keep) {
						element.append(keepys);
					}
					try {
						element.appendChild(this.markdown(build, {keep, stdsize}));
					} catch (e) {
						// Show the line's own text rather than lose it (this used to drop it silently).
						console.error("markdown: couldn't render a line", e);
						element.append(build);
					}
					span.append(element);
					i -= 1;
					continue;
				}
				if (BULLET_CHARS.has(txt[i + 1])) {
					let list = document.createElement("ul");
					let depth = 0;
					while (true) {
						let j = i + 1;
						let build = "";
						for (; txt[j] === " "; j++) {
							build += txt[j];
						}
						build += txt[j];
						j++;
						build += txt[j];
						j++;
						const match = build.match(/( *)[+*-] $/);
						if (match) {
							const start = j;
							for (; j < txt.length && txt[j] !== "\n"; j++) {}
							const arr = txt.slice(start, j);
							i = j;
							const line = this.markdown(arr, {keep, stdsize});
							if (keep) {
								if (!first) {
									current.textContent += "\n";
								} else {
									first = false;
								}
								current.textContent += build;
								appendcurrent();
								span.append(line);
								depth = 2;
							} else {
								const curDepth = 0 | (match[1].length / 2);
								if (curDepth > depth) {
									depth++;
									const newlist = document.createElement("ul");
									list.append(newlist);
									list = newlist;
								} else {
									while (curDepth < depth) {
										depth--;
										list = list.parentElement as HTMLUListElement;
									}
								}
								const li = document.createElement("li");
								li.append(line);
								list.append(li);
							}
						} else {
							break;
						}
						if (!txt[j]) {
							break;
						}
					}
					if (depth !== 0 || list.children.length) {
						if (!keep) {
							while (0 < depth) {
								depth--;
								list = list.parentElement as HTMLUListElement;
							}
							appendcurrent();
							span.append(list);
						}
						i--;
						continue;
					}
				}
				if (first) {
					i++;
				}
			}
			if (txt[i] === "\\") {
				if (ESCAPE_CHARS.has(txt[i + 1])) {
					if (keep) {
						current.textContent += txt[i];
					}
					current.textContent += txt[i + 1];
					i++;
					continue;
				}
			}
			if (txt[i] === "\n") {
				if (!stdsize) {
					const last = getCurLast();
					if (last instanceof HTMLElement && last.contentEditable === "false") {
						span.append(document.createElement("span"));
					}
					appendcurrent();
					if (keep) {
						span.append(new Text("\n"));
					} else if (!endsLine(i)) {
						span.append(document.createElement("br"));
					}
				} else if (needsPreviewGap()) {
					current.textContent += " ";
				}
				continue;
			}
			if (txt[i] === "`") {
				let count = 1;
				if (txt[i + 1] === "`") {
					count++;
					if (txt[i + 2] === "`") {
						count++;
					}
				}
				let build = "";
				if (keep) {
					build += "`".repeat(count);
				}
				let find = 0;
				let j = i + count;
				let init = true;
				// A ``` block's first word is a language tag only when a newline ends it (Discord's
				// rule): "```hello world```" is all content. Held here until that's known.
				let lang = "";
				for (; txt[j] !== undefined && (txt[j] !== "\n" || count === 3) && find !== count; j++) {
					if (txt[j] === "`") {
						find++;
					} else {
						if (find !== 0) {
							if (init && count === 3) lang += "`".repeat(find);
							else build += "`".repeat(find);
							find = 0;
						}
						if (init && count === 3) {
							if (txt[j] === "\n") {
								init = false;
								if (keep) build += lang + "\n";
							} else if (txt[j] === " ") {
								init = false;
								build += lang + " ";
							} else {
								lang += txt[j];
							}
							continue;
						}
						build += txt[j];
					}
				}
				if (init) build += lang;
				if (stdsize) {
					build = build.replaceAll("\n", "");
				}
				if (find === count) {
					appendcurrent();
					i = j;
					if (keep) {
						build += "`".repeat(find);
					}
					if (count !== 3 && !stdsize) {
						const samp = document.createElement("samp");
						samp.textContent = build;
						span.appendChild(samp);
					} else {
						const pre = document.createElement("pre");
						if (build.at(-1) === "\n") {
							build = build.substring(0, build.length - 1);
						}
						// The newline after the block stays in the text: it starts the next line (a quote or
						// heading there is recognised), and the composer sends it. A sent message draws no
						// break for it, since the block already ends its line (see endsLine).
						pre.textContent = build;
						span.appendChild(pre);
					}
					i--;
					continue;
				}
			}

			if (txt[i] === "*") {
				let count = 1;
				if (txt[i + 1] === "*") {
					count++;
					if (txt[i + 2] === "*") {
						count++;
					}
				}
				let build = "";
				let find = 0;
				let j = i + count;
				for (; txt[j] !== undefined && find !== count; j++) {
					if (txt[j] === "*") {
						find++;
					} else {
						if (find !== 0) {
							build += "*".repeat(find);
							find = 0;
						}
						build += txt[j];
					}
				}
				if (find === count && (count != 1 || txt[i + 1] !== " ")) {
					appendcurrent();
					i = j;

					const stars = "*".repeat(count);
					if (count === 1) {
						const i = document.createElement("i");
						if (keep) {
							i.append(stars);
						}
						i.appendChild(this.markdown(build, {keep, stdsize}));
						if (keep) {
							i.append(stars);
						}
						span.appendChild(i);
					} else if (count === 2) {
						const b = document.createElement("b");
						if (keep) {
							b.append(stars);
						}
						b.appendChild(this.markdown(build, {keep, stdsize}));
						if (keep) {
							b.append(stars);
						}
						span.appendChild(b);
					} else {
						const b = document.createElement("b");
						const i = document.createElement("i");
						if (keep) {
							b.append(stars);
						}
						b.appendChild(this.markdown(build, {keep, stdsize}));
						if (keep) {
							b.append(stars);
						}
						i.appendChild(b);
						span.appendChild(i);
					}
					i--;
					continue;
				}
			}

			if (txt[i] === "_") {
				let count = 1;
				if (txt[i + 1] === "_") {
					count++;
					if (txt[i + 2] === "_") {
						count++;
					}
				}
				let build = "";
				let find = 0;
				let j = i + count;
				for (; txt[j] !== undefined && find !== count; j++) {
					if (txt[j] === "_") {
						find++;
					} else {
						if (find !== 0) {
							build += "_".repeat(find);
							find = 0;
						}
						build += txt[j];
					}
				}
				if (
					find === count &&
					(count != 1 || txt[j] === " " || txt[j] === "\n" || txt[j] === undefined)
				) {
					appendcurrent();
					i = j;
					const underscores = "_".repeat(count);
					if (count === 1) {
						const i = document.createElement("i");
						if (keep) {
							i.append(underscores);
						}
						i.appendChild(this.markdown(build, {keep, stdsize}));
						if (keep) {
							i.append(underscores);
						}
						span.appendChild(i);
					} else if (count === 2) {
						const u = document.createElement("u");
						if (keep) {
							u.append(underscores);
						}
						u.appendChild(this.markdown(build, {keep, stdsize}));
						if (keep) {
							u.append(underscores);
						}
						span.appendChild(u);
					} else {
						const u = document.createElement("u");
						const i = document.createElement("i");
						if (keep) {
							i.append(underscores);
						}
						i.appendChild(this.markdown(build, {keep, stdsize}));
						if (keep) {
							i.append(underscores);
						}
						u.appendChild(i);
						span.appendChild(u);
					}
					i--;
					continue;
				}
			}

			if (txt[i] === "~" && txt[i + 1] === "~") {
				const count = 2;
				let build = "";
				let find = 0;
				let j = i + 2;
				for (; txt[j] !== undefined && find !== count; j++) {
					if (txt[j] === "~") {
						find++;
					} else {
						if (find !== 0) {
							build += "~".repeat(find);
							find = 0;
						}
						build += txt[j];
					}
				}
				if (find === count) {
					appendcurrent();
					i = j - 1;
					const tildes = "~~";
					if (count === 2) {
						const s = document.createElement("s");
						if (keep) {
							s.append(tildes);
						}
						s.appendChild(this.markdown(build, {keep, stdsize}));
						if (keep) {
							s.append(tildes);
						}
						span.appendChild(s);
					}
					continue;
				}
			}
			if (txt[i] === "|" && txt[i + 1] === "|") {
				const count = 2;
				let build = "";
				let find = 0;
				let j = i + 2;
				for (; txt[j] !== undefined && find !== count; j++) {
					if (txt[j] === "|") {
						find++;
					} else {
						if (find !== 0) {
							build += "|".repeat(find);
							find = 0;
						}
						build += txt[j];
					}
				}
				if (find === count) {
					appendcurrent();
					i = j - 1;
					const pipes = "||";
					if (count === 2) {
						const j = document.createElement("j");
						if (keep) {
							j.append(pipes);
						}
						j.appendChild(this.markdown(build, {keep, stdsize}));
						j.classList.add("spoiler");
						j.onclick = MarkDown.unspoil;
						if (keep) {
							j.click();
						}
						if (keep) {
							j.append(pipes);
						}
						span.appendChild(j);
					}
					continue;
				}
			}
			if (
				!keep &&
				!this.linkWordsDepth &&
				txt[i] === "h" &&
				txt[i + 1] === "t" &&
				txt[i + 2] === "t" &&
				txt[i + 3] === "p"
			) {
				let j = i + 4;
				while (j < txt.length && !LINK_END_CHARS.has(txt[j])) j++;
				let build = txt.slice(i, j);
				// Trailing punctuation belongs to the sentence, not the link (Discord's rule).
				while (build.length > "http".length && TRAILING_LINK_PUNCTUATION.has(build.at(-1)!)) {
					build = build.slice(0, -1);
					j--;
				}
				// Only web links: "httpx://", "http+foo:" and "http:foo" parse as URLs but aren't ones.
				if (
					/^https?:\/\//.test(build) &&
					URL.canParse(build) &&
					ALLOWED_PROTOCOLS.has(new URL(build).protocol)
				) {
					appendcurrent();
					const a = document.createElement("a");
					getLinkMenu().bindContextmenu(a, build);
					//a.href=build;

					a.textContent = build;
					if (!stdsize) {
						const replace = MarkDown.safeLink(a, build, this.localuser);
						if (replace) {
							a.textContent = replace;
							a.classList.add("mentionMD");
						}
						a.target = "_blank";
						a.rel = "noopener noreferrer";
					}

					i = j - 1;
					span.appendChild(a);
					continue;
				}
			}
			if (txt[i] === "@" && !this.linkWordsDepth && this.everyoneChips()) {
				let j = i + 1;
				let everyone = true;
				for (const char of "everyone") {
					if (char !== txt[j]) {
						everyone = false;
						break;
					}
					j++;
				}
				let here = false;
				if (!everyone) {
					here = true;
					for (const char of "here") {
						if (char !== txt[j]) {
							here = false;
							break;
						}
						j++;
					}
				}
				if (everyone || here) {
					i = j - 1;
					const mention = document.createElement("span");
					mention.classList.add("mentionMD");
					mention.contentEditable = "false";
					mention.textContent = everyone ? "@everyone" : "@here";
					appendcurrent();
					span.appendChild(mention);
					mention.setAttribute("real", everyone ? `@everyone` : "@here");
					continue;
				}
			}
			if (txt[i] === "<") {
				if ((txt[i + 1] === "@" || txt[i + 1] === "#") && this.localuser && !this.linkWordsDepth) {
					let id = "";
					const role = txt[i + 1] === "@" && txt[i + 2] === "&";
					// <@!id> is the older nickname form of a user mention, which bots still send.
					const nick = txt[i + 1] === "@" && txt[i + 2] === "!";
					let j = i + 2 + +(role || nick);
					for (; txt[j] !== undefined; j++) {
						const char = txt[j];
						if (!NUMBERS.has(char)) {
							break;
						}
						id += char;
					}

					if (txt[j] === ">" && id) {
						appendcurrent();
						const last = getCurLast();
						if (
							last instanceof HTMLBRElement ||
							(last instanceof HTMLElement && last.contentEditable === "false")
						) {
							span.append(document.createElement("span"));
						}
						const mention = document.createElement("span");
						mention.classList.add("mentionMD");
						mention.contentEditable = "false";
						const char = txt[i + 1];
						i = j;
						switch (char) {
							case "@":
								if (role) {
									const guild = this.guild;
									if (guild) {
										const role = guild.roleids.get(id);
										if (role) {
											mention.textContent = `@${role.name}`;
											mention.style.color = `var(--role-${role.id})`;
										} else {
											mention.textContent = I18n.guild.unknownRole();
										}
									}
								} else {
									const resolvedIds = (this.mentionResolutions ??= new Set());
									// Any userMap miss (including bogus or negatively-cached IDs) counts toward
									// the 100-lookup cap too: pushing later real mentions past it in a hostile
									// message is an accepted trade-off.
									const cachedUser = this.localuser?.userMap.get(id);
									const canResolve =
										Boolean(cachedUser) ||
										resolvedIds.has(id) ||
										resolvedIds.size < MarkDown.MAX_MENTION_RESOLUTIONS;
									if (!canResolve) {
										mention.textContent = I18n.userping.unknown();
									} else {
										if (!cachedUser) resolvedIds.add(id);
										(async () => {
											mention.textContent = I18n.userping.resolving();
											try {
												const user = await this.localuser?.getUser(id);
												if (user) {
													mention.textContent = `@${user.name}`;
													const guild: null | Guild = this.guild ?? null;
													if (!keep && user.id !== "0") {
														user.bind(mention, guild, true, stdsize ? "none" : "left");
													}
													if (guild && user.id !== "0") {
														guild
															.resolveMember(user)
															.then((member) => {
																if (member) {
																	mention.textContent = `@${member.name}`;
																}
															})
															.catch((err) => {
																console.debug("resolveMember failed:", err);
															});
													}
												} else {
													mention.textContent = I18n.userping.unknown();
												}
											} catch {
												mention.textContent = I18n.userping.unknown();
											}
										})();
									}
								}
								break;
							case "#":
								const channel = this.localuser.channelids.get(id);
								if (channel) {
									mention.textContent = `#${channel.name}`;
									if (!keep && !stdsize) {
										mention.onclick = (_) => {
											if (!this.localuser) return;
											this.localuser.showChannel(id);
										};
									}
								} else {
									mention.textContent = I18n.channelping.unknown();
								}
								break;
						}
						span.appendChild(mention);
						mention.setAttribute("real", `<${char}${role ? "&" : ""}${id}>`);
						continue;
					}
				} else if (!this.linkWordsDepth) {
					let j = i + 1;
					let build = "";
					for (; txt[j] !== undefined; j++) {
						const char = txt[j];
						if (ANGLE_INVALID.has(char)) {
							break;
						}
						build += char;
					}
					if (URL.canParse(build) && txt[j] === ">") {
						const url = new URL(build);
						if (ALLOWED_PROTOCOLS.has(url.protocol)) {
							i = j;

							if (keep) {
								current.textContent += `<${build}>`;
							} else {
								appendcurrent();
								const a = document.createElement("a");
								getLinkMenu().bindContextmenu(a, build);
								a.textContent = build;
								if (!stdsize) {
									const text = MarkDown.safeLink(a, build, this.localuser);
									if (text) {
										a.textContent = text;
										a.classList.add("mentionMD");
									}
									a.target = "_blank";
									a.rel = "noopener noreferrer";
								}
								span.appendChild(a);
							}
							continue;
						}
					}
				}
			}
			if (txt[i] === "<" && txt[i + 1] === "t" && txt[i + 2] === ":") {
				// A timestamp is at most "<t:" + 16 digits + ":X>"; looking further for the ">" only
				// makes a run of "<t:" quadratic.
				const close = txt.slice(i + 3, i + 3 + MAX_TIMESTAMP_TAIL).indexOf(">");
				const found = close !== -1;
				const j = found ? i + 3 + close : txt.length;
				const build = txt.slice(i, j + 1);
				const parts = build.match(/^<t:([0-9]{1,16})(:([tTdDfFRS]))?>$/);

				if (found && parts) {
					appendcurrent();
					i = j;

					const dateInput = new Date(Number.parseInt(parts[1]) * 1000);
					let time = "";
					if (Number.isNaN(dateInput.getTime())) time = build;
					else {
						if (parts[3] === "d")
							time = dateInput.toLocaleString(I18n.locale, {
								day: "2-digit",
								month: "2-digit",
								year: "numeric",
							});
						else if (parts[3] === "D")
							time = dateInput.toLocaleString(I18n.locale, {
								day: "numeric",
								month: "long",
								year: "numeric",
							});
						else if (!parts[3] || parts[3] === "f")
							time =
								dateInput.toLocaleString(I18n.locale, {
									day: "numeric",
									month: "long",
									year: "numeric",
								}) +
								" " +
								dateInput.toLocaleString(I18n.locale, {
									hour: "2-digit",
									minute: "2-digit",
								});
						else if (parts[3] === "F")
							time =
								dateInput.toLocaleString(I18n.locale, {
									day: "numeric",
									month: "long",
									year: "numeric",
									weekday: "long",
								}) +
								" " +
								dateInput.toLocaleString(I18n.locale, {
									hour: "2-digit",
									minute: "2-digit",
								});
						else if (parts[3] === "t")
							time = dateInput.toLocaleString(I18n.locale, {
								hour: "2-digit",
								minute: "2-digit",
							});
						else if (parts[3] === "T")
							time = dateInput.toLocaleString(I18n.locale, {
								hour: "2-digit",
								minute: "2-digit",
								second: "2-digit",
							});
						else if (parts[3] === "S")
							time = dateInput.toLocaleString(I18n.locale, {
								year: "numeric",
								month: "2-digit",
								day: "2-digit",
								hour: "2-digit",
								minute: "2-digit",
								second: "2-digit",
							});
					}

					const timeElem = document.createElement("span");
					timeElem.setAttribute("real", build);
					timeElem.contentEditable = "false";
					timeElem.classList.add("markdown-timestamp");
					if (parts[3] === "R" && !Number.isNaN(dateInput.getTime())) {
						const ref = new WeakRef(timeElem);
						const callback = () => {
							const el = ref.deref();
							if (el) el.textContent = MarkDown.relTime(dateInput, callback);
						};
						callback();
					} else {
						timeElem.textContent = time;
					}
					span.appendChild(timeElem);
					continue;
				}
			}

			if (
				txt[i] === "<" &&
				(txt[i + 1] === ":" || (txt[i + 1] === "a" && txt[i + 2] === ":" && this.owner))
			) {
				const Emoji = MarkDown.emoji;
				// Bounded like timestamps: a custom emoji's name and id fit well inside the limit.
				const start = i + (txt[i + 1] === "a" ? 3 : 2);
				const close = txt.slice(start, start + MAX_EMOJI_TAIL).indexOf(">");
				const found = close !== -1;
				const j = found ? start + close : txt.length;
				const build = txt.slice(i, j + 1);

				if (found && Emoji) {
					const parts = build.match(/^<(a)?:\w+:(\d{10,30})>$/);
					if (parts && parts[2]) {
						appendcurrent();
						i = j;
						const isEmojiOnly = txt.trim() === build.trim() && !stdsize;
						const owner = this.guild ?? this.localuser;
						if (!owner) continue;
						const emoji = new Emoji(
							{name: build, id: parts[2], animated: Boolean(parts[1])},
							owner,
						);
						span.appendChild(emoji.getHTML(isEmojiOnly, !keep));

						continue;
					}
				}
			}

			if (txt[i] === ":") {
				const Emoji = MarkDown.emoji;
				let found = false;
				let build = "";
				let j = i + 1;
				for (; txt[j] !== void 0; j++) {
					if (txt[j] === ":") {
						found = true;
						break;
					}
					build += txt[j];
				}

				if (found && Emoji && build.length > 0) {
					const emojiName = build;
					const systemEmoji = MarkDown.getEmoji(emojiName);

					if (systemEmoji) {
						appendcurrent();
						i = j;
						const isEmojiOnly = txt.trim() === `:${emojiName}:` && !stdsize;
						const emoji = new Emoji({name: emojiName, emoji: systemEmoji.emoji}, undefined);
						span.appendChild(emoji.getHTML(isEmojiOnly, !keep));

						continue;
					}
				}
			}

			if (txt[i] == "[" && !keep && !this.linkWordsDepth && i > rejectedUntil) {
				// "[text](http...)": the first "]" must open "(http" and the first ")" after it closes.
				// indexOf, not a char-by-char string build: a run of "[" re-scans to the end each time.
				let partsFound = 0;
				const textEnd = txt.indexOf("]", i + 1);
				let j = textEnd;
				if (textEnd !== -1 && /^\(<?http[s:]/.test(txt.slice(textEnd + 1, textEnd + 8))) {
					j = txt.indexOf(")", textEnd + 1);
					if (j !== -1) partsFound = 2;
				}
				const build = partsFound === 2 ? txt.slice(i, j + 1) : "";
				if (partsFound === 2) {
					appendcurrent();

					const parts = build.match(
						/^\[(.+)\]\(<?(https?:[^)\s]+?)>?(?:\s+(?:"([^"]+)"|'([^']+)'|([^\)]+)))?\)$/,
					);
					if (parts) {
						const linkElem = document.createElement("a");

						let words: HTMLElement | undefined;
						if (URL.canParse(parts[2])) {
							this.linkWordsDepth++;
							try {
								words = this.markdown(parts[1], {keep, stdsize});
							} finally {
								this.linkWordsDepth--;
							}
							// Words that name another host than the target show as the plain
							// source (Discord's rule), so they can't pass for where it goes.
							if (namesOtherHost(words.textContent ?? "", parts[2])) {
								words = undefined;
								// A "[" inside rejected words stays text too: re-trying each one would
								// re-render the same words once per "[" (quadratic on a run of them).
								rejectedUntil = textEnd;
							}
						}
						if (words) {
							i = j;
							// A one-line preview shows the link's words, not a live link.
							linkElem.append(words);
							if (!stdsize) {
								MarkDown.safeLink(linkElem, parts[2], this.localuser, {masked: true});
								linkElem.target = "_blank";
								linkElem.rel = "noopener noreferrer";
							}
							// The real target comes first: the sender's title can't push it out of view.
							const title = parts[3] || parts[4] || parts[5];
							linkElem.title = parts[2] + (title ? "\n\n" + title : "");
							span.appendChild(linkElem);

							continue;
						}
					}
				}
			}
			current.textContent += txt[i];
		}
		appendcurrent();
		const last = getCurLast();
		if (last && last instanceof Text && last.textContent === "\n" && Error.prototype.stack === "") {
			span.append(current);
		}
		if (
			last &&
			last instanceof HTMLElement &&
			(last.contentEditable === "false" || last instanceof HTMLBRElement)
		) {
			span.append(current);
		}
		return span;
	}
	static relTime(date: Date, nextUpdate?: () => void): string {
		const r = Date.now() - +date;
		if (isNaN(r)) return "NaN";
		const up = r < 0;
		const time = Math.abs(r);

		const DAY = 86_400_000;
		const [unit, unitMs]: [Intl.RelativeTimeFormatUnit, number] =
			time >= 365 * DAY
				? ["year", 365 * DAY]
				: time >= 30 * DAY
					? ["month", 30 * DAY]
					: time >= DAY
						? ["day", DAY]
						: time >= 3_600_000
							? ["hour", 3_600_000]
							: time >= 60_000
								? ["minute", 60_000]
								: ["second", 1000];
		const count = Math.floor(time / unitMs);
		if (nextUpdate) {
			// The label changes with the count: a past time's count grows at the next whole
			// unit, a future time's shrinks once the part-unit remainder runs out. Clamped to
			// setTimeout's range (a delay past 2^31-1 ms fires at once, so callers that re-arm
			// from the callback spun).
			const into = time % unitMs;
			let delay = up ? into : unitMs - into;
			// A year isn't a whole number of 30-day months: a past time turns into "1 yr." first.
			if (!up && unit === "month") delay = Math.min(delay, 365 * DAY - time);
			setTimeout(nextUpdate, Math.min(Math.max(delay, 1000), 2 ** 31 - 1));
		}
		if (count === 0) {
			return new Intl.RelativeTimeFormat(I18n.locale, {numeric: "auto"}).format(0, "second");
		}
		const formatter = new Intl.RelativeTimeFormat(I18n.locale, {style: "short"});
		return formatter.format(up ? count : -count, unit);
	}
	static unspoil(e: any): void {
		e.currentTarget.classList.remove("spoiler");
		e.currentTarget.classList.add("unspoiled");
	}
	onUpdate: (upto: string, pre: boolean) => unknown = () => {};
	box = new WeakRef(document.createElement("div"));
	giveBox(box: HTMLDivElement, onUpdate: (upto: string, pre: boolean) => unknown = () => {}) {
		this.box = new WeakRef(box);
		this.onUpdate = onUpdate;
		let deadKeyPending = false;
		const gatherBoxContents = (isBackSpace: boolean) => {
			let content = MarkDown.gatherBoxText(box);
			if (content === "\n") content = "";
			// Against the text itself: a send or a channel switch changes it without going through here.
			if (content !== this.txt) {
				this.txt = content;
				this.boxupdate(undefined, undefined, undefined, isBackSpace);
				MarkDown.gatherBoxText(box);
			}
		};
		const scheduleGather = (isBackSpace = false) => {
			requestAnimationFrame(() => gatherBoxContents(isBackSpace));
		};
		box.addEventListener("keydown", (_) => {
			if (_.isComposing) return;
			if (_.key === "Dead") {
				deadKeyPending = true;
				return;
			}
			if (deadKeyPending) {
				deadKeyPending = false;
				scheduleGather();
			}
			if (_.key === "Enter" && !_.shiftKey) {
				const selection = window.getSelection() as Selection;
				if (!selection) return;
				const range = selection.getRangeAt(0);
				range.deleteContents();
				const node = document.createTextNode("\n");
				range.insertNode(node);
				range.setStartAfter(node);
				range.collapse(true);
				_.preventDefault();
				return;
			}
		});
		box.onkeyup = (_) => {
			if (_.isComposing || _.key === "Dead" || deadKeyPending) return;
			gatherBoxContents(_.key === "Backspace");
		};
		// A chip (a mention, or anything else rendered from raw text) goes in one press, as on
		// Discord. Android keyboards send no Backspace keydown, only this, so it covers every keyboard.
		// No isComposing guard, unlike the handlers above: Android keyboards can report composing
		// right after a chip, and real composing text beside the caret already rules a chip out.
		box.addEventListener("beforeinput", (e) => {
			const {inputType} = e as InputEvent;
			if (inputType !== "deleteContentBackward" && inputType !== "deleteContentForward") return;
			const chip = chipBesideCaret(box, inputType === "deleteContentBackward");
			if (!chip) return;
			e.preventDefault();
			chip.remove();
			gatherBoxContents(true);
		});
		box.addEventListener("input", (e) => {
			if ((e as InputEvent).isComposing || deadKeyPending) return;
			gatherBoxContents(false);
		});
		box.addEventListener("compositionend", () => {
			deadKeyPending = false;
			gatherBoxContents(false);
		});
		box.addEventListener("blur", () => {
			deadKeyPending = false;
		});
		box.onpaste = (_) => {
			if (!_.clipboardData) return;
			// A nested field (such as a command option <input>) handles its own paste natively.
			if (fieldAt(_.target) !== box) return;
			const types = Array.from(_.clipboardData.types);
			if (types.includes("Files") && this.takesFiles(Array.from(_.clipboardData.files))) {
				_.preventDefault();
				return;
			}
			// Only the plain text is read: markup can hide text (display:none, `real`, alt) that the
			// copied page never showed. A markup-only clipboard pastes nothing.
			const plain = types.includes("text/plain") ? _.clipboardData.getData("text/plain") : "";
			let txt = "";
			if (plain) {
				txt = MarkDown.pastedText(plain);
			} else {
				_.preventDefault();
				return;
			}
			_.preventDefault();
			const selection = window.getSelection();
			if (!selection || !selection.rangeCount) return;
			const range = selection.getRangeAt(0);
			range.deleteContents();
			const node = document.createTextNode(txt);
			range.insertNode(node);
			range.setStartAfter(node);
			range.collapse(true);
			selection.removeAllRanges();
			selection.addRange(range);
			this.txt = MarkDown.gatherBoxText(box);
			this.boxupdate(undefined, false, undefined);
		};
	}
	customBox?: [(arg1: string) => HTMLElement, (arg1: HTMLElement) => string];
	clearCustom() {
		this.customBox = undefined;
	}
	setCustomBox(
		stringToHTML: (arg1: string) => HTMLElement,
		HTMLToString = MarkDown.gatherBoxText.bind(MarkDown),
	) {
		this.customBox = [stringToHTML, HTMLToString];
	}
	boxEnabled = true;
	boxupdate(
		offset = 0,
		allowLazy = true,
		computedLength: void | number = undefined,
		backspace = false,
	) {
		if (!this.boxEnabled) return;
		const box = this.box.deref();
		if (!box) return;
		let restore: undefined | ((backspace: boolean) => void);
		if (this.customBox) {
			restore = saveCaretPosition(box, offset, this.customBox[1], computedLength);
		} else {
			restore = saveCaretPosition(
				box,
				offset,
				MarkDown.gatherBoxText.bind(MarkDown),
				computedLength,
			);
		}

		if (this.customBox) {
			// Measured: the only production customBox (the header search box) rebuilds in ~1µs,
			// while keep-mode machinery would cost at least a makeHTML per keystroke — more
			// than the rebuild it would guard.
			box.innerHTML = "";
			box.append(this.customBox[0](this.rawString));
		} else {
			const html = this.makeHTML({keep: true});
			const condition =
				html.childNodes.length == 1 &&
				html.childNodes[0].childNodes.length === 1 &&
				html.childNodes[0].childNodes[0];
			// Measured: a plain draft parses only (~40µs at 50 chars, ~3.8ms at the 2000 cap);
			// a tokened draft adds compare+replace (~1ms at 500 chars, ~3.6ms at the cap);
			// isEqualNode stays under 2µs. All inside one 16ms frame on the Deck — incremental
			// patching would cost more than the jank it could save.
			// Replace unless lazy keeping is allowed and the box is empty or already matches the render.
			if ((box.hasChildNodes() && !html.isEqualNode(box.childNodes[0])) || !allowLazy) {
				if (
					!(box.childNodes.length === 1 && box.childNodes[0] instanceof Text && condition) ||
					!allowLazy
				) {
					box.innerHTML = "";
					box.append(html);
				}
			}
		}
		if (restore) {
			restore(backspace);
		}
		this.onUpdate(text, formatted);
	}
	/**
	 * The last selection copied or cut inside this client: its text as shown, with and without image
	 * alts (browsers differ on putting alts in the clipboard text), and as sent (mention and
	 * custom-emoji syntax; other images' alt text is sender-written, so it is left out).
	 */
	static lastCopy?: {shown: string; bare: string; raw: string};
	static rememberCopy() {
		this.lastCopy = undefined;
		const selection = getSelection();
		if (!selection || !selection.rangeCount || selection.isCollapsed) return;
		// Select-all over a long channel: not worth cloning; the paste keeps its plain text.
		if (selection.toString().length > 20000) return;
		type Copied = {shown: string; bare: string; raw: string};
		const blocks = [
			"DIV",
			"P",
			"LI",
			"UL",
			"OL",
			"PRE",
			"BLOCKQUOTE",
			"H1",
			"H2",
			"H3",
			"H4",
			"H5",
			"H6",
			"TR",
			"HR",
		];
		const walk = (node: Node): Copied => {
			if (node instanceof Text) return {shown: node.data, bare: node.data, raw: node.data};
			if (!(node instanceof Element)) return {shown: "", bare: "", raw: ""};
			if (node.tagName === "BR") return {shown: "\n", bare: "\n", raw: "\n"};
			if (node.hasAttribute("real")) {
				const label = node.textContent ?? "";
				return {shown: label, bare: label, raw: node.getAttribute("real") ?? ""};
			}
			if (node instanceof HTMLImageElement) {
				return {
					shown: node.alt,
					bare: "",
					raw: node.classList.contains("md-emoji") ? node.alt : "",
				};
			}
			const out: Copied = {shown: "", bare: "", raw: ""};
			let afterBlock = false;
			for (const child of Array.from(node.childNodes)) {
				// Separate messages, headings and other blocks stay on their own lines.
				const block = child instanceof Element && blocks.includes(child.tagName);
				if ((block || afterBlock) && out.raw && !out.raw.endsWith("\n")) {
					out.shown += "\n";
					out.bare += "\n";
					out.raw += "\n";
				}
				const part = walk(child);
				out.shown += part.shown;
				out.bare += part.bare;
				out.raw += part.raw;
				afterBlock = block;
			}
			return out;
		};
		const holder = document.createElement("div");
		holder.append(selection.getRangeAt(0).cloneContents());
		this.lastCopy = walk(holder);
	}
	/**
	 * Pasted plain text, upgraded to the copied mentions and emoji only when it is what was last
	 * copied in this client (compared without whitespace, which the clipboard lays out its own way).
	 */
	static pastedText(plain: string) {
		const key = (a: string) => a.replace(/\s/g, "");
		const copied = this.lastCopy;
		if (
			copied &&
			key(plain) &&
			(key(copied.shown) === key(plain) || key(copied.bare) === key(plain))
		) {
			return copied.raw;
		}
		return plain;
	}
	static gatherBoxText(element: HTMLElement): string {
		if (element.tagName.toLowerCase() === "img") {
			return (element as HTMLImageElement).alt;
		}
		if (element.tagName.toLowerCase() === "br") {
			return "\n";
		}
		if (element.hasAttribute("real")) {
			return element.getAttribute("real") as string;
		}
		if (element.tagName.toLowerCase() === "pre" || element.tagName.toLowerCase() === "samp") {
			formatted = true;
		} else {
			formatted = false;
		}
		let build = "";
		for (let _gi = 0; _gi < element.childNodes.length; _gi++) {
			const thing = element.childNodes[_gi];
			if (thing instanceof Text) {
				const text = thing.textContent;
				build += text;

				continue;
			}
			const text = this.gatherBoxText(thing as HTMLElement);
			if (text) {
				build += text;
			}
		}
		return build;
	}
	static trustedDomains = this.getTrusted();
	/** The stored list of trusted link hosts. Runs at module load (trustedDomains), so a corrupt
	 * or non-list value reads as the defaults instead of throwing; non-string entries drop. */
	static getTrusted() {
		const domains = readItem("trustedDomains");
		if (domains) {
			try {
				const parsed: unknown = JSON.parse(domains);
				if (Array.isArray(parsed)) {
					const list = parsed.filter((d): d is string => typeof d === "string");
					// The old upstream short-link wildcard was a default every save stored (a click
					// trusts one bare host). It drops once, from a list saved before this build; a list
					// this build saved (the marker) holds only the user's own picks.
					if (readItem(SHORT_LINK_DROPPED) !== null) return new Set(list);
					return new Set(list.filter((d) => d !== OLD_SHORT_LINK_DEFAULT));
				}
				console.warn("trustedDomains store is not a list, using defaults");
			} catch (error) {
				console.warn("trustedDomains store is malformed, using defaults", error);
			}
		}
		// The own host stays listed for in-app /channels/ links; safeLink asks before any other
		// page of this origin (see ownSiteServer).
		return new Set([location.host]);
	}
	static isTrustedHost(host: string) {
		// A host-less link (an older build could save "" as trusted) is never trusted.
		if (!host) return false;
		if (this.trustedDomains.has(host)) return true;
		for (const domain of this.trustedDomains) {
			if (domain.startsWith("*.") || domain.startsWith("*")) {
				const normalized = domain.startsWith("*.") ? domain.slice(2) : domain.slice(1);
				if (host === normalized) return true;
				if (host.endsWith("." + normalized)) return true;
			}
		}
		return false;
	}
	static saveTrusted(remove = false) {
		if (!remove) {
			this.trustedDomains = this.trustedDomains.union(this.getTrusted());
		}
		const domains = JSON.stringify([...this.trustedDomains]);

		saveSetting("trustedDomains", domains);
		saveSetting(SHORT_LINK_DROPPED, "1");
	}
	/**
	 * The server an own-site page link is set to use, as a host fit to show: its ?instance=
	 * (a URL, a bare host as the lookup reads one, or a listed name), else the default instance.
	 * Undefined when the value is none of those: it's the link writer's text, not an address.
	 * `api`: the host what's typed there goes to, when known and not the server's own host.
	 */
	static ownSiteServer(Url: URL): {name: string; api?: string} | undefined {
		const names = getStringURLMap();
		const fallback = () => {
			const url = getDefaultInstanceUrl();
			const name = url ? instanceAddress(url, names) : undefined;
			return name ? {name} : undefined;
		};
		// A /reset link: the server that page is set to use, the one last used on this origin's
		// login page (whose store only that origin can read), else the default.
		if (Url.pathname.startsWith("/reset")) {
			if (Url.origin !== location.origin) return undefined;
			const picked = pickedInstance();
			if (!picked) return fallback();
			// As the reset page's own server line: the address people know, and the API host
			// (where the reset is sent) too when the well-known put it elsewhere.
			const apiHost = instanceLabel(picked.api, names);
			const wellHost = picked.wellknown ? instanceLabel(picked.wellknown, names) : undefined;
			const name =
				(picked.wellknown ? instanceAddress(picked.wellknown, names) : undefined) ?? apiHost;
			if (!name) return undefined;
			return apiHost && wellHost && apiHost !== wellHost ? {name, api: apiHost} : {name};
		}
		const asked = Url.searchParams.get("instance")?.trim();
		if (!asked) return fallback();
		const label = instanceAddress(asked, names);
		if (label) return {name: label};
		// A bare host ("evil.example" or "evil.example:8443") is looked up as https://<it>.
		return /^[a-z0-9-]+(\.[a-z0-9-]+)+(:\d{1,5})?$/i.test(asked)
			? {name: asked.toLowerCase()}
			: undefined;
	}
	/**
	 * Whether an own-site page link opens on this deployment's default server: any page but
	 * /reset, with no ?instance= or one that is the default instance's own address (the pages
	 * read the first ?instance=, as this does). Such a link needs no question.
	 */
	static opensOnDefaultServer(Url: URL): boolean {
		if (Url.pathname.startsWith("/reset")) return false;
		const asked = Url.searchParams.get("instance");
		return !asked || isDefaultInstance(asked);
	}
	/** A link activation that should act: not a right click, not inside a spoiler still hidden,
	 * and not a primary-button pointer click finishing a drag-selection overlapping the link. */
	static isLiveClick(elm: HTMLElement, e: MouseEvent | KeyboardEvent) {
		let parent: HTMLElement | null = elm;
		while (parent) {
			if (parent.classList.contains("unspoiled")) break;
			if (parent.classList.contains("spoiler")) return false;
			parent = parent.parentElement;
		}
		if (e instanceof MouseEvent && e.button === 0 && e.detail > 0) {
			const sel = window.getSelection();
			if (sel && !sel.isCollapsed && sel.containsNode(elm, true)) return false;
		}
		return !(e instanceof MouseEvent && e.button === 2);
	}
	/** `masked`: the link shows custom label text rather than its URL, so it always opens
	 * the confirmation dialog naming the target host even when that host is trusted. */
	static safeLink(
		elm: HTMLElement,
		url: string,
		localuser: Localuser | null = null,
		{masked = false} = {},
	): string | void {
		if (elm instanceof HTMLAnchorElement) {
			elm.rel = "noopener noreferrer";
		}
		// A url that doesn't parse (bots and servers send these) leaves the element inert;
		// throwing broke rendering of the whole message around it.
		if (URL.canParse(url)) {
			// Bot embeds, link buttons and instance data reach here unfiltered: anything but a
			// web or mail link stays inert (javascript:/data: would run in this origin, and
			// opaque-origin schemes all compare equal as "null" against a malformed wellknown).
			if (!externalUrl(url)) return;
			const Url = new URL(url);
			const [, root, ...path] = Url.pathname.split("/");
			// Only a /channels/ link on this client's origin or the instance's jumps in-app; the
			// same path on any other host stays an external link, not a "#channel" lookalike.
			// (`info` is unset on an account that failed to start.)
			const wellknown = localuser?.info?.wellknown;
			const ownOrigin =
				ALLOWED_PROTOCOLS.has(Url.protocol) &&
				(Url.origin === location.origin ||
					(!!wellknown &&
						URL.canParse(wellknown) &&
						ALLOWED_PROTOCOLS.has(new URL(wellknown).protocol) &&
						Url.origin === new URL(wellknown).origin));
			if (localuser && root === "channels" && ownOrigin) {
				const guild = localuser.guildids.get(path[0]);
				const channel = guild?.getChannel(path[1]);
				if (channel) {
					const message = isNaN(+path[2]) ? undefined : path[2];
					if (elm instanceof HTMLAnchorElement) {
						elm.href = `${location.origin}/channels/${path[0]}/${path[1]}${message ? "/" + message : ""}`;
						elm.draggable = false;
					}
					const jump = () => {
						// goToBottom does nothing in a channel without messages.
						const opened = message
							? channel.focus(message)
							: channel.lastmessageid
								? channel.goToBottom()
								: localuser.goToChannel(channel.id);
						showChatOnOpen(localuser, channel.id, opened).catch(console.error);
					};
					elm.onclick = (e) => {
						if (!MarkDown.isLiveClick(elm, e)) {
							e.preventDefault();
							return;
						}
						e.stopPropagation();
						if (elm instanceof HTMLAnchorElement && (e.ctrlKey || e.metaKey || e.shiftKey)) return;
						e.preventDefault();
						jump();
					};
					elm.onauxclick = (e) => {
						if (e.button !== 1) return;
						if (!MarkDown.isLiveClick(elm, e)) {
							e.preventDefault();
							return;
						}
						e.stopPropagation();
						if (!(elm instanceof HTMLAnchorElement)) {
							e.preventDefault();
							jump();
						}
					};
					if (!(elm instanceof HTMLButtonElement)) {
						elm.onkeydown = (e) => {
							if (e.key === "Enter" && MarkDown.isLiveClick(elm, e)) {
								e.stopPropagation();
							}
						};
					}
					if (masked) return;
					if (message) {
						return I18n.messageLink(channel.name);
					} else {
						return I18n.channelLink(channel.name);
					}
				}
			}
			// A link to another page of this client (login, register, invite) asks first and names
			// the server that page is set to use, whatever the stored trust list says (every
			// install has this host stored). A /channels/ link carrying ?instance= counts too: with
			// no account yet, the app's login card reads it. A page on the default server is the
			// exception (see opensOnDefaultServer): it opens like any other link to this client.
			// This client by any other loopback name (localhost, 127.x, [::1], *.localhost; same
			// scheme and port) is this machine on this client's port: asked about as this client.
			const ownHost =
				Url.host === location.host ||
				(Url.protocol === location.protocol &&
					Url.port === location.port &&
					isLoopback(Url.href) &&
					isLoopback(location.href));
			const ownSitePage =
				ownHost &&
				(root !== "channels" || Url.searchParams.has("instance")) &&
				!MarkDown.opensOnDefaultServer(Url);
			const trusted = !masked && !ownSitePage && this.isTrustedHost(Url.host);
			if (elm instanceof HTMLAnchorElement && trusted) {
				elm.href = url;
				elm.target = "_blank";
				elm.rel = "noopener noreferrer";
				elm.onclick = (e) => {
					if (!MarkDown.isLiveClick(elm, e)) {
						e.preventDefault();
						return;
					}
					e.stopPropagation();
				};
				elm.onauxclick = (e) => {
					if (e.button !== 1) return;
					if (!MarkDown.isLiveClick(elm, e)) {
						e.preventDefault();
						return;
					}
					e.stopPropagation();
				};
				elm.onkeydown = (e) => {
					if (e.key === "Enter" && MarkDown.isLiveClick(elm, e)) {
						e.stopPropagation();
					}
				};
				return;
			}
			// Keep untrusted anchors without href so native "Open link in new tab" or link-dragging
			// cannot bypass the leaving dialog or spoiler gate, while exposing them to keyboard and
			// assistive tech via tabIndex + role="link" + Enter activation.
			// Note: untrusted links inside unrevealed .spoiler spans still create a tab stop
			// (Enter activation stays blocked by isLiveClick) until markdown spoilers gain keyboard reveal.
			if (!(elm instanceof HTMLButtonElement)) {
				elm.tabIndex = 0;
				elm.setAttribute("role", "link");
			}
			const activate = (e: MouseEvent | KeyboardEvent) => {
				e.preventDefault();
				if (e instanceof KeyboardEvent) e.stopPropagation();
				if (!MarkDown.isLiveClick(elm, e)) return;
				e.stopPropagation();
				const middleClick = e instanceof MouseEvent && e.button === 1;
				function open() {
					const proxy = window.open(url, "_blank");
					// The opened page must not reach back into this one (window.opener).
					// (The fresh window is still same-origin about:blank, so this is writable;
					// the guard covers a browser that has already navigated it.)
					try {
						if (proxy) proxy.opener = null;
					} catch {}
					if (proxy && middleClick) {
						proxy.focus();
					} else if (proxy) {
						window.focus();
					}
				}
				if (!masked && !ownSitePage && this.isTrustedHost(Url.host)) {
					open();
				} else if (ownSitePage) {
					const full = new Dialog("");
					full.options.addTitle(I18n.ownSiteLink());
					const server = MarkDown.ownSiteServer(Url);
					full.options.addText(
						!server
							? I18n.ownSiteLinkUnknownServer()
							: server.api
								? I18n.ownSiteLinkServerWithApi(server.name, server.api)
								: I18n.ownSiteLinkServer(server.name),
					);
					// No "trust" choice: trusting this host would skip the question for every
					// ?instance= after it.
					const options = full.options.addOptions("", {ltr: true});
					options.addButtonInput("", I18n.nevermind(), () => full.hide());
					options.addButtonInput("", I18n.goThere(), () => {
						open();
						full.hide();
					});
					full.show();
					full.background.deref()!.style.zIndex = "300";
				} else {
					const full = new Dialog("");
					full.options.addTitle(I18n.leaving());
					// A mailto has no host: its address is the path (percent-encoded, so decoded
					// for display) and/or RFC 6068 `to=` query values. Neither leaves a blank.
					const decode = (raw: string) => {
						try {
							return decodeURIComponent(raw);
						} catch {
							return raw;
						}
					};
					// The to= values are split by hand: URLSearchParams reads a `+` as a space, but
					// RFC 6068 keeps it literal in an address (to=a+tag@b.c).
					const to = Url.search
						.slice(1)
						.split("&")
						// RFC 6068 hfnames are case-insensitive.
						.filter((pair) => pair.toLowerCase().startsWith("to="))
						.map((pair) => decode(pair.slice("to=".length)));
					const shown = Url.host || [decode(Url.pathname), ...to].filter(Boolean).join(", ");
					full.options.addText(I18n.goingToURL(shown));
					const options = full.options.addOptions("", {ltr: true});
					options.addButtonInput("", I18n.nevermind(), () => full.hide());
					options.addButtonInput("", I18n.goThere(), () => {
						open();
						full.hide();
					});
					if (!masked) {
						options.addButtonInput("", I18n.goThereTrust(), () => {
							open();
							full.hide();
							if (Url.host) {
								this.trustedDomains.add(Url.host);
								this.saveTrusted();
							}
						});
					}
					full.show();
					full.background.deref()!.style.zIndex = "300";
				}
			};
			elm.onclick = activate;
			elm.onauxclick = (e) => {
				if (e.button === 1) activate(e);
			};
			if (!(elm instanceof HTMLButtonElement)) {
				elm.onkeydown = (e) => {
					if (e.key === "Enter") activate(e);
				};
			}
		}
	}
	/*
	static replace(base: HTMLElement, newelm: HTMLElement) {
	const basechildren = base.children;
	const newchildren = newelm.children;
	for (const thing of Array.from(newchildren)) {
	base.append(thing);
	}
	}
	*/
}
document.addEventListener("copy", () => MarkDown.rememberCopy());
document.addEventListener("cut", () => MarkDown.rememberCopy());

/**
 * The chip (an element with a `real` raw-text attribute) right before (or after) a collapsed
 * caret in `box`, skipping the empty spans and text nodes the renderer puts around chips.
 */
function chipBesideCaret(box: HTMLElement, before: boolean): HTMLElement | undefined {
	const selection = getSelection();
	if (!selection?.rangeCount || !selection.isCollapsed) return;
	const {startContainer, startOffset} = selection.getRangeAt(0);
	if (!box.contains(startContainer)) return;
	// The node on the caret's side: a text node's characters, or the child next to the offset.
	let node: Node | null;
	if (startContainer instanceof Text) {
		if (before ? startOffset > 0 : startOffset < startContainer.data.length) return;
		node = neighbour(startContainer, box, before);
	} else {
		node = startContainer.childNodes[before ? startOffset - 1 : startOffset] ?? null;
		if (!node) node = startContainer === box ? null : neighbour(startContainer, box, before);
	}
	while (node) {
		const edge = before ? node.lastChild : node.firstChild;
		if (node instanceof HTMLElement && node.hasAttribute("real")) return node;
		if (edge) {
			node = edge;
			continue;
		}
		const raw =
			node instanceof HTMLElement ? MarkDown.gatherBoxText(node) : (node.textContent ?? "");
		if (raw !== "") return;
		node = neighbour(node, box, before);
	}
	return;
}

/** The next node toward the start (or end) of `box` after leaving `node`, or null at the edge. */
function neighbour(node: Node, box: HTMLElement, before: boolean): Node | null {
	let current: Node | null = node;
	while (current && current !== box) {
		const sibling = before ? current.previousSibling : current.nextSibling;
		if (sibling) return sibling;
		current = current.parentNode;
	}
	return null;
}

//solution from https://stackoverflow.com/questions/4576694/saving-and-restoring-caret-position-for-contenteditable-div
let text = "";
let caretLength = 0;
let formatted = false;
function saveCaretPosition(
	context: HTMLElement,
	offset = 0,
	txtLengthFunc = MarkDown.gatherBoxText.bind(MarkDown),
	computedLength: void | number = undefined,
) {
	const selection = window.getSelection() as Selection;
	if (!selection) return;
	if (selection.rangeCount === 0 && offset !== Infinity && computedLength === undefined) return;
	try {
		const contextLen = txtLengthFunc(context).length;
		let len: number;
		if (selection.rangeCount === 0) {
			len = computedLength !== undefined ? Math.min(computedLength, contextLen) : contextLen;
		} else {
			const range = selection.getRangeAt(0);
			const preRange = range.cloneRange();
			preRange.selectNodeContents(context);
			preRange.setEnd(range.endContainer, range.endOffset);
			const container = document.createElement("div");
			container.append(preRange.cloneContents());
			const build = txtLengthFunc(container);
			text = build;
			len = build.length;
			if (computedLength !== undefined) {
				len = computedLength;
			}
			len = Math.min(len, contextLen);
		}
		len += offset;
		caretLength = len;

		return function restore(backspace = false) {
			if (!selection) return;
			const pos = getTextNodeAtPosition(context, len, txtLengthFunc);
			if (
				pos.node instanceof Text &&
				pos.node.textContent === "\n" &&
				pos.node.nextSibling &&
				!backspace
			) {
				if (pos.node.nextSibling instanceof Text && pos.node.nextSibling.textContent === "\n") {
					pos.position = 1;
				} else {
					pos.node = pos.node.nextSibling;
					pos.position = 0;
				}
			}
			selection.removeAllRanges();
			const range = new Range();
			range.setStart(pos.node, pos.position);
			selection.addRange(range);
		};
	} catch {
		return undefined;
	}
}

function getTextNodeAtPosition(
	root: Node,
	index: number,
	txtLengthFunc = MarkDown.gatherBoxText.bind(MarkDown),
): {
	node: Node;
	position: number;
} {
	if (index === 0) {
		return {
			node: root,
			position: 0,
		};
	}
	if (root instanceof Text) {
		return {
			node: root,
			position: index,
		};
	} else if (root instanceof HTMLBRElement) {
		return {
			node: root,
			position: 0,
		};
	} else if (root instanceof HTMLElement && root.hasAttribute("real")) {
		return {
			node: root,
			position: -1,
		};
	}

	let lastElm: Node = root;
	for (let _gi = 0; _gi < root.childNodes.length; _gi++) {
		const node = root.childNodes[_gi];
		lastElm = node;
		let len: number;
		if (node instanceof HTMLElement) {
			len = txtLengthFunc(node).length;
		} else {
			len = (node.textContent || "").length;
		}
		if (len <= index && (len < index || len !== 0)) {
			index -= len;
			if (index === 0) {
				let nodey = node;
				let bad = false;
				while (nodey.childNodes.length) {
					nodey = nodey.childNodes[nodey.childNodes.length - 1] as ChildNode;
					if (nodey instanceof HTMLElement && nodey.contentEditable === "false") {
						bad = true;
						break;
					}
				}
				if (
					!(nodey instanceof HTMLBRElement) &&
					(!(nodey instanceof HTMLElement) || nodey.contentEditable === "false") &&
					!bad
				) {
					return {
						node: nodey,
						position: (nodey.textContent || "").length,
					};
				}
			}
		} else {
			const returny = getTextNodeAtPosition(node, index);
			if (returny.position === -1) {
				index = 0;
				continue;
			}
			return returny;
		}
	}
	if (!(lastElm instanceof HTMLElement && lastElm.hasAttribute("real"))) {
		while (lastElm && !(lastElm instanceof Text || lastElm instanceof HTMLBRElement)) {
			lastElm = lastElm.childNodes[lastElm.childNodes.length - 1];
		}
		if (lastElm) {
			const position = (lastElm.textContent as string).length;
			return {
				node: lastElm,
				position,
			};
		}
	}
	const span = document.createElement("span");
	root.appendChild(span);
	return {
		node: span,
		position: 0,
	};
}
export {MarkDown, saveCaretPosition, getTextNodeAtPosition};
