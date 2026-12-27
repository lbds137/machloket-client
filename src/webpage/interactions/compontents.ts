import {Channel} from "../channel.js";
import {I18n} from "../i18n.js";
import {
	actionRow,
	button,
	component,
	container,
	fileComp,
	mediaGallery,
	MessageComponentType,
	section,
	select,
	seperator,
	textDisp,
	thumbnail,
} from "../jsontypes.js";
import {MarkDown} from "../markdown";
import {Message} from "../message.js";
import {FancySelect} from "../utils/fancySelect.js";
import {fetchRetryOnce} from "../utils/rateLimit.js";
import {getSensitiveContentSync} from "../utils/sensitiveContent.js";
import {hasKlipyProvider} from "../utils/klipy.js";
import type {MediaHosts} from "../utils/mediaGate.js";
import {File} from "../file.js";

abstract class compObj {
	abstract owner: Components;
	abstract getHTML(): HTMLElement;
	/** Whether this, or anything inside it, shows a picture, a video or a file. */
	get hasMedia(): boolean {
		return false;
	}
	/** The markdown texts a preview or a notification shows of this. Each is drawn on its own, as in
	 * chat: joined, a stray "||" in one would uncover a spoiler in the next. */
	get previewTexts(): string[] {
		return [];
	}
	/** The pictures of this that a notification may show: none that a spoiler covers. */
	get previewImages(): File[] {
		return [];
	}
	get info() {
		return this.owner.owner.info;
	}
	get mediaHosts(): MediaHosts | undefined {
		const info = this.info;
		const klipy = hasKlipyProvider(this.localuser?.gifProviders);
		if (!info) return klipy ? {klipy: true} : undefined;
		return klipy ? {...info, klipy: true} : info;
	}
	get message() {
		return this.owner.owner instanceof Message ? this.owner.owner : undefined;
	}
	get channel() {
		return this.owner.owner instanceof Message ? this.owner.owner.channel : this.owner.owner;
	}
	get guild() {
		return this.owner.owner.guild;
	}
	get headers() {
		return this.owner.owner.headers;
	}
	get bot() {
		return this.message!.author;
	}
	get localuser() {
		return this.owner.owner.localuser;
	}
	/**
	 * Sends a click or a pick. The bot's answer arrives as gateway events keyed by `nonce`;
	 * a request the instance refuses or never gets shows on the message as a failed
	 * interaction, as a bot's own failure does, and its nonce is forgotten.
	 */
	protected async postInteraction(nonce: string, body: object) {
		const message = this.message;
		if (message) this.localuser.registerInterNonce(nonce, message);
		const res = await fetchRetryOnce(this.info.api + "/interactions", {
			method: "POST",
			headers: this.headers,
			body: JSON.stringify(body),
		}).catch(() => undefined);
		if (res?.ok) return;
		this.localuser.interNonceMap.delete(nonce);
		this.localuser.interactionNonces.delete(nonce);
		message?.interactionEvents({
			op: 0,
			t: "INTERACTION_FAILURE",
			d: {id: "", nonce, reason_code: 0},
			s: 0,
		});
	}
}
/**
 * A DM channel's owning "guild" is the "@me" pseudo-guild; the interaction wire carries no
 * guild_id for it (the server rejects a guild_id that isn't the channel's own guild, and a DM
 * has none).
 */
export function wireGuildId(guild: {id: string}) {
	return guild.id === "@me" ? undefined : guild.id;
}
function renderChildren(list: compObj[]): HTMLElement[] {
	const out: HTMLElement[] = [];
	for (const comp of list) {
		try {
			out.push(comp.getHTML());
		} catch (err) {
			console.error("[Components] failed to render child component", err);
		}
	}
	return out;
}
/** `file` where a notification may show it: a picture the server relays. The browser fetches a
 * notification's picture unasked, so never from an address the bot chose. This relies on the
 * server to write every `proxy_url` itself; nothing here checks whose address it is. */
function notifiable(file: File | undefined): File[] {
	const relayed = typeof file?.proxy_url === "string" && file.proxy_url;
	return relayed && !file.spoiler && file.content_type.startsWith("image/") ? [file] : [];
}
function hasParseableMediaUrl(media: unknown): media is {
	id: string;
	url: string;
	proxy_url?: string;
	content_type?: string;
	width?: number;
	height?: number;
} {
	if (!media || typeof media !== "object") return false;
	const m = media as {proxy_url?: unknown; url?: unknown};
	const candidate =
		typeof m.proxy_url === "string" && m.proxy_url
			? m.proxy_url
			: typeof m.url === "string" && m.url
				? m.url
				: "";
	if (!candidate || !URL.canParse(candidate)) return false;
	const {protocol} = new URL(candidate);
	return protocol === "http:" || protocol === "https:";
}
/** `loading_state` of media the server could not fetch: its proxy_url answers 404. */
const MEDIA_NOT_FOUND = 3;
/** Media the server could not fetch comes with no type, or one that says nothing: a picture, so
 * that it shows as a broken one and not as a nameless file. */
function galleryMediaType(media: {content_type?: unknown; loading_state?: unknown}): string {
	const type = typeof media.content_type === "string" ? media.content_type : "";
	if (type && type !== "application/octet-stream") return type;
	return media.loading_state === MEDIA_NOT_FOUND ? "image/" : type;
}
function validRgbColor(color: unknown): color is number {
	return typeof color === "number" && Number.isInteger(color) && color >= 0 && color <= 0xffffff;
}
export class Components {
	components: compObj[];
	owner: Message | Channel;
	/** Drawn from a forward: the bot answers only on its own message, so its buttons and menus are
	 * off here. */
	readonly forwarded: boolean;
	constructor(components: component[], message: Message | Channel, {forwarded = false} = {}) {
		this.forwarded = forwarded;
		this.owner = message;
		this.components = Array.isArray(components) ? components.map((comp) => this.toComp(comp)) : [];
	}
	toComp(comp: component): compObj {
		if (!comp || typeof comp !== "object") {
			return new ErrorElm({type: -1} as unknown as component, this);
		}
		try {
			switch (comp.type) {
				case MessageComponentType.ActionRow:
					return new ActionRow(comp, this);
				case MessageComponentType.Button:
					return new Button(comp, this);
				case MessageComponentType.StringSelect:
					return new Select(comp, this);
				case MessageComponentType.Container:
					return new Container(comp, this);
				case MessageComponentType.TextDisplay:
					return new TextDisplay(comp, this);
				case MessageComponentType.Separator:
					return new Seperator(comp, this);
				case MessageComponentType.MediaGallery:
					return new MediaGallery(comp, this);
				case MessageComponentType.File:
					return new FileCard(comp, this);
				case MessageComponentType.Section:
					return new Section(comp, this);
				case MessageComponentType.Thumbnail:
					return new Thumbnail(comp, this);
				default:
					return new ErrorElm(comp, this);
			}
		} catch (err) {
			console.error("[Components] failed to construct component", err);
			return new ErrorElm(comp, this);
		}
	}
	/** Whether any of them shows media, which the message doesn't list as attachments. */
	get hasMedia() {
		return this.components.some((comp) => comp.hasMedia);
	}
	get previewTexts(): string[] {
		return this.components.flatMap((comp) => comp.previewTexts);
	}
	get previewImages() {
		return this.components.flatMap((comp) => comp.previewImages);
	}
	getHTML() {
		const div = document.createElement("div");
		div.classList.add("flexttb");
		div.append(...renderChildren(this.components));
		return div;
	}
}
class MediaGallery extends compObj {
	items: File[];
	owner: Components;
	accentColor?: number;
	constructor(comp: mediaGallery, owner: Components) {
		super();
		this.owner = owner;

		const rawItems = Array.isArray(comp.items) ? comp.items : [];
		this.items = rawItems
			.filter((elm) => elm && typeof elm === "object" && hasParseableMediaUrl(elm.media))
			.map((elm) => {
				const file = new File(
					{
						...elm.media,
						content_type: galleryMediaType(elm.media),
						description: elm.description,
						filename: "",
						size: NaN,
					},
					this.message ?? null,
					this.mediaHosts,
				);
				file.spoiler = Boolean(elm.spoiler);
				return file;
			});
		for (const file of this.items) file.files = this.items;
	}
	get hasMedia() {
		return this.items.length > 0;
	}
	get previewImages() {
		return this.items.flatMap(notifiable);
	}
	getHTML() {
		const div = document.createElement("div");
		div.classList.add("flexttb", "mediaDisp");
		const items: HTMLElement[] = [];
		for (const file of this.items) {
			try {
				const img = file.getHTML();
				img.classList.add("mediaDispImg");
				items.push(img);
			} catch (err) {
				console.error("[Components] failed to render media gallery item", err);
			}
		}
		const row = document.createElement("div");
		row.classList.add("flexltr", "imgRow");
		row.append(...items.slice(0, 2));
		div.append(row);
		if (items.length > 2) {
			const row = document.createElement("div");
			row.classList.add("flexltr", "imgRow");
			row.append(...items.slice(2, 5));
			div.append(row);
		}
		if (items.length > 5) {
			const row = document.createElement("div");
			row.classList.add("flexltr", "imgRow");
			row.append(...items.slice(5, 10));
			div.append(row);
		}

		div.append();
		return div;
	}
}
class Seperator extends compObj {
	owner: Components;
	divider: boolean;
	spacing: 1 | 2;
	constructor(comp: seperator, owner: Components) {
		super();
		this.owner = owner;
		this.divider = comp.divider ?? true;
		this.spacing = comp.spacing ?? 1;
	}
	getHTML() {
		if (this.divider) {
			const hr = document.createElement("hr");
			if (this.spacing === 1) {
				hr.style.margin = "4px";
			} else {
				hr.style.margin = "8px";
			}
			return hr;
		} else {
			const hr = document.createElement("span");

			if (this.spacing === 1) {
				hr.style.height = "16px";
			} else {
				hr.style.height = "32px";
			}

			return hr;
		}
	}
}
/** A component that is one file, and nothing where its address is no web one. */
abstract class SingleFile extends compObj {
	owner: Components;
	file?: File;
	constructor(owner: Components) {
		super();
		this.owner = owner;
	}
	get hasMedia() {
		return !!this.file;
	}
	getHTML() {
		return this.file ? this.file.getHTML() : document.createElement("div");
	}
}
class Thumbnail extends SingleFile {
	constructor(comp: thumbnail, owner: Components) {
		super(owner);
		//TODO deal with more
		if (hasParseableMediaUrl(comp.media)) {
			this.file = new File(
				{
					...comp.media,
					description: comp.description,
					filename: "",
					size: NaN,
					content_type: "image/",
				},
				this.message ?? null,
				this.mediaHosts,
			);
			this.file.spoiler = Boolean(comp.spoiler);
			this.file.files = [this.file];
		}
	}
	get previewImages() {
		return notifiable(this.file);
	}
}
/** An uploaded file, always as the file card: the media components are the ones that preview. */
class FileCard extends SingleFile {
	constructor(comp: fileComp, owner: Components) {
		super(owner);
		if (hasParseableMediaUrl(comp.file)) {
			this.file = new File(
				{
					...comp.file,
					filename: typeof comp.name === "string" ? comp.name : "",
					size: typeof comp.size === "number" ? comp.size : NaN,
				},
				this.message ?? null,
			);
			this.file.spoiler ||= Boolean(comp.spoiler);
			// Cleared after the constructor, which would guess a type from the name and preview it.
			this.file.content_type = "";
		}
	}
}
class TextDisplay extends compObj {
	owner: Components;
	content: string;
	constructor(comp: textDisp, owner: Components) {
		super();
		this.owner = owner;
		this.content = typeof comp.content === "string" ? comp.content : "";
	}
	get previewTexts(): string[] {
		return [this.content];
	}
	getHTML() {
		return new MarkDown(this.content, this.channel).makeHTML();
	}
}
class Section extends compObj {
	components: compObj[];
	owner: Components;
	button?: compObj;
	constructor(comp: section, owner: Components) {
		super();
		this.owner = owner;
		this.button = comp.accessory ? owner.toComp(comp.accessory) : undefined;
		this.components = Array.isArray(comp.components)
			? comp.components.map((comp) => owner.toComp(comp))
			: [];
	}
	get hasMedia() {
		return !!this.button?.hasMedia || this.components.some((comp) => comp.hasMedia);
	}
	get previewTexts(): string[] {
		return this.components.flatMap((comp) => comp.previewTexts);
	}
	get previewImages() {
		return this.button?.previewImages ?? [];
	}
	getHTML() {
		const div = document.createElement("div");
		div.classList.add("flexltr");
		const div2 = document.createElement("div");
		div2.classList.add("flexttb");
		div2.append(...renderChildren(this.components));
		div.append(div2);
		if (this.button) {
			try {
				const b = this.button.getHTML();
				b.style.marginLeft = "auto";
				div.append(b);
			} catch (err) {
				console.error("[Components] failed to render section accessory", err);
			}
		}
		return div;
	}
}
class Container extends compObj {
	components: compObj[];
	owner: Components;
	accentColor?: number;
	spoiler: boolean;
	constructor(comp: container, owner: Components) {
		super();
		this.owner = owner;
		this.accentColor = validRgbColor(comp.accent_color) ? comp.accent_color : undefined;
		this.spoiler = Boolean(comp.spoiler);
		this.components = Array.isArray(comp.components)
			? comp.components.map((comp) => owner.toComp(comp))
			: [];
	}
	get hasMedia() {
		return this.components.some((comp) => comp.hasMedia);
	}
	/** A covered panel says only that it is one: a preview has no cover to lift. */
	get previewTexts(): string[] {
		return this.spoiler ? [I18n.spoiler()] : this.components.flatMap((comp) => comp.previewTexts);
	}
	get previewImages() {
		return this.spoiler ? [] : this.components.flatMap((comp) => comp.previewImages);
	}
	getHTML() {
		const div = document.createElement("div");
		div.classList.add("flexttb", "displayComp");
		if (this.accentColor !== undefined)
			div.style.setProperty("--accent-color", "#" + this.accentColor.toString(16).padStart(6, "0"));
		const spoilerAction = this.spoiler ? getSensitiveContentSync().spoilers : "show";
		if (spoilerAction === "block") {
			const blocked = document.createElement("div");
			blocked.classList.add("fSpoilBlocked");
			blocked.textContent = I18n.spoilerBlocked();
			div.append(blocked);
			return div;
		}
		const children = renderChildren(this.components);
		if (spoilerAction === "blur") {
			div.classList.add("componentSpoiler");
			div.setAttribute("tabindex", "0");
			div.setAttribute("role", "button");
			div.setAttribute("aria-label", I18n.spoiler());
			// The CSS pointer-events rule stops taps; inert stops Tab/Enter on the
			// hidden controls. Both lift on reveal.
			for (const child of children) child.inert = true;
			const reveal = () => {
				div.classList.remove("componentSpoiler");
				for (const child of children) child.inert = false;
				div.removeAttribute("tabindex");
				div.removeAttribute("role");
				div.removeAttribute("aria-label");
				div.onkeydown = null;
			};
			div.onclick = reveal;
			div.onkeydown = (e) => {
				if (e.target !== div) return;
				if (e.key === "Enter" || e.key === " ") {
					e.preventDefault();
					reveal();
				}
			};
		}
		div.append(...children);
		return div;
	}
}
class ActionRow extends compObj {
	components: compObj[];
	owner: Components;
	constructor(comp: actionRow, owner: Components) {
		super();
		this.owner = owner;
		this.components = Array.isArray(comp.components)
			? comp.components.map((comp) => owner.toComp(comp))
			: [];
	}
	getHTML() {
		const div = document.createElement("div");
		div.classList.add("flexltr");
		div.append(...renderChildren(this.components));
		return div;
	}
}
class Button extends compObj {
	custom_id: string;
	label?: string;
	url?: string;
	style: 1 | 2 | 3 | 4 | 5 | 6;
	owner: Components;
	disabled: boolean;
	constructor(comp: button, owner: Components) {
		super();
		this.custom_id = comp.custom_id;
		this.label = comp.label;
		this.style = comp.style;
		this.owner = owner;
		// A link needs no answer from the bot.
		this.disabled = comp.disabled || (owner.forwarded && !comp.url);
		this.url = comp.url;
	}
	get styleVar() {
		return [
			"buttonPrimary",
			"buttonSecondary",
			"buttonSuccess",
			"buttonDanger",
			"buttonLink",
			"buttonPremium",
		][this.style - 1];
	}
	async clickEvent() {
		const nonce = Math.floor(Math.random() * 10 ** 9) + "";
		await this.postInteraction(nonce, {
			type: this.message ? 3 : 5,
			nonce: nonce,
			guild_id: wireGuildId(this.guild),
			channel_id: this.channel.id,
			message_flags: this.message?.flags,
			message_id: this.message?.id,
			application_id: this.bot.id,
			session_id: this.localuser.session_id,
			data: {
				component_type: 2,
				custom_id: this.custom_id,
			},
		});
	}
	getHTML() {
		const button = document.createElement("button");
		if (this.label) {
			button.textContent = this.label;
		}
		if (!this.disabled) {
			if (this.url) {
				MarkDown.safeLink(button, this.url, this.localuser, {masked: true});
			} else {
				button.onclick = () => {
					this.clickEvent();
				};
			}
		}
		button.disabled = this.disabled;
		if (this.styleVar) button.classList.add(this.styleVar);
		button.classList.add("interButton");
		return button;
	}
}
class ErrorElm extends compObj {
	comp: component;
	owner: Components;
	constructor(comp: component, owner: Components) {
		super();
		this.comp = comp;
		this.owner = owner;
	}
	getHTML(): HTMLElement {
		const span = document.createElement("span");
		if (Number.isInteger(this.comp?.type) && this.comp.type >= 1 && this.comp.type <= 20) {
			span.textContent = I18n.interactions.notImpl(this.comp.type + "");
		} else {
			span.textContent = I18n.interactions.nonsence(String(this.comp?.type));
		}
		return span;
	}
}
class Select extends compObj {
	custom_id: string;
	owner: Components;
	options: select["options"];
	maxValues: number;
	minValues: number;
	placeholder: string | undefined;
	constructor(comp: select, owner: Components) {
		super();
		this.owner = owner;
		this.custom_id = comp.custom_id;
		this.options = Array.isArray(comp.options)
			? comp.options
					.filter((o) => o && typeof o === "object")
					.map((o) => ({
						...o,
						label: typeof o.label === "string" ? o.label : "",
						value: typeof o.value === "string" ? o.value : "",
						description: typeof o.description === "string" ? o.description : undefined,
					}))
			: [];
		this.maxValues = comp.max_values || 1;
		this.minValues = comp.min_values ?? 1;
		this.placeholder = comp.placeholder;
	}
	async submit(values: string[]) {
		const nonce = Math.floor(Math.random() * 10 ** 9) + "";
		await this.postInteraction(nonce, {
			type: this.message ? 3 : 5,
			nonce: nonce,
			guild_id: wireGuildId(this.guild),
			channel_id: this.channel.id,
			message_flags: this.message?.flags,
			message_id: this.message?.id,
			application_id: this.bot.id,
			session_id: this.localuser.session_id,
			data: {
				component_type: 3,
				custom_id: this.custom_id,
				values,
			},
		});
	}
	/** The menu of a forward: the look of one, with nothing behind it. */
	private forwardedHTML() {
		const div = document.createElement("div");
		div.classList.add("fancySelect");
		const input = document.createElement("input");
		input.type = "text";
		input.disabled = true;
		const chosen = this.options.filter((option) => option.default).map(({label}) => label);
		// As FancySelect draws them: one choice is the box's hint, several are chips.
		if (this.maxValues === 1) {
			input.placeholder = chosen[0] ?? this.placeholder ?? "";
		} else {
			input.placeholder = this.placeholder ?? "";
			for (const label of chosen) {
				const chip = document.createElement("span");
				chip.classList.add("selected");
				chip.textContent = label;
				div.append(chip);
			}
		}
		div.append(input);
		return div;
	}
	getHTML() {
		if (this.owner.forwarded) return this.forwardedHTML();
		const fancy = new FancySelect(
			this.options.map((_) => {
				return {
					label: _.label,
					value: _.value,
					description: _.description,
					default: _.default || false,
				};
			}),
			{max: this.maxValues, min: this.minValues, placeholder: this.placeholder},
		);
		fancy.onSubmit = (list) => {
			this.submit(list);
		};

		return fancy.getHTML();
	}
}
