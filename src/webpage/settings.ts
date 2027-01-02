import {
	checkInstance,
	getDefaultInstanceUrl,
	getInstances,
	isInstanceListLoaded,
	instancefetch,
	InstanceInfo,
	removeAni,
} from "./utils/utils.js";
import {Emoji} from "./emoji.js";
import {I18n} from "./i18n.js";
import {Localuser} from "./localuser.js";
import {MarkDown} from "./markdown.js";
import {fetchRetryOnce} from "./utils/rateLimit.js";
import {ignoreHeldKey} from "./utils/heldKey.js";
import {CLOSING} from "./utils/layers.js";
import {errorPaths, nodeMessages, serverReason} from "./utils/refusalText.js";
import {ServerLine} from "./utils/serverLine.js";
import {trySetItem} from "./utils/storage/trySetItem.js";
import {deriveHeaders} from "./utils/accountHeaders.js";
import {actAsButton} from "./utils/viewKeys.js";
import packageJson from "./../../package.json";

let initialBootHash = typeof window !== "undefined" ? window.location.hash : "";

function navLabel(path: string, fallback: string): string {
	try {
		return I18n.getTranslation(path);
	} catch {
		return fallback;
	}
}

interface OptionsElement<x> {
	generateHTML(): HTMLElement;
	submit: () => void;
	readonly watchForChange: (func: (arg1: x) => void) => void;
	value: x;
}
//future me stuff
export class Buttons implements OptionsElement<unknown> {
	readonly name: string;
	readonly buttons: [string, Options | string, string?][];
	readonly sectionHeaders = new Map<number, string>();
	readonly buttonMap = new Map<Options | string, HTMLElement>();
	buttonList!: HTMLDivElement;
	warndiv!: HTMLElement;
	value: unknown;
	top = false;
	titles = true;
	_sectionContentDiv: HTMLElement | null = null;
	_activeSection: string | null = null;
	_backButton: HTMLElement | null = null;
	constructor(name: string, {top = false, titles = true} = {}) {
		this.top = top;
		this.buttons = [];
		this.name = name;
		this.titles = titles;
	}
	add(name: string, thing?: Options | undefined, icon?: string) {
		if (!thing) {
			thing = new Options(this.titles ? name : "", this);
		}
		const button = [name, thing, icon] as [string, string | Options, string?];
		this.buttons.push(button);
		const htmlarea = this.htmlarea.deref();
		const buttonTable = this.buttonTable.deref();
		if (buttonTable && htmlarea && !this.sectionHeaders.size) {
			buttonTable.append(this.makeButtonHTML(button, htmlarea));
		}
		return thing;
	}
	addSection(name: string) {
		const index = this.buttons.length;
		this.sectionHeaders.set(index, name);
		const buttonTable = this.buttonTable.deref();
		if (buttonTable && this.sectionHeaders.size <= 1) {
			buttonTable.innerHTML = "";
		}
	}
	htmlarea = new WeakRef(document.createElement("div"));
	buttonTable = new WeakRef(document.createElement("div"));
	generateHTML(hideButtons = false) {
		const buttonList = document.createElement("div");
		buttonList.classList.add("Buttons");
		buttonList.classList.add(this.top ? "flexttb" : "flexltr");
		this.buttonList = buttonList;
		const htmlarea = document.createElement("div");
		htmlarea.classList.add("flexgrow", "settingsHTMLArea");
		if (window.innerWidth <= 1012 && !hideButtons) htmlarea.classList.add("mobileHidden");
		const buttonTable = this.generateButtons(htmlarea);
		this.htmlarea = new WeakRef(htmlarea);
		this.buttonTable = new WeakRef(buttonTable);
		if (this.buttons[0]) {
			if (this.sectionHeaders.size) {
				const initialSection = this._activeSection || this._sectionNames()[0];
				if (initialSection) this._renderSection(initialSection, htmlarea);
			} else {
				this.generateHTMLArea(this.buttons[0][1], htmlarea);
			}
		}
		if (!hideButtons) buttonList.append(buttonTable);
		buttonList.append(htmlarea);
		return buttonList;
	}
	makeButtonHTML(buttond: [string, string | Options, string?], optionsArea: HTMLElement) {
		const button = document.createElement("button");
		this.buttonMap.set(buttond[1], button);
		button.classList.add("SettingsButton");
		if (buttond[2]) {
			const icon = document.createElement("span");
			icon.classList.add("svgicon", buttond[2], "sbtn-icon");
			button.append(icon);
		}
		const label = document.createElement("span");
		label.textContent = buttond[0];
		button.append(label);
		button.onclick = (_) => {
			this.generateHTMLArea(buttond[1], optionsArea);
			optionsArea.classList.remove("mobileHidden");
			if (this.warndiv) {
				this.warndiv.remove();
			}
			if (window.innerWidth <= 1012) {
				button.closest(".settingbuttons")?.classList.add("mobileHidden");
				this._showMobileBack();
			}
		};
		return button;
	}
	makeSectionHeaderHTML(text: string) {
		const header = document.createElement("button");
		header.classList.add("SettingsButton", "sectionHeader");
		header.dataset.section = text;
		header.setAttribute("aria-expanded", "true");
		const label = document.createElement("span");
		label.textContent = text;
		const chevron = document.createElement("span");
		chevron.classList.add("svgicon", "svg-category", "sectionChevron");
		header.append(label, chevron);
		return header;
	}
	_sectionSlug(name: string): string {
		return name.replace(/\s+/g, "-").toLowerCase();
	}
	_resolveInitialSection(sections: string[]): string | undefined {
		if (!sections.length) return undefined;
		const rawHash = window.location.hash || initialBootHash;
		initialBootHash = "";
		if (rawHash.startsWith("#settings/")) {
			let slug = rawHash.slice("#settings/".length);
			try {
				slug = decodeURIComponent(slug);
			} catch {}
			slug = slug.toLowerCase();
			const matched =
				sections.find((name) => this._sectionSlug(name) === slug) ??
				sections.find(
					(name) =>
						name
							.toLowerCase()
							.replace(/[^a-z0-9]+/g, "-")
							.replace(/^-|-$/g, "") === slug,
				);
			if (matched) {
				window.history.replaceState(null, "", "#settings/" + this._sectionSlug(matched));
				return matched;
			}
		}
		const first = sections[0];
		window.history.replaceState(null, "", "#settings/" + this._sectionSlug(first));
		return first;
	}
	_optionSearchText(thing: Options | string): string {
		if (typeof thing === "string") return thing.toLowerCase();
		const parts: string[] = [thing.name];
		const walk = (opt: Options) => {
			for (const item of opt.options) {
				if (item instanceof Options) {
					parts.push(item.name);
					walk(item);
				} else {
					if ("label" in item && typeof (item as {label?: unknown}).label === "string") {
						parts.push((item as {label: string}).label);
					}
					if ("text" in item && typeof (item as {text?: unknown}).text === "string") {
						parts.push((item as {text: string}).text);
					}
					if (
						"textContent" in item &&
						typeof (item as {textContent?: unknown}).textContent === "string"
					) {
						parts.push((item as {textContent: string}).textContent);
					}
				}
			}
		};
		walk(thing);
		return parts.join(" ").toLowerCase();
	}
	_linkMatchesSearch(link: HTMLElement, query: string): boolean {
		if (!query) return true;
		if (link.textContent?.toLowerCase().includes(query)) return true;
		if (link.dataset.search?.includes(query)) return true;
		return false;
	}
	_setSectionExpanded(sidebar: HTMLElement, header: HTMLElement, expanded: boolean) {
		header.setAttribute("aria-expanded", expanded ? "true" : "false");
		const sectionName = header.dataset.section;
		if (!sectionName) return;
		const searchInput = sidebar.querySelector<HTMLInputElement>(".settingsSearch");
		const query = searchInput?.value.trim().toLowerCase() ?? "";
		sidebar.querySelectorAll<HTMLElement>(".cardLink").forEach((link) => {
			if (link.dataset.section !== sectionName) return;
			const matchesSearch = this._linkMatchesSearch(link, query);
			const visible = expanded && matchesSearch;
			link.hidden = !visible;
			link.style.display = visible ? "" : "none";
		});
	}
	_filterNav(sidebar: HTMLElement, rawQuery: string) {
		const query = rawQuery.trim().toLowerCase();
		const headers = sidebar.querySelectorAll<HTMLElement>(".sectionHeader");
		const links = sidebar.querySelectorAll<HTMLElement>(".cardLink");
		if (!query) {
			headers.forEach((header) => {
				header.hidden = false;
				header.style.display = "";
			});
			links.forEach((link) => {
				const sectionName = link.dataset.section;
				const header = Array.from(headers).find((h) => h.dataset.section === sectionName);
				const expanded = header ? header.getAttribute("aria-expanded") !== "false" : true;
				link.hidden = !expanded;
				link.style.display = expanded ? "" : "none";
			});
			return;
		}
		const matchingSections = new Set<string>();
		links.forEach((link) => {
			const match = this._linkMatchesSearch(link, query);
			link.hidden = !match;
			link.style.display = match ? "" : "none";
			if (match && link.dataset.section) {
				matchingSections.add(link.dataset.section);
			}
		});
		headers.forEach((header) => {
			const sectionName = header.dataset.section ?? "";
			const selfMatch = header.textContent?.toLowerCase().includes(query) ?? false;
			const match = selfMatch || matchingSections.has(sectionName);
			header.hidden = !match;
			header.style.display = match ? "" : "none";
		});
	}
	_sectionNames(): string[] {
		const names: string[] = [];
		for (const [, name] of this.sectionHeaders) {
			if (!names.includes(name)) names.push(name);
		}
		return names;
	}
	_sectionButtons(sectionName: string): [string, Options | string, string?][] {
		const result: [string, Options | string, string?][] = [];
		let startIdx = -1;
		let endIdx = this.buttons.length;
		for (const [idx, name] of this.sectionHeaders) {
			if (name === sectionName) {
				startIdx = idx;
			} else if (startIdx >= 0) {
				endIdx = idx;
				break;
			}
		}
		for (let i = startIdx; i < endIdx && i < this.buttons.length; i++) {
			result.push(this.buttons[i]);
		}
		return result;
	}
	_addAllCardLinks(sidebar: HTMLElement, optionsArea: HTMLElement) {
		const sections = this._sectionNames();
		for (const sectionName of sections) {
			const header = sidebar.querySelector<HTMLElement>(
				`.sectionHeader[data-section="${sectionName}"]`,
			);
			if (!header) continue;
			const buttons = this._sectionButtons(sectionName);
			let insertAfter: HTMLElement | null = header;
			for (const btn of buttons) {
				const [name, thing] = btn;
				const cardId = "card-" + name.replace(/\s+/g, "-").toLowerCase();
				const link = document.createElement("button");
				link.classList.add("SettingsButton", "cardLink");
				link.dataset.section = sectionName;
				link.dataset.search = this._optionSearchText(thing);
				const label = document.createElement("span");
				label.textContent = name;
				link.append(label);
				link.onclick = () => {
					window.history.replaceState(null, "", "#settings/" + this._sectionSlug(sectionName));
					if (this._activeSection !== sectionName) {
						sidebar
							.querySelectorAll(".sectionHeader")
							.forEach((el) => el.classList.remove("activeSetting"));
						header.classList.add("activeSetting");
						if (this.warndiv) this.warndiv.remove();
						this._renderSection(sectionName, optionsArea);
					}
					if (window.innerWidth <= 1012) {
						sidebar.classList.add("mobileHidden");
						optionsArea.classList.remove("mobileHidden");
						this._showMobileBack();
						requestAnimationFrame(() => {
							document.getElementById(cardId)?.scrollIntoView({behavior: "smooth", block: "start"});
						});
						return;
					}
					requestAnimationFrame(() => {
						document.getElementById(cardId)?.scrollIntoView({behavior: "smooth", block: "start"});
					});
				};
				if (insertAfter) {
					insertAfter.insertAdjacentElement("afterend", link);
					insertAfter = link;
				}
			}
		}
	}
	_renderSection(sectionName: string, htmlarea: HTMLElement) {
		const buttons = this._sectionButtons(sectionName);
		if (!buttons.length) return;

		this._activeSection = sectionName;
		htmlarea.innerHTML = "";

		const titlediv = document.createElement("div");
		titlediv.classList.add("titlediv", "flexttb");

		const grid = document.createElement("div");
		grid.classList.add("settingsGrid");

		for (const btn of buttons) {
			const [name, thing] = btn;
			if (thing instanceof Options) {
				thing.subOptions = undefined;
				const cardId = "card-" + name.replace(/\s+/g, "-").toLowerCase();
				const card = document.createElement("div");
				card.classList.add("settingsCard");
				card.id = cardId;
				if (thing.ltr || (thing as any)._fullWidth) card.classList.add("settingsCardWide");
				card.append(thing.generateHTML());
				grid.append(card);
			}
		}

		titlediv.append(grid);
		htmlarea.append(titlediv);
	}
	generateButtons(optionsArea: HTMLElement) {
		const buttonTable = document.createElement("div");
		buttonTable.classList.add("settingbuttons");
		if (this.sectionHeaders.size) {
			buttonTable.classList.add("groupedSettings");
		}
		if (this.top) {
			buttonTable.classList.add("flexltr");
		}
		if (this.sectionHeaders.size) {
			const searchInput = document.createElement("input");
			searchInput.type = "text";
			searchInput.classList.add("settingsSearch");
			const searchPlaceholder = navLabel("settings.searchPlaceholder", "Search settings");
			searchInput.placeholder = searchPlaceholder;
			searchInput.addEventListener("input", () => {
				this._filterNav(buttonTable, searchInput.value);
			});
			buttonTable.append(searchInput);

			const fb = document.createElement("a");
			fb.textContent = I18n.settings.feedback();
			fb.href = "https://github.com/lbds137/machloket-client/issues";
			fb.target = "_blank";
			fb.rel = "noopener noreferrer";
			fb.classList.add("settingsFeedback");
			buttonTable.append(fb);
		}
		if (this.sectionHeaders.size) {
			const sections = this._sectionNames();
			const initialSection = this._resolveInitialSection(sections);
			this._activeSection = initialSection ?? null;
			for (const name of sections) {
				const header = this.makeSectionHeaderHTML(name);
				if (name === initialSection) {
					header.classList.add("activeSetting");
				}
				header.onclick = () => {
					// Label click navigates and expands, never collapses — the chevron is
					// the only collapse toggle (a collapsing navigation hid the page the
					// click just opened, and the keyboard nav's focus-click amplified it).
					if (header.getAttribute("aria-expanded") === "false") {
						this._setSectionExpanded(buttonTable, header, true);
					}
					if (this.warndiv) this.warndiv.remove();
					buttonTable
						.querySelectorAll(".sectionHeader")
						.forEach((el) => el.classList.remove("activeSetting"));
					header.classList.add("activeSetting");
					window.history.replaceState(null, "", "#settings/" + this._sectionSlug(name));
					this._renderSection(name, optionsArea);
					if (window.innerWidth <= 1012) {
						buttonTable.classList.add("mobileHidden");
						optionsArea.classList.remove("mobileHidden");
						this._showMobileBack();
					}
				};
				header.querySelector(".sectionChevron")?.addEventListener("click", (e) => {
					e.stopPropagation();
					const expanded = header.getAttribute("aria-expanded") !== "false";
					this._setSectionExpanded(buttonTable, header, !expanded);
				});
				buttonTable.append(header);
			}
			this._addAllCardLinks(buttonTable, optionsArea);
		} else {
			for (let i = 0; i < this.buttons.length; i++) {
				const thing = this.buttons[i];
				buttonTable.append(this.makeButtonHTML(thing, optionsArea));
			}
		}
		if (this.sectionHeaders.size) {
			const foot = document.createElement("div");
			foot.classList.add("settingsBuildInfo");
			const buildInfoText = navLabel("settings.buildInfo", `Machloket web ${packageJson.version}`);
			foot.textContent = buildInfoText;
			buttonTable.append(foot);
		}
		this._initKeyboardNav(buttonTable);
		return buttonTable;
	}
	private _initKeyboardNav(container: HTMLElement) {
		container.addEventListener("keydown", (e) => {
			const focusedHeader =
				document.activeElement instanceof HTMLElement && container.contains(document.activeElement)
					? document.activeElement.closest<HTMLElement>(".sectionHeader")
					: null;
			if (e.key === "ArrowRight" && focusedHeader) {
				e.preventDefault();
				this._setSectionExpanded(container, focusedHeader, true);
				return;
			}
			if (e.key === "ArrowLeft" && focusedHeader) {
				e.preventDefault();
				this._setSectionExpanded(container, focusedHeader, false);
				return;
			}
			if (
				e.target instanceof HTMLInputElement &&
				(e.key === "Home" || e.key === "End" || e.key === "ArrowLeft" || e.key === "ArrowRight")
			) {
				return;
			}
			const navItems = Array.from(
				container.querySelectorAll<HTMLElement>(".SettingsButton"),
			).filter((el) => !el.hidden && el.style.display !== "none");
			if (!navItems.length) return;
			const focusedBtn =
				document.activeElement instanceof HTMLElement && container.contains(document.activeElement)
					? document.activeElement.closest<HTMLElement>(".SettingsButton")
					: null;
			const current =
				(focusedBtn && navItems.includes(focusedBtn) ? focusedBtn : null) ||
				container.querySelector<HTMLElement>(".activeSetting") ||
				navItems[0];
			let idx = navItems.indexOf(current);
			if (idx < 0) idx = 0;
			if (e.key === "ArrowDown") {
				e.preventDefault();
				idx = (idx + 1) % navItems.length;
			} else if (e.key === "ArrowUp") {
				e.preventDefault();
				idx = (idx - 1 + navItems.length) % navItems.length;
			} else if (e.key === "Home") {
				e.preventDefault();
				idx = 0;
			} else if (e.key === "End") {
				e.preventDefault();
				idx = navItems.length - 1;
			} else {
				return;
			}
			navItems[idx].focus();
			navItems[idx].click();
		});
	}
	handleString(str: string): HTMLElement {
		const div = document.createElement("span");
		div.textContent = str;
		return div;
	}
	_showMobileBack() {
		if (window.innerWidth > 1012) return;
		if (this._backButton) this._backButton.style.display = "";
	}
	_hideMobileBack() {
		if (this._backButton) this._backButton.style.display = "none";
	}
	last?: Options | string;
	/** Marks the row of the page on show, for the eye and for screen readers. */
	protected markOpen() {
		for (const [thing, button] of this.buttonMap) {
			const open = thing === this.last;
			button.classList.toggle("activeSetting", open);
			if (open) button.setAttribute("aria-current", "true");
			else button.removeAttribute("aria-current");
		}
	}
	generateHTMLArea(buttonInfo: Options | string, htmlarea: HTMLElement) {
		this.last = buttonInfo;
		this.markOpen();
		let html: HTMLElement;
		if (buttonInfo instanceof Options) {
			buttonInfo.subOptions = undefined;
			html = buttonInfo.generateHTML();
		} else {
			html = this.handleString(buttonInfo);
		}

		htmlarea.innerHTML = "";
		htmlarea.append(html);

		return html;
	}
	changed(html: HTMLElement) {
		this.warndiv = html;
		document.body.append(html);
	}
	watchForChange() {}
	save() {}
	submit() {}
}

function setAccessibleLabel(el: HTMLElement, label: string) {
	const accessibleLabel = label.trim();
	if (accessibleLabel) el.setAttribute("aria-label", accessibleLabel);
}

class TextInput implements OptionsElement<string> {
	readonly label: string;
	readonly owner: Options;
	readonly onSubmit: (str: string) => void;
	value: string;
	input!: WeakRef<HTMLInputElement>;
	password: boolean;
	spaceReplace: string;
	constructor(
		label: string,
		onSubmit: (str: string) => void,
		owner: Options,
		{initText = "", password = false, spaceReplace = " "} = {},
	) {
		this.label = label;
		this.value = initText;
		this.owner = owner;
		this.onSubmit = onSubmit;
		this.password = password;
		this.spaceReplace = spaceReplace;
	}
	generateHTML(): HTMLDivElement {
		const div = document.createElement("div");
		const span = document.createElement("span");
		span.textContent = this.label;
		div.append(span);
		const input = document.createElement("input");
		setAccessibleLabel(input, this.label);
		input.value = this.value;
		input.type = this.password ? "password" : "text";
		input.oninput = this.onChange.bind(this);
		this.input = new WeakRef(input);
		div.append(input);
		return div;
	}
	onChange() {
		this.owner.changed();
		const input = this.input.deref();
		if (input) {
			// Replaced on input, not keyup: a paste, a touch keyboard or the last keystroke
			// otherwise kept its spaces in the stored value.
			if (this.spaceReplace !== " " && input.value.includes(" ")) {
				const caret = input.selectionStart;
				const before =
					caret === null ? "" : input.value.slice(0, caret).replace(/ /g, this.spaceReplace);
				input.value = input.value.replace(/ /g, this.spaceReplace);
				if (caret !== null) input.setSelectionRange(before.length, before.length);
			}
			const value = input.value as string;
			this.onchange(value);
			this.value = value;
		}
	}
	onchange: (str: string) => void = (_) => {};
	watchForChange(func: (str: string) => void) {
		this.onchange = func;
	}
	submit() {
		this.onSubmit(this.value);
	}
}
class DateInput extends TextInput {
	dateValue: Date | null;
	constructor(
		label: string,
		onSubmit: (str: string) => void,
		owner: Options,
		{initText = "" as string | Date} = {},
	) {
		let initDate: DateInput["dateValue"] = null;
		if (initText instanceof Date) {
			initDate = initText;
			initText = "";
		}
		super(label, onSubmit, owner, {initText});
		this.dateValue = initDate;
	}
	generateHTML(): HTMLDivElement {
		const div = super.generateHTML();
		const input = this.input.deref();
		if (input) {
			input.type = "date";
			if (this.dateValue) input.valueAsDate = this.dateValue;
		}
		return div;
	}
	onChange() {
		const input = this.input.deref();
		if (input) {
			const value = input.valueAsDate;
			this.dateValue = value;
		}
		super.onChange();
	}
}
class SettingsMDText implements OptionsElement<void> {
	readonly onSubmit!: (str: string) => void;
	value!: void;
	text: MarkDown;
	elm!: WeakRef<HTMLSpanElement>;
	constructor(text: MarkDown) {
		this.text = text;
	}
	generateHTML(): HTMLSpanElement {
		const span = document.createElement("span");
		this.elm = new WeakRef(span);
		this.setText(this.text);
		return span;
	}
	setText(text: MarkDown) {
		this.text = text;
		if (this.elm) {
			const span = this.elm.deref();
			if (span) {
				span.innerHTML = "";

				span.append(text.makeHTML());
			}
		}
	}
	watchForChange() {}
	submit() {}
}

class SettingsText implements OptionsElement<void> {
	readonly onSubmit!: (str: string) => void;
	value!: void;
	text: string;
	elm!: WeakRef<HTMLSpanElement>;
	constructor(text: string) {
		this.text = text;
	}
	generateHTML(): HTMLSpanElement {
		const span = document.createElement("span");
		span.innerText = this.text;
		span.hidden = this.text === "";
		this.elm = new WeakRef(span);
		return span;
	}
	setText(text: string) {
		// The state updates too: a re-render (returnFromSub) regenerates from this.text, and
		// a DOM-only setText would show the old string again (the bot-token reset did).
		this.text = text;
		if (this.elm) {
			const span = this.elm.deref();
			if (span) {
				span.innerText = text;
				span.hidden = text === "";
			}
		}
	}
	watchForChange() {}
	submit() {}
}
class SettingsTitle implements OptionsElement<void> {
	readonly onSubmit!: (str: string) => void;
	value!: void;
	readonly text: string;
	constructor(text: string) {
		this.text = text;
	}
	generateHTML(): HTMLSpanElement {
		const span = document.createElement("h2");
		span.innerText = this.text;
		return span;
	}
	watchForChange() {}
	submit() {}
}
class CheckboxInput implements OptionsElement<boolean> {
	readonly label: string;
	readonly owner: Options;
	readonly onSubmit: (str: boolean) => void;
	value: boolean;
	// Changed only through setDisabled, which also updates the rendered input.
	private isDisabled: boolean;
	get disabled(): boolean {
		return this.isDisabled;
	}
	input!: WeakRef<HTMLInputElement>;
	constructor(
		label: string,
		onSubmit: (str: boolean) => void,
		owner: Options,
		{initState = false, disabled = false} = {},
	) {
		this.label = label;
		this.value = initState;
		this.isDisabled = disabled;
		this.owner = owner;
		this.onSubmit = onSubmit;
	}
	generateHTML(): HTMLDivElement {
		const div = document.createElement("div");
		const span = document.createElement("span");
		span.textContent = this.label;
		div.append(span);
		const input = document.createElement("input");
		input.type = "checkbox";
		input.checked = this.value;
		input.disabled = this.disabled;
		input.oninput = this.onChange.bind(this);
		this.input = new WeakRef(input);
		div.append(input);
		return div;
	}
	private onChange() {
		this.owner.changed();
		const input = this.input.deref();
		if (input) {
			const value = input.checked as boolean;
			this.value = value;
			this.onchange(value);
		}
	}
	setState(state: boolean) {
		this.value = state;
		if (this.input) {
			const checkbox = this.input.deref();
			if (checkbox) {
				checkbox.checked = state;
			}
		}
	}
	setDisabled(disabled: boolean) {
		this.isDisabled = disabled;
		const checkbox = this.input?.deref();
		if (checkbox) checkbox.disabled = disabled;
	}
	onchange: (str: boolean) => void = (_) => {};
	watchForChange(func: (str: boolean) => void) {
		this.onchange = func;
	}
	submit() {
		this.onSubmit(this.value);
	}
}

class ButtonInput implements OptionsElement<void> {
	readonly label: string;
	readonly owner: Options;
	readonly onClick: () => void;
	private _textContent: string;
	value!: void;
	constructor(label: string, textContent: string, onClick: () => void, owner: Options, {} = {}) {
		this.label = label;
		this.owner = owner;
		this.onClick = onClick;
		this._textContent = textContent;
	}
	buttonHtml?: HTMLButtonElement;
	get textContent() {
		return this._textContent;
	}
	set textContent(textContent: string) {
		this._textContent = textContent;
		if (this.buttonHtml) {
			this.buttonHtml.textContent = textContent;
		}
	}
	generateHTML(): HTMLDivElement {
		const div = document.createElement("div");
		if (this.label) {
			const span = document.createElement("span");
			span.classList.add("inlinelabel");
			span.textContent = this.label;
			div.append(span);
		}
		const button = document.createElement("button");
		button.textContent = this._textContent;
		button.onclick = this.onClickEvent.bind(this);
		this.buttonHtml = button;
		div.append(button);
		return div;
	}
	private onClickEvent() {
		this.onClick();
	}
	watchForChange() {}
	submit() {}
}

export class ColorInput implements OptionsElement<string> {
	readonly label: string;
	readonly owner: Options;
	readonly onSubmit: (str: string) => void;
	readonly resetColor?: string;
	readonly resetLabel: string;
	readonly resetAriaLabel?: string;
	colorContent: string;
	input!: WeakRef<HTMLInputElement>;
	resetButton?: WeakRef<HTMLButtonElement>;
	value: string;
	constructor(
		label: string,
		onSubmit: (str: string) => void,
		owner: Options,
		{
			initColor = "#000000",
			resetColor,
			resetLabel = "Reset",
			resetAriaLabel,
		}: {
			initColor?: string;
			resetColor?: string;
			resetLabel?: string;
			resetAriaLabel?: string;
		} = {},
	) {
		this.label = label;
		this.colorContent = initColor;
		this.value = initColor;
		this.owner = owner;
		this.onSubmit = onSubmit;
		this.resetColor = resetColor;
		this.resetLabel = resetLabel;
		this.resetAriaLabel = resetAriaLabel;
	}
	private isAtResetColor(value: string): boolean {
		return this.resetColor !== undefined && value.toLowerCase() === this.resetColor.toLowerCase();
	}
	generateHTML(): HTMLDivElement {
		const div = document.createElement("div");
		const span = document.createElement("span");
		span.textContent = this.label;
		div.append(span);
		const input = document.createElement("input");
		setAccessibleLabel(input, this.label);
		input.value = this.colorContent;
		input.type = "color";
		input.oninput = this.onChange.bind(this);
		this.input = new WeakRef(input);
		if (this.resetColor !== undefined) {
			const row = document.createElement("div");
			row.classList.add("colorInputRow");
			const reset = document.createElement("button");
			reset.type = "button";
			reset.classList.add("colorResetBtn");
			reset.textContent = this.resetLabel;
			if (this.resetAriaLabel) {
				reset.setAttribute("aria-label", this.resetAriaLabel);
			}
			reset.disabled = this.isAtResetColor(input.value);
			reset.onclick = () => {
				if (this.resetColor === undefined) return;
				input.value = this.resetColor.toLowerCase();
				this.onChange();
				input.focus();
			};
			this.resetButton = new WeakRef(reset);
			row.append(input, reset);
			div.append(row);
		} else {
			div.append(input);
		}
		return div;
	}
	private onChange() {
		this.owner.changed();
		const input = this.input.deref();
		if (input) {
			const value = input.value as string;
			this.value = value;
			this.onchange(value);
			this.colorContent = value;
			const reset = this.resetButton?.deref();
			if (reset) {
				reset.disabled = this.isAtResetColor(value);
			}
		}
	}
	onchange: (str: string) => void = (_) => {};
	watchForChange(func: (str: string) => void) {
		this.onchange = func;
	}
	submit() {
		this.onSubmit(this.colorContent);
	}
}
interface searchRes {
	value: string;
	name: string;
}
class AsyncMultiSelect implements OptionsElement<string[]> {
	readonly label: string;
	readonly owner: Options;
	readonly onSubmit: (str: string[]) => void;
	select!: WeakRef<HTMLSelectElement>;
	searchFunc: (term: string, cur: string[]) => Promise<searchRes[]> | searchRes[];
	value = [] as string[];
	nmap = [] as string[];
	constructor(
		label: string,
		onSubmit: (str: string[]) => void,
		selections: AsyncMultiSelect["searchFunc"],
		owner: Options,
		{defaultValues = []}: {defaultValues: searchRes[]} = {defaultValues: []},
	) {
		this.label = label;
		this.value = defaultValues.map((_) => _.value);
		this.nmap = defaultValues.map((_) => _.name);
		this.owner = owner;
		this.onSubmit = onSubmit;
		this.searchFunc = selections;
	}
	generateHTML() {
		const div = document.createElement("div");
		const span = document.createElement("span");
		span.textContent = this.label;
		div.append(span);
		const s = document.createElement("div");
		s.classList.add("amsCont");
		const genArea = () => {
			s.textContent = "";
			let i = 0;
			for (const name of this.nmap) {
				const si = i++;
				const elm = document.createElement("div");
				elm.classList.add("amsElm", "flexltr");

				const x = document.createElement("span");
				x.classList.add("svgicon", "svg-plainx");
				x.onclick = () => {
					this.value.splice(si, 1);
					this.nmap.splice(si, 1);
					genArea();
					this.onchange(this.value);
				};
				const nspan = document.createElement("span");
				nspan.textContent = name;

				elm.append(nspan, x);

				s.append(elm);
			}
			const addbg = document.createElement("div");
			addbg.classList.add("addbg");
			const add = document.createElement("span");
			add.classList.add("svgicon", "svg-plus");
			addbg.append(add);
			s.append(addbg);
			add.onclick = (e) => {
				this.popUpSearchBox(e.x, e.y, () => {
					genArea();
					this.onchange(this.value);
				});
			};
		};
		genArea();
		div.append(s);
		return div;
	}
	async popUpSearchBox(x: number, y: number, done: () => void) {
		const searchBox = document.createElement("div");
		searchBox.style.top = y + "px";
		searchBox.style.left = x + "px";
		searchBox.classList.add("amsBox");
		const input = document.createElement("input");
		input.type = "text";

		const reses = document.createElement("div");
		reses.classList.add("flexttb", "reses");
		searchBox.append(input, reses);
		// Set once, not per search: a blur must close the box even when no search has run.
		input.onblur = () => removeAni(searchBox);
		let opts = [] as searchRes[];
		let picked = false;
		const pick = (opt: searchRes) => {
			if (picked) return;
			picked = true;
			removeAni(searchBox);
			this.value.push(opt.value);
			this.nmap.push(opt.name);
			done();
		};
		// Only the newest search renders: an older, slower answer must not replace it.
		let searches = 0;
		let latest = Promise.resolve();
		const runSearch = async () => {
			const run = ++searches;
			let res: searchRes[];
			try {
				res = await this.searchFunc(input.value || "", this.value);
			} catch (e) {
				// A failing search (offline, refused) shows the failure in the box and
				// picks nothing on Enter; typing again retries.
				if (run !== searches) return;
				opts = [];
				reses.textContent = "";
				const err = document.createElement("span");
				err.textContent = I18n.requestFailed(e instanceof Error ? e.message : String(e));
				reses.append(err);
				return;
			}
			if (run !== searches) return;
			reses.textContent = "";
			opts = res;
			for (const opt of opts) {
				const span = document.createElement("span");
				span.textContent = opt.name;
				span.onmousedown = () => pick(opt);
				reses.append(span);
			}
		};
		const search = () => (latest = runSearch());

		input.oninput = search;
		input.onkeyup = async (e) => {
			if (e.key !== "Enter") return;
			// The top result for what's typed now, not for an earlier keystroke: wait until
			// no newer search started while waiting.
			let waited;
			do {
				waited = latest;
				await waited;
			} while (waited !== latest);
			if (opts[0]) pick(opts[0]);
		};

		search();
		document.body.append(searchBox);
		input.focus();
	}
	submit() {
		this.onSubmit(this.value);
	}
	onchange: (str: string[]) => void = (_) => {};
	watchForChange(func: (str: string[]) => void) {
		this.onchange = func;
	}
}
class SelectInput implements OptionsElement<number> {
	readonly label: string;
	readonly owner: Options;
	readonly onSubmit: (str: number) => void;
	options: readonly string[];
	groups?: readonly {label: string; count: number}[];
	index: number;
	select!: WeakRef<HTMLSelectElement>;
	radio: boolean;
	private static radioGroups = 0;
	private readonly radioGroup = "selectInput" + SelectInput.radioGroups++;
	get value() {
		return this.index;
	}
	constructor(
		label: string,
		onSubmit: (str: number) => void,
		options: readonly string[],
		owner: Options,
		{
			defaultIndex = 0,
			radio = false,
			groups,
		}: {
			defaultIndex?: number;
			radio?: boolean;
			groups?: readonly {label: string; count: number}[];
		} = {},
	) {
		this.label = label;
		this.index = defaultIndex;
		this.owner = owner;
		this.onSubmit = onSubmit;
		this.options = options;
		this.groups = groups;
		this.radio = radio;
	}
	generateHTML(): HTMLDivElement {
		if (this.radio) {
			const map = new WeakMap<HTMLInputElement, number>();
			const div = document.createElement("div");
			const fieldset = document.createElement("fieldset");
			fieldset.addEventListener("change", () => {
				let i = -1;
				for (const thing of Array.from(fieldset.children)) {
					i++;
					if (i === 0) {
						continue;
					}
					const checkbox = thing.children[0].children[0] as HTMLInputElement;
					if (checkbox.checked) {
						this.onChange(map.get(checkbox));
					}
				}
			});
			const legend = document.createElement("legend");
			legend.textContent = this.label;
			fieldset.appendChild(legend);
			let i = 0;
			for (const thing of this.options) {
				const div = document.createElement("div");
				const input = document.createElement("input");
				input.classList.add("radio");
				input.type = "radio";
				// Two radio selects with the same label must not share one group.
				input.name = this.radioGroup;
				input.value = thing;
				map.set(input, i);
				if (i === this.index) {
					input.checked = true;
				}
				const label = document.createElement("label");

				label.appendChild(input);
				const span = document.createElement("span");
				span.textContent = thing;
				label.appendChild(span);
				div.appendChild(label);
				fieldset.appendChild(div);
				i++;
			}
			div.appendChild(fieldset);
			return div;
		}
		const div = document.createElement("div");
		const span = document.createElement("span");
		span.textContent = this.label;
		div.append(span);
		const selectSpan = document.createElement("span");
		selectSpan.classList.add("selectspan");
		const select = document.createElement("select");

		select.onchange = this.onChange.bind(this, -1);
		const validGroups =
			this.groups &&
			this.groups.every((g) => Number.isInteger(g.count) && g.count > 0) &&
			this.groups.reduce((sum, g) => sum + g.count, 0) === this.options.length;
		if (validGroups) {
			let offset = 0;
			for (const group of this.groups!) {
				const optgroup = document.createElement("optgroup");
				optgroup.label = group.label;
				for (const thing of this.options.slice(offset, offset + group.count)) {
					const option = document.createElement("option");
					option.textContent = thing;
					optgroup.appendChild(option);
				}
				select.appendChild(optgroup);
				offset += group.count;
			}
		} else {
			for (const thing of this.options) {
				const option = document.createElement("option");
				option.textContent = thing;
				select.appendChild(option);
			}
		}
		this.select = new WeakRef(select);
		select.selectedIndex = this.index;
		selectSpan.append(select);
		const selectArrow = document.createElement("span");
		selectArrow.classList.add("svgicon", "svg-category", "selectarrow");
		selectSpan.append(selectArrow);
		div.append(selectSpan);
		return div;
	}
	private onChange(index = -1) {
		this.owner.changed();
		if (index !== -1) {
			this.index = index;
			this.onchange(index);
			return;
		}
		const select = this.select.deref();
		if (select) {
			const value = select.selectedIndex;
			this.onchange(value);
			this.index = value;
		}
	}
	onchange: (str: number) => void = (_) => {};
	watchForChange(func: (str: number) => void) {
		this.onchange = func;
	}
	submit() {
		this.onSubmit(this.index);
	}
}
class MDInput implements OptionsElement<string> {
	readonly label: string;
	readonly owner: Options;
	readonly onSubmit: (str: string) => void;
	value: string;
	input!: WeakRef<HTMLTextAreaElement>;
	constructor(
		label: string,
		onSubmit: (str: string) => void,
		owner: Options,
		{initText = ""} = {},
	) {
		this.label = label;
		this.value = initText;
		this.owner = owner;
		this.onSubmit = onSubmit;
	}
	generateHTML(): HTMLDivElement {
		const div = document.createElement("div");
		const span = document.createElement("span");
		span.textContent = this.label;
		div.append(span);
		div.append(document.createElement("br"));
		const input = document.createElement("textarea");
		setAccessibleLabel(input, this.label);
		input.value = this.value;
		input.oninput = this.onChange.bind(this);
		this.input = new WeakRef(input);
		div.append(input);
		return div;
	}
	onChange() {
		this.owner.changed();
		const input = this.input.deref();
		if (input) {
			const value = input.value as string;
			this.onchange(value);
			this.value = value;
		}
	}
	onchange: (str: string) => void = (_) => {};
	watchForChange(func: (str: string) => void) {
		this.onchange = func;
	}
	submit() {
		this.onSubmit(this.value);
	}
}
class EmojiInput implements OptionsElement<Emoji | undefined | null> {
	readonly label: string;
	readonly owner: Options;
	readonly onSubmit: (str: Emoji | undefined | null) => void;
	input!: WeakRef<HTMLInputElement>;
	value!: Emoji | undefined | null;
	localuser: Localuser;
	clear: boolean;
	guild: boolean;
	/** An input that saves on its own (each pick PATCHes): picks and clears must not raise
	 * the unsaved-changes bar — it would offer a Save that only re-sends what landed. */
	immediate: boolean;
	/** The stable slot the displayed element lives in: a broken emoji image is replaced inside
	 * it (onImgBroken), so swaps go through the slot, never through a possibly detached element. */
	private emojiSlot?: HTMLElement;
	constructor(
		label: string,
		onSubmit: (str: Emoji | undefined | null) => void,
		owner: Options,
		localuser: Localuser,
		{
			initEmoji = undefined,
			clear = false,
			guild = true,
			immediate = false,
		}: {initEmoji?: undefined | Emoji; clear?: boolean; guild?: boolean; immediate?: boolean} = {},
	) {
		this.label = label;
		this.owner = owner;
		this.guild = guild;
		this.onSubmit = onSubmit;
		this.value = initEmoji;
		this.localuser = localuser;
		this.clear = !!clear;
		this.immediate = immediate;
	}
	generateHTML(): HTMLElement {
		const outDiv = document.createElement("div");
		outDiv.classList.add("flexltr");
		const div = document.createElement("div");
		div.classList.add("flexltr", "emojiForm");
		const label = document.createElement("span");
		label.textContent = this.label;

		// The displayed element lives on the instance, not in a closure local: setEmoji
		// swaps it too, and the pick/clear handlers below must act on whatever is current.
		const emptySlot = () => {
			const span = document.createElement("span");
			span.classList.add("emptyEmoji");
			return span;
		};
		const slot = document.createElement("span");
		slot.classList.add("emojiSlot");
		this.emojiSlot = slot;
		const emoji = this.value ? this.value.getHTML() : emptySlot();
		slot.append(emoji);
		div.onclick = (e) => {
			e.preventDefault();
			e.stopImmediatePropagation();
			(async () => {
				const emj = await this.localuser.emojiPicker(e.x, e.y, this.guild);
				if (emj) {
					this.value = emj;
					this.emojiSlot?.replaceChildren(emj.getHTML());
					this.onchange(emj);
					if (!this.immediate) this.owner.changed();
				}
			})();
		};
		div.append(label, slot);
		outDiv.append(div);
		if (this.clear) {
			const button = document.createElement("button");
			button.textContent = I18n.settings.clear();
			button.onclick = () => {
				this.value = null;
				const empty = emptySlot();
				this.emojiSlot?.replaceChildren(empty);
				this.onchange(null);
				if (!this.immediate) this.owner.changed();
			};
			outDiv.append(button);
		}

		return outDiv;
	}
	onchange = (_: Emoji | undefined | null) => {};
	watchForChange(func: (arg1: Emoji | undefined | null) => void) {
		this.onchange = func;
	}
	/** Swaps the displayed emoji and the value WITHOUT firing onchange or raising the bar:
	 * a refused save restoring the server's state calls this, and must not re-run the pick
	 * handlers (settings.ts pick/clear swap the display themselves). */
	setEmoji(value: Emoji | undefined | null) {
		this.value = value;
		const slot = this.emojiSlot;
		if (!slot) return;
		let next: HTMLElement;
		if (value) {
			next = value.getHTML();
		} else {
			next = document.createElement("span");
			next.classList.add("emptyEmoji");
		}
		slot.replaceChildren(next);
	}
	submit() {
		this.onSubmit(this.value);
	}
}

class FileInput implements OptionsElement<FileList | null | undefined> {
	readonly label: string;
	readonly owner: Options;
	readonly onSubmit: (str: FileList | null) => void;
	input!: WeakRef<HTMLInputElement>;
	value: FileList | null | undefined = undefined;
	clear: boolean;
	constructor(
		label: string,
		onSubmit: (str: FileList | null) => void,
		owner: Options,
		{clear = false} = {},
	) {
		this.label = label;
		this.owner = owner;
		this.onSubmit = onSubmit;
		this.clear = clear;
	}
	generateHTML(): HTMLDivElement {
		const div = document.createElement("div");
		const span = document.createElement("span");
		span.textContent = this.label;
		div.append(span);
		const innerDiv = document.createElement("div");
		innerDiv.classList.add("flexltr", "fileinputdiv");
		const input = document.createElement("input");
		setAccessibleLabel(input, this.label);
		input.type = "file";
		input.oninput = this.onChange.bind(this);
		this.input = new WeakRef(input);
		innerDiv.append(input);
		if (this.clear) {
			const button = document.createElement("button");
			button.textContent = I18n.settings.clear();
			button.onclick = (_) => {
				if (this.onchange) {
					this.onchange(null);
				}
				this.value = null;
				// So picking the same file again is a change.
				input.value = "";
				this.owner.changed();
			};
			innerDiv.append(button);
		}
		div.append(innerDiv);
		return div;
	}
	onChange() {
		const input = this.input.deref();
		// A picker closed without a file keeps the earlier pick (the browser may have emptied
		// the input's list, but the FileList kept in `value` still holds it).
		if (input && !input.files?.length) return;
		this.owner.changed();
		if (input) {
			this.value = input.files;
			if (this.onchange) {
				this.onchange(input.files);
			}
		}
	}
	onchange: ((str: FileList | null | undefined) => void) | null = null;
	watchForChange(func: (str: FileList | null | undefined) => void) {
		this.onchange = func;
	}
	submit() {
		const input = this.input.deref();
		if (input) {
			// The last pick, or null once cleared (remove the file), whatever the input holds now.
			this.onSubmit(this.value === undefined ? input.files : this.value);
		}
	}
}
class ImageInput extends FileInput {
	img: HTMLElement;
	constructor(
		label: string,
		onSubmit: (str: FileList | null) => void,
		owner: Options,
		{clear = false, initImg = "", width = -1, objectFit = ""} = {},
	) {
		super(label, onSubmit, owner, {clear});

		let hasimg = "" !== initImg;
		const input = document.createElement("input");
		setAccessibleLabel(input, this.label);
		input.type = "file";
		input.oninput = this.onChange.bind(this);
		this.input = new WeakRef(input);
		input.accept = "image/*";
		const img = document.createElement("img");
		img.src = initImg;

		const button = document.createElement("button");
		button.textContent = I18n.settings.clear();
		button.onclick = (_) => {
			img.src = "";
			if (this.onchange) {
				this.onchange(null);
			}
			this.value = null;
			// So picking the same file again is a change.
			input.value = "";
			this.owner.changed();
			hasimg = false;
			genImg();
		};
		this.clearbutton = button;

		input.addEventListener("change", () => {
			if (!input.files?.length) return;
			const reader = new FileReader();
			reader.onload = (imgf) => {
				const res = imgf.target?.result;
				if (!res) return;
				if (typeof res !== "string") return;
				img.src = res;
				hasimg = true;
				genImg();
			};
			reader.readAsDataURL(input.files[0]);
		});
		const div = document.createElement("div");
		actAsButton(div, true, this.label.trim() || I18n.settings.img());
		const span = document.createElement("span");
		span.textContent = I18n.settings.img();
		const genImg = () => {
			if (hasimg) {
				div.append(img);
				span.remove();
			} else {
				div.append(span);
				img.remove();
			}
		};
		if (width !== -1) {
			div.style.width = width + "px";
			img.style.width = width + "px";
		}
		if (objectFit) img.style.objectFit = objectFit;
		this.img = div;
		div.onclick = () => {
			input.click();
		};
		genImg();
	}
	clearbutton: HTMLButtonElement;
	generateHTML(): HTMLDivElement {
		const div = document.createElement("div");
		const span = document.createElement("span");
		span.textContent = this.label;
		div.append(span);
		const innerDiv = document.createElement("div");
		innerDiv.classList.add("flexltr", "fileinputdiv");
		innerDiv.append(this.img);

		if (this.clear) {
			innerDiv.append(this.clearbutton);
		}
		div.append(innerDiv);
		return div;
	}
}

class HtmlArea implements OptionsElement<void> {
	submit: () => void;
	html: (() => HTMLElement) | HTMLElement;
	value!: void;
	constructor(html: (() => HTMLElement) | HTMLElement, submit: () => void) {
		this.submit = submit;
		this.html = html;
	}
	generateHTML(): HTMLElement {
		if (this.html instanceof Function) {
			return (this.html = this.html());
		} else {
			return this.html;
		}
	}
	watchForChange() {}
}
/**
 * This is a simple wrapper class for Options to make it happy so it can be used outside of Settings.
 */
class Float {
	options: Options;
	html: WeakRef<HTMLElement> = new WeakRef(document.createElement("div"));
	/**
	 * This is a simple wrapper class for Options to make it happy so it can be used outside of Settings.
	 */
	constructor(name: string, options = {ltr: false, noSubmit: true}) {
		this.options = new Options(name, this, options);
	}
	changed(d: HTMLElement) {
		const html = this.html.deref();
		if (!html) return;
		html.append(d);
	}
	generateHTML() {
		const html = this.options.generateHTML();
		this.html = new WeakRef(html);
		return html;
	}
}
/** Where focus was when a dialog opened, and the page or dialog that was in. */
type Opener = {element: HTMLElement; page: HTMLElement | null};
class Dialog {
	/** By the background of the dialog or settings page. Kept after it closes: a dialog opened from it
	 * may outlive it. */
	private static openers = new WeakMap<HTMLElement, Opener>();
	float: Float;
	above = false;
	/** For a message that comes unasked, which then announces itself. */
	private alert: boolean;
	get options() {
		return this.float.options;
	}
	background = new WeakRef(document.createElement("div"));
	constructor(name: string, {ltr = false, noSubmit = true, goAbove = false, alert = false} = {}) {
		this.float = new Float(name, {ltr, noSubmit});
		this.above = goAbove;
		this.alert = alert;
	}
	onhide = () => {};
	/** The first title in the dialog or, without one, its first text. */
	private static nameOf(center: HTMLElement) {
		for (const title of center.querySelectorAll("h1, h2, h3")) {
			const text = title.textContent.trim();
			if (text) return text;
		}
		const texts = document.createTreeWalker(center, NodeFilter.SHOW_TEXT);
		while (texts.nextNode()) {
			const text = texts.currentNode.textContent?.trim();
			if (text) return text;
		}
		return undefined;
	}
	/** Notes what has the focus, before a dialog or settings page takes it. */
	static noteOpener(background: HTMLElement) {
		const active = document.activeElement;
		if (!(active instanceof HTMLElement) || active === document.body) return;
		Dialog.openers.set(background, {
			element: active,
			page: active.closest<HTMLElement>(".background"),
		});
	}
	/** Gives focus back to where it was before the dialog or settings page, unless it has moved on. */
	static returnFocus(background: HTMLElement) {
		const active = document.activeElement;
		const free =
			!active ||
			active === document.body ||
			background.contains(active) ||
			active.closest(CLOSING) !== null;
		if (!free) return;
		const take = (element: HTMLElement | null | undefined) => {
			if (!element?.isConnected || element.closest(CLOSING)) return false;
			element.focus({preventScroll: true});
			if (document.activeElement !== element) return false;
			ignoreHeldKey();
			return true;
		};
		const seen = new Set<Opener>();
		let opener = Dialog.openers.get(background);
		while (opener && !seen.has(opener)) {
			seen.add(opener);
			if (take(opener.element) || take(opener.page)) return;
			opener = opener.page ? Dialog.openers.get(opener.page) : undefined;
		}
		// Opened from a menu, which is gone by now, or while nothing had the focus.
		const pages = [...document.querySelectorAll<HTMLElement>(".background")];
		take(pages.filter((page) => !page.matches(CLOSING)).at(-1));
	}
	private static async close(background: HTMLElement) {
		if (background.matches(CLOSING)) return;
		const gone = removeAni(background);
		Dialog.returnFocus(background);
		await gone;
	}
	show(hideOnClick = true) {
		const background = document.createElement("div");
		background.classList.add("background");
		if (this.above) {
			background.classList.add("aboveOverlay");
		}
		if (!hideOnClick) background.classList.add("solidBackground");
		const center = this.float.generateHTML();
		center.classList.add("centeritem", "nonimagecenter", "dialogModal");
		center.classList.remove("titlediv");
		background.append(center);
		// On the background, which gets the focus.
		background.setAttribute("role", this.alert ? "alertdialog" : "dialog");
		const name = this.options.name || Dialog.nameOf(center);
		if (name) background.setAttribute("aria-label", name);
		Dialog.noteOpener(background);
		document.body.append(background);
		this.background = new WeakRef(background);
		const dismiss = () => {
			if (!hideOnClick || background.matches(CLOSING)) return;
			void Dialog.close(background);
			this.onhide();
		};
		background.onclick = (_) => {
			if (_.target === background) dismiss();
		};
		background.tabIndex = 0;
		background.focus();
		background.onkeydown = (e) => {
			if (e.key === "Escape") dismiss();
		};
		return center;
	}
	/** Resolves once the dialog is off the page, or at once if it was closing already. */
	async hide() {
		const background = this.background.deref();
		if (background) await Dialog.close(background);
	}
}
class InstancePicker implements OptionsElement<InstanceInfo | null> {
	/** Typing debounce before validating a newly typed instance URL (overridable in tests;
	 * production code does not mutate this). */
	static debounceMs = 500;
	value: InstanceInfo | null = null;
	owner: Options | Form;
	verify = document.createElement("p");
	/** The checked server's host and, off the instance list, a warning. The card places it in
	 * plain view, above its fields: the input itself may sit in a collapsed section. */
	readonly server = new ServerLine();
	onchange = (_: InstanceInfo) => {};
	instance?: string;
	validation = 0;
	watchForChange(func: (arg1: InstanceInfo) => void) {
		this.onchange = func;
	}
	constructor(
		owner: Options | Form,
		onchange?: InstancePicker["onchange"],
		button?: HTMLButtonElement,
		instance?: string,
	) {
		this.owner = owner;
		this.instance = instance;
		if (onchange) {
			this.onchange = onchange;
		}
		this.button = button;
	}
	generateHTML(): HTMLElement {
		const div = document.createElement("div");
		const span = document.createElement("span");
		span.textContent = I18n.htmlPages.instanceField();
		div.append(span);

		const verify = this.verify;
		verify.classList.add("verify");
		div.append(verify);
		this.div = div;

		const input = this.input;
		const queryInstance = new URLSearchParams(window.location.search).get("instance");
		// A link's ?instance= only fills the field: it stays editable, and the server line names
		// whatever it resolves to.
		input.value = this.instance || queryInstance || getDefaultInstanceUrl() || "";
		// The browser's own search-history autofill duplicates the list with every pasted
		// origin variant; the rows below are the only suggestions.
		input.autocomplete = "off";
		input.type = "search";
		input.setAttribute("list", "instances");
		div.append(input);
		const suggest = document.createElement("div");
		suggest.classList.add("instancesuggest");
		div.append(suggest);
		let cur = 0;
		input.oninput = async () => {
			// An edit back to the value just checked leaves the check alone.
			if (input.value === this.checkedValue) return;
			// The edit voids the last check NOW: through the debounce an Enter would otherwise
			// submit on the previous value's "ok" (and a check still in flight must not land).
			this.checkedValue = undefined;
			++this.validation;
			this.validationState = "pending";
			// The line named the server the old value resolved to.
			this.server.show(undefined, null);
			if (this.button) this.button.disabled = true;
			const thiscur = ++cur;
			await new Promise((res) => setTimeout(res, InstancePicker.debounceMs));
			if (thiscur === cur) {
				this.validate();
			}
		};

		InstancePicker.picker = this;
		InstancePicker.genDataList();

		return div;
	}
	button?: HTMLButtonElement;
	input = document.createElement("input");
	div?: HTMLElement;
	/** Whether the CURRENT input value has passed an instance check. Submission is gated on
	 * this: an unvalidated origin used to log straight into a dead endpoint and hang. */
	validationState: "pending" | "invalid" | "ok" = "pending";
	/** The input value the latest check ran on (undefined once an edit voids it). */
	checkedValue?: string;
	async validate() {
		this.checkedValue = this.input.value;
		const validation = ++this.validation;
		const isLatest = () => validation === this.validation;
		if (this.button) this.button.disabled = true;
		this.validationState = "pending";
		this.verify.textContent = I18n.login.checking();
		this.server.show(undefined, null);
		const urls = await checkInstance(this.input.value);
		// Checks can finish out of order. Only the latest may update the button, be stored or be
		// applied, or a login could go to (or be saved against) an instance the user didn't pick.
		if (!isLatest()) return;
		if (!urls) {
			this.validationState = "invalid";
			// From a loopback page (localhost:8080 on the Deck), a non-local origin's
			// certificate can never match — the failure is silent in JS, but the condition is
			// computable, and "invalid" alone sent the user round in circles.
			const pageLocal = ["localhost", "127.0.0.1", "[::1]"].includes(window.location.hostname);
			let targetLocal = false;
			if (URL.canParse(this.input.value)) {
				targetLocal = ["localhost", "127.0.0.1", "[::1]"].includes(
					new URL(this.input.value).hostname,
				);
			}
			this.verify.textContent =
				pageLocal && !targetLocal ? I18n.login.certHint(this.input.value) : I18n.login.invalid();
			return;
		}
		this.validationState = "ok";
		this.verify.textContent = I18n.login.allGood();
		if (this.button) this.button.disabled = false;
		trySetItem("instanceinfo", JSON.stringify(urls));
		this.server.show(urls.value, urls);
		this.onchange(urls);
		setTimeout(() => {
			if (isLatest()) this.verify.textContent = "";
		}, 3000);
	}
	giveButton(button: HTMLButtonElement | undefined) {
		this.button = button;
		if (this.input.value) {
			this.validate();
		} else if (button) {
			button.disabled = true;
		}
	}
	static picker?: InstancePicker;
	static genDataList() {
		let datalist = document.getElementById("instances");
		if (!datalist) {
			datalist = document.createElement("datalist");
			datalist.setAttribute("id", "instances");
			document.body.append(datalist);
		}

		const json = getInstances();

		if (!isInstanceListLoaded()) {
			instancefetch.then(this.genDataList.bind(this));
			return;
		}

		const getInstanceUrl = (instance: ReturnType<typeof getInstances>[number]) =>
			instance.url || instance.urls?.wellknown;
		const picker = this.picker;
		const value =
			picker?.instance ||
			new URLSearchParams(window.location.search).get("instance") ||
			getDefaultInstanceUrl();
		if (picker && value) {
			picker.input.value = value;
			if (picker.button) {
				picker.validate();
			}
		}

		const suggest = picker?.div?.querySelector(".instancesuggest");
		suggest?.replaceChildren();
		for (const instance of json) {
			if (instance.display === false) {
				continue;
			}
			const url = getInstanceUrl(instance);
			// An offline instance is no pick (the default-instance choice skips it too).
			if (suggest && url && instance.online !== false) {
				// Native datalists are inconsistent (the arrow does nothing until the list is
				// loaded, and some platforms hide it entirely): render the same entries as
				// plain rows. mousedown, because click lands after the input loses focus.
				const row = document.createElement("div");
				row.textContent = instance.name + " — " + url;
				row.onmousedown = (e) => {
					e.preventDefault();
					if (!picker) return;
					picker.input.value = url;
					picker.input.dispatchEvent(new Event("input"));
				};
				suggest.append(row);
			}
		}

		if (datalist.childElementCount !== 0) {
			return;
		}

		for (const instance of json) {
			if (instance.display === false) {
				continue;
			}
			const option = document.createElement("option");
			option.disabled = instance.online === false;
			const url = getInstanceUrl(instance);
			option.value = url || "";
			if (!url) option.disabled = true;
			if (instance.description) {
				option.label = instance.description;
			} else {
				option.label = instance.name;
			}
			datalist.append(option);
		}
	}
	submit() {}
}
setTimeout(InstancePicker.genDataList.bind(InstancePicker), 0);
export {Dialog};
class Options implements OptionsElement<void> {
	name: string;
	haschanged = false;
	private saveBar?: HTMLElement;
	options: OptionsElement<any>[];
	readonly owner: Buttons | Options | Form | Float;
	readonly ltr: boolean;
	value!: void;
	readonly html: WeakMap<OptionsElement<any>, WeakRef<HTMLDivElement>> = new WeakMap();
	readonly noSubmit: boolean = false;
	/** Held strongly because a WeakRef alone lets GC take the placeholder at any moment (and a
	 * sub-menu opened then threw; TASK-99); also where an Options renders after its page is gone. */
	private readonly detached = document.createElement("div");
	container: WeakRef<HTMLDivElement> = new WeakRef(this.detached);
	private liveContainer(): HTMLDivElement {
		return this.container.deref() ?? this.detached;
	}
	readonly vsmaller: boolean;
	private readonly renderListeners: Array<() => void> = [];
	private readonly containerClasses: Set<string> = new Set();
	/** Applies `classes` to this Options' container now and on every subsequent `generateHTML()`. */
	addContainerClass(...classes: string[]) {
		if (!classes.length) return;
		this.liveContainer().classList.add(...classes);
		for (const cls of classes) this.containerClasses.add(cls);
	}
	/** Fires on every `generateHTML()` call (not once) before the returned element is attached to the DOM. */
	addRenderListener(fn: () => void) {
		this.renderListeners.push(fn);
	}
	constructor(
		name: string,
		owner: Buttons | Options | Form | Float,
		{ltr = false, noSubmit = false, vsmaller = false} = {},
	) {
		this.name = name;
		this.options = [];
		this.owner = owner;
		this.ltr = ltr;
		this.noSubmit = noSubmit;
		this.vsmaller = vsmaller;
	}
	removeAll() {
		this.returnFromSub();
		while (this.options.length) {
			this.options.pop();
		}
		this.liveContainer().innerHTML = "";
	}
	watchForChange() {}
	addOptions(name: string, {ltr = false, noSubmit = false, vsmaller = false} = {}) {
		const options = new Options(name, this, {ltr, noSubmit, vsmaller});
		this.options.push(options);
		this.generate(options);
		return options;
	}
	addButtons(name: string, {top = false, titles = true} = {}) {
		const buttons = new Buttons(name, {top, titles});
		this.options.push(buttons);
		this.generate(buttons);
		return buttons;
	}
	subOptions: Options | Form | undefined;
	genTop() {
		if (this.isTop()) {
			this.generateContainer();
		} else if (this.owner instanceof Options) {
			this.owner.genTop();
		} else {
			(this.owner as Form).owner.genTop();
		}
	}
	addSubOptions(name: string, {ltr = false, noSubmit = false, vsmaller = false} = {}) {
		const options = new Options(name, this, {ltr, noSubmit, vsmaller});
		this.subOptions = options;
		this.genTop();
		return options;
	}
	addSubForm(
		name: string,
		onSubmit: (arg1: object, sent: object) => void,
		{
			ltr = false,
			submitText = I18n.submit(),
			fetchURL = "",
			api = "",
			headers = {},
			method = "POST",
			traditionalSubmit = false,
			vsmaller = false,
			tfaCheck = true,
			mfaRetry = undefined as MfaRetry | undefined,
			onlyChanged = false,
		} = {},
	) {
		const options = new Form(name, this, onSubmit, {
			ltr,
			submitText,
			fetchURL,
			api,
			headers,
			method,
			traditionalSubmit,
			vsmaller,
			tfaCheck,
			mfaRetry,
			onlyChanged,
		});
		this.subOptions = options;
		this.genTop();
		return options;
	}
	addEmojiInput(
		label: string,
		onSubmit: (str: Emoji | null | undefined) => void,
		localuser: Localuser,
		{initEmoji = undefined, clear = false, guild = true, immediate = false} = {} as {
			initEmoji?: Emoji;
			clear?: boolean;
			guild?: boolean;
			immediate?: boolean;
		},
	) {
		const emoji = new EmojiInput(label, onSubmit, this, localuser, {
			initEmoji: initEmoji,
			clear,
			guild,
			immediate,
		});
		this.options.push(emoji);
		this.generate(emoji);
		return emoji;
	}
	addInstancePicker(
		onchange?: InstancePicker["onchange"],
		{button, instance}: {button?: HTMLButtonElement; instance?: string} = {},
	) {
		const instancePicker = new InstancePicker(this, onchange, button, instance);
		this.options.push(instancePicker);
		this.generate(instancePicker);
		return instancePicker;
	}
	returnFromSub() {
		this.subOptions = undefined;
		this.genTop();
	}
	addSelect(
		label: string,
		onSubmit: (str: number) => void,
		selections: readonly string[],
		{
			defaultIndex = 0,
			radio = false,
			groups,
		}: {
			defaultIndex?: number;
			radio?: boolean;
			groups?: readonly {label: string; count: number}[];
		} = {},
	) {
		const select = new SelectInput(label, onSubmit, selections, this, {
			defaultIndex,
			radio,
			groups,
		});
		this.options.push(select);
		this.generate(select);
		return select;
	}
	addAsyncMultiSelect(
		label: string,
		onSubmit: (str: string[]) => void,
		selections: AsyncMultiSelect["searchFunc"],
		{defaultValues = [] as searchRes[]} = {},
	) {
		const select = new AsyncMultiSelect(label, onSubmit, selections, this, {
			defaultValues,
		});
		this.options.push(select);
		this.generate(select);
		return select;
	}
	addImageInput(
		label: string,
		onSubmit: (files: FileList | null) => void,
		{clear = false, initImg = "", width = -1, objectFit = ""} = {},
	) {
		const FI = new ImageInput(label, onSubmit, this, {clear, initImg, width, objectFit});
		this.options.push(FI);
		this.generate(FI);
		return FI;
	}
	addFileInput(label: string, onSubmit: (files: FileList | null) => void, {clear = false} = {}) {
		const FI = new FileInput(label, onSubmit, this, {clear});
		this.options.push(FI);
		this.generate(FI);
		return FI;
	}
	addDateInput(
		label: string,
		onSubmit: (str: string | undefined) => void,
		{initText = "" as string | Date} = {},
	) {
		const textInput = new DateInput(label, onSubmit, this, {
			initText,
		});
		this.options.push(textInput);
		this.generate(textInput);
		return textInput;
	}
	addTextInput(
		label: string,
		onSubmit: (str: string) => void,
		{initText = "", password = false, spaceReplace = " "} = {},
	) {
		const textInput = new TextInput(label, onSubmit, this, {
			initText,
			password,
			spaceReplace,
		});
		this.options.push(textInput);
		this.generate(textInput);
		return textInput;
	}
	addColorInput(
		label: string,
		onSubmit: (str: string) => void,
		options: {
			initColor?: string;
			resetColor?: string;
			resetLabel?: string;
			resetAriaLabel?: string;
		} = {},
	) {
		const colorInput = new ColorInput(label, onSubmit, this, options);
		this.options.push(colorInput);
		this.generate(colorInput);
		return colorInput;
	}
	addMDInput(label: string, onSubmit: (str: string) => void, {initText = ""} = {}) {
		const mdInput = new MDInput(label, onSubmit, this, {initText});
		this.options.push(mdInput);
		this.generate(mdInput);
		return mdInput;
	}
	addHTMLArea(html: (() => HTMLElement) | HTMLElement, submit: () => void = () => {}) {
		const htmlarea = new HtmlArea(html, submit);
		this.options.push(htmlarea);
		this.generate(htmlarea);
		return htmlarea;
	}
	addButtonInput(label: string, textContent: string, onSubmit: () => void) {
		const button = new ButtonInput(label, textContent, onSubmit, this);
		this.options.push(button);
		this.generate(button);
		return button;
	}
	addCheckboxInput(
		label: string,
		onSubmit: (str: boolean) => void,
		{initState = false, disabled = false} = {},
	) {
		const box = new CheckboxInput(label, onSubmit, this, {initState, disabled});
		this.options.push(box);
		this.generate(box);
		return box;
	}
	addText(str: string) {
		const text = new SettingsText(str);
		this.options.push(text);
		this.generate(text);
		return text;
	}
	addMDText(str: MarkDown) {
		const text = new SettingsMDText(str);
		this.options.push(text);
		this.generate(text);
		return text;
	}
	addHR() {
		const rule = new HorizontalRule();
		this.options.push(rule);
		this.generate(rule);
		return rule;
	}
	addTitle(str: string) {
		const text = new SettingsTitle(str);
		this.options.push(text);
		this.generate(text);
		return text;
	}
	addForm(
		name: string,
		onSubmit: (arg1: object, sent: object) => void,
		{
			ltr = false,
			submitText = I18n.submit(),
			fetchURL = "",
			api = "",
			headers = {},
			method = "POST",
			traditionalSubmit = false,
			vsmaller = false,
			mfaRetry = undefined as MfaRetry | undefined,
			onlyChanged = false,
		} = {},
	) {
		const options = new Form(name, this, onSubmit, {
			ltr,
			submitText,
			fetchURL,
			api,
			headers,
			method,
			traditionalSubmit,
			vsmaller,
			mfaRetry,
			onlyChanged,
		});
		this.options.push(options);
		this.generate(options);
		return options;
	}
	generate(elm: OptionsElement<any>) {
		const div = document.createElement("div");
		if (!(elm instanceof Options)) {
			div.classList.add("optionElement");
		}
		const html = elm.generateHTML();
		div.append(html);
		this.html.set(elm, new WeakRef(div));
		this.liveContainer().append(div);
	}
	deleteElm(opt: OptionsElement<any>) {
		const html = this.html.get(opt)?.deref();
		this.options = this.options.filter((_) => _ !== opt);
		if (!html) return;
		html.remove();
		this.html.delete(opt);
	}
	title: WeakRef<HTMLElement> = new WeakRef(document.createElement("h2"));
	headerActions: HTMLElement[] = [];
	generateHTML(): HTMLElement {
		const div = document.createElement("div");
		div.classList.add("flexttb", "titlediv");
		if (this.vsmaller) div.classList.add("vsmaller");
		if (this.owner instanceof Options) {
			div.classList.add("optionElement");
		}
		const title = document.createElement("h2");
		title.textContent = this.name;
		if (this.name !== "") {
			title.classList.add("settingstitle");
			if (this.headerActions.length) {
				const headerRow = document.createElement("div");
				headerRow.classList.add("settingsHeaderRow");
				title.classList.add("settingsHeaderTitle");
				headerRow.append(title);
				const actions = document.createElement("div");
				actions.classList.add("settingsHeaderActions");
				actions.append(...this.headerActions);
				headerRow.append(actions);
				div.append(headerRow);
			} else {
				div.append(title);
			}
		} else {
			div.append(title);
		}
		this.title = new WeakRef(title);
		const container = document.createElement("div");
		this.container = new WeakRef(container);
		container.classList.add(
			this.ltr ? "flexltr" : "flexttb",
			"flexspace",
			...this.containerClasses,
		);
		this.generateContainer();
		div.append(container);
		for (const listener of this.renderListeners) listener();
		return div;
	}

	generateName(): (HTMLElement | string)[] {
		const build: (HTMLElement | string)[] = [];
		if (this.subOptions) {
			if (this.name !== "") {
				const name = document.createElement("span");
				name.innerText = this.name;
				name.classList.add("clickable");
				name.onclick = () => {
					this.returnFromSub();
				};
				build.push(name);
				build.push(" > ");
			}
			if (this.subOptions instanceof Options) {
				build.push(...this.subOptions.generateName());
			} else {
				build.push(...this.subOptions.options.generateName());
			}
		} else {
			const name = document.createElement("span");
			name.innerText = this.name;
			build.push(name);
		}
		return build;
	}
	isTop() {
		return (
			(this.owner instanceof Options && this.owner.subOptions !== this) ||
			(this.owner instanceof Form && this.owner.owner.subOptions !== this.owner) ||
			this.owner instanceof Settings ||
			this.owner instanceof Buttons ||
			this.owner instanceof Float
		);
	}
	generateContainer() {
		const container = this.liveContainer();
		container.innerHTML = "";
		const title = this.title.deref();
		if (title) title.innerHTML = "";

		if (this.isTop()) {
			if (title) {
				const elms = this.generateName();
				title.append(...elms);
			}
		}
		if (!this.subOptions) {
			for (const thing of this.options) {
				this.generate(thing);
			}
		} else {
			container.append(this.subOptions.generateHTML());
		}
		if (title && title.innerText !== "") {
			title.classList.add("settingstitle");
		} else if (title) {
			title.classList.remove("settingstitle");
		}
		if (this.owner instanceof Form && this.owner.button) {
			const button = this.owner.button.deref();
			if (button) {
				button.hidden = false;
			}
		}
	}
	changed() {
		if (this.noSubmit) {
			return;
		}
		if (this.owner instanceof Options || this.owner instanceof Form) {
			this.owner.changed();
			return;
		}
		// Switching tabs removes the bar without saving; the next edit shows it again.
		if (!this.haschanged || !this.saveBar?.isConnected) {
			const div = document.createElement("div");
			this.saveBar = div;
			div.classList.add("flexltr", "savediv");
			const span = document.createElement("span");
			div.append(span);
			span.textContent = I18n.settings.unsaved();
			const button = document.createElement("button");
			button.textContent = I18n.settings.save();
			div.append(button);
			this.haschanged = true;
			this.owner.changed(div);

			button.onclick = (_) => {
				if (this.owner instanceof Buttons) {
					this.owner.save();
				}
				div.remove();
				this.submit();
			};
		}
	}
	/** Takes the unsaved-changes bar away, for edits that are gone rather than saved. */
	dropSaveBar() {
		this.haschanged = false;
		this.saveBar?.remove();
	}
	afterSubmit = () => {};
	submit() {
		this.haschanged = false;
		if (this.subOptions) {
			this.subOptions.submit();
			return;
		}

		for (const thing of this.options) {
			thing.submit();
		}
		this.afterSubmit();
	}
}
class Captcha implements OptionsElement<string> {
	owner: Form;
	value: string = "";
	constructor(owner: Form) {
		this.owner = owner;
	}
	div?: HTMLElement;
	generateHTML(): HTMLElement {
		const div = document.createElement("div");
		this.div = div;
		return div;
	}
	submit() {}
	onchange = (_: string) => {};
	watchForChange(func: (arg1: string) => void) {
		this.onchange = func;
	}
	static hcaptcha?: HTMLDivElement;
	/** The widget's answer once solved, or undefined once `cancelled` says so first. `wake` ends
	 * a poll's sleep early, so an abort is seen at once rather than up to 100 ms later. */
	static async waitForCaptcha(
		ctype: "hcaptcha",
		cancelled: () => boolean,
		wake?: AbortSignal,
	): Promise<string | undefined> {
		switch (ctype) {
			case "hcaptcha":
				if (!this.hcaptcha) throw Error("no captcha found");
				const hcaptcha = this.hcaptcha;
				//@ts-expect-error
				while (!hcaptcha.children[1].children.length || !hcaptcha.children[1].children[1].value) {
					if (cancelled()) return undefined;
					await new Promise<void>((res) => {
						const done = () => {
							clearTimeout(timer);
							wake?.removeEventListener("abort", done);
							res();
						};
						const timer = setTimeout(done, 100);
						wake?.addEventListener("abort", done, {once: true});
					});
				}
				// Solved during the last sleep, or before this wait began: still not this form's
				// answer once it is cancelled.
				if (cancelled()) return undefined;
				//@ts-expect-error
				return hcaptcha.children[1].children[1].value;
		}
	}
	async makeCaptcha(
		{
			captcha_sitekey,
			captcha_service,
		}: {
			captcha_sitekey: string;
			captcha_service: "hcaptcha";
		},
		cancelled?: AbortSignal,
	): Promise<string | undefined> {
		const div = this.div;
		if (!div) throw new Error("Div doesn't exist yet to give catpcha");
		// A form that has left the page or is leaving it (its dialog closed or closing, login
		// switched to register) can't be solved any more: that is a dismissal too. So is a
		// later form's captcha taking the one shared widget out of this form's div: its answer
		// is that form's.
		const leaving = () => !div.isConnected || div.closest(".removeElm") !== null;
		const gone = () =>
			cancelled?.aborted === true ||
			leaving() ||
			(Captcha.hcaptcha !== undefined && !div.contains(Captcha.hcaptcha));
		// Checked before adopting the widget: a form already gone must not take it from a live one.
		if (cancelled?.aborted === true || leaving()) return undefined;
		// `gone` already checks `cancelled?.aborted`; passing `cancelled` as `wake` only
		// interrupts waitForCaptcha's 100 ms poll sleep early.
		switch (captcha_service) {
			case "hcaptcha":
				if (Captcha.hcaptcha) {
					div.append(Captcha.hcaptcha);
					Captcha.hcaptcha.setAttribute("data-sitekey", captcha_sitekey);
					const hc = (globalThis as typeof globalThis & {hcaptcha?: {reset?: () => void}}).hcaptcha;
					hc?.reset?.();
					return Captcha.waitForCaptcha(captcha_service, gone, cancelled);
				} else {
					const capt = document.createElement("div");
					const capty = document.createElement("div");
					capty.classList.add("h-captcha");

					capty.setAttribute("data-sitekey", captcha_sitekey);
					const script = document.createElement("script");
					script.src = "https://js.hcaptcha.com/1/api.js";
					capt.append(script);
					capt.append(capty);
					Captcha.hcaptcha = capt;
					div.append(capt);
					return Captcha.waitForCaptcha(captcha_service, gone, cancelled);
				}
		}
	}
	/** A captcha in a dialog of its own, for a form without one inline. `cancelled` (a re-submit
	 * of that form) closes it as a dismissal does. */
	static async makeCaptcha(
		json: {
			captcha_sitekey: string;
			captcha_service: "hcaptcha";
		},
		cancelled?: AbortSignal,
	): Promise<string | undefined> {
		const float = new Dialog("", {noSubmit: true});
		float.options.addTitle(I18n.form.captcha());
		const cap = float.options.addForm("", () => {}, {traditionalSubmit: true}).addCaptcha();
		// Dismissed (Escape, or a tap outside): the wait ends, and the form gives up this send.
		const dismissed = new AbortController();
		float.onhide = () => dismissed.abort();
		if (cancelled?.aborted) return undefined;
		const onCancel = () => dismissed.abort();
		cancelled?.addEventListener("abort", onCancel, {once: true});
		float.show().parentElement!.classList.add("aboveOverlay");
		try {
			return await cap.makeCaptcha(json, dismissed.signal);
		} finally {
			cancelled?.removeEventListener("abort", onCancel);
			float.hide();
		}
	}
}
class FormError extends Error {
	elem: OptionsElement<any>;
	message: string;
	constructor(elem: OptionsElement<any>, message: string) {
		super(message);
		this.message = message;
		this.elem = elem;
	}
}
/** Closes a second-factor prompt once `cancelled` fires (its form was submitted again), the
 * same as a dismissal: its onhide answers "no second factor". A code already sent from it
 * (`codeForm`'s submit still out) answers first: its answer may have started a session (a
 * cookie one included), which must be stored rather than orphaned. Returns a cleanup that
 * detaches the abort listener once the prompt settles normally or is dismissed. */
function closeWhenCancelled(
	prompt: Dialog,
	codeForm: Form,
	cancelled: AbortSignal | undefined,
): () => void {
	if (!cancelled) return () => {};
	const close = async () => {
		prompt.hide();
		codeForm.close();
		await codeForm.idle();
		prompt.onhide();
	};
	if (cancelled.aborted) {
		close();
		return () => {};
	}
	cancelled.addEventListener("abort", close, {once: true});
	return () => cancelled.removeEventListener("abort", close);
}
function promptLoginCode(
	json: any,
	api: string,
	title: string,
	hint?: string,
	extraHeaders?: Record<string, string>,
	cancelled?: AbortSignal,
): Promise<false | any> {
	if (cancelled?.aborted) return Promise.resolve(false);
	return new Promise<false | any>((resolution) => {
		let detach = () => {};
		const settle = (value: false | any) => {
			detach();
			resolution(value);
		};
		const better = new Dialog("");
		const form = better.options.addForm(
			"",
			(res: any) => {
				settle(res);
				better.hide();
			},
			{
				fetchURL: api + "/auth/mfa/totp",
				api: api,
				method: "POST",
				headers: {
					"Content-Type": "application/json",
					...extraHeaders,
				},
			},
		);
		form.addTitle(title);
		// This dialog covers the card that named the server: say again where the code goes.
		const server = new ServerLine();
		server.showApi(api);
		form.addHTMLArea(server.elm);
		if (hint) {
			form.addText(hint);
		}
		form.addPreprocessor((e: any) => {
			if (typeof e.code === "string") {
				e.code = e.code.replace(/[\s-]+/g, "").toLowerCase();
			}
			e.ticket = json.ticket;
		});
		const ti = form.addTextInput("", "code");
		form.onErrorBody = (res) => {
			if (typeof res.message === "string") throw new FormError(ti, res.message);
		};
		// Dismissed (outside tap, Escape): no second factor.
		better.onhide = () => settle(false);
		better.show().parentElement!.classList.add("aboveOverlay");
		detach = closeWhenCancelled(better, form, cancelled);
	});
}
/** What can finish a login whose key prompt didn't, by what the login's answer says; null is
 * nothing. A missing flag counts as false: older servers send neither, or only `backup`. */
function keyFallback(json: {totp?: unknown; backup?: unknown}) {
	const totp = json.totp === true;
	const backup = json.backup === true;
	if (totp && backup) {
		return {
			title: I18n.backupCodes.keyPromptEitherTitle(),
			hint: I18n.backupCodes.keyPromptEitherHint(),
			retry: I18n.backupCodes.retryLoginCode(),
		};
	}
	if (totp) {
		return {
			title: I18n.backupCodes.keyPromptTotpTitle(),
			hint: I18n.backupCodes.keyPromptTotpHint(),
			retry: I18n.backupCodes.retryLoginCode(),
		};
	}
	if (backup) {
		return {
			title: I18n.backupCodes.keyPromptTitle(),
			hint: I18n.backupCodes.keyPromptHint(),
			retry: I18n.backupCodes.retryLogin(),
		};
	}
	return null;
}
type WebauthnAssertion = {
	rawId: ArrayBuffer;
	response: {
		[key: string]: ArrayBuffer;
	};
};
type WebauthnAssertionPayload = {
	rawId: string;
	response: Record<string, string>;
};
type WebauthnCeremonyResult =
	| {kind: "ok"; assertion: WebauthnAssertionPayload}
	| {kind: "cancelled"}
	| {kind: "bad_challenge"; error: unknown}
	| {kind: "unavailable"; error: unknown};

function toBase64(buf: ArrayBuffer): string {
	return btoa(String.fromCharCode(...new Uint8Array(buf)));
}

/** Shared WebAuthn assertion ceremony for login 2FA (`handle2fa`) and step-up MFA (`handleMfa`):
 * parses and base64url-normalizes the server challenge, prompts the authenticator with `cancelled`
 * wired to abort, and encodes the signed assertion for POSTing back. */
async function runWebauthnAssertion(
	rawChallenge: unknown,
	cancelled?: AbortSignal,
): Promise<WebauthnCeremonyResult> {
	if (cancelled?.aborted) return {kind: "cancelled"};
	let options: PublicKeyCredentialRequestOptions;
	try {
		if (typeof rawChallenge !== "string") {
			throw new TypeError("WebAuthn challenge is not a string");
		}
		const parsed = JSON.parse(rawChallenge);
		const challenge = parsed?.publicKey as PublicKeyCredentialRequestOptionsJSON | undefined;
		if (!challenge || typeof challenge !== "object" || typeof challenge.challenge !== "string") {
			throw new TypeError("WebAuthn challenge missing publicKey.challenge");
		}
		challenge.challenge = challenge.challenge
			.split("=")[0]
			.replaceAll("+", "-")
			.replaceAll("/", "_");
		if (challenge.allowCredentials !== undefined) {
			if (!Array.isArray(challenge.allowCredentials)) {
				throw new TypeError("WebAuthn challenge allowCredentials is not an array");
			}
			for (const cred of challenge.allowCredentials) {
				if (!cred || typeof cred.id !== "string") {
					throw new TypeError("WebAuthn challenge allowCredentials entry missing string id");
				}
				cred.id = cred.id.split("=")[0].replaceAll("+", "-").replaceAll("/", "_");
			}
		}
		if (typeof globalThis.PublicKeyCredential?.parseRequestOptionsFromJSON !== "function") {
			return {kind: "unavailable", error: new TypeError("WebAuthn API unavailable")};
		}
		options = globalThis.PublicKeyCredential.parseRequestOptionsFromJSON(challenge);
	} catch (error) {
		return {kind: "bad_challenge", error};
	}
	if (cancelled?.aborted) return {kind: "cancelled"};
	let credential: WebauthnAssertion | null;
	try {
		if (typeof globalThis.navigator?.credentials?.get !== "function") {
			return {kind: "unavailable", error: new TypeError("WebAuthn API unavailable")};
		}
		// A cancelled or timed-out key prompt rejects (NotAllowedError): no second factor.
		credential = (await globalThis.navigator.credentials
			.get({publicKey: options, signal: cancelled})
			.catch(() => null)) as unknown as WebauthnAssertion | null;
	} catch (error) {
		return {kind: "unavailable", error};
	}
	if (cancelled?.aborted || !credential) return {kind: "cancelled"};
	const keys = ["authenticatorData", "clientDataJSON", "signature"];
	const response: Record<string, string> = {};
	for (const key of keys) {
		response[key] = toBase64(credential.response[key] as ArrayBuffer);
	}
	return {
		kind: "ok",
		assertion: {
			rawId: toBase64(credential.rawId),
			response,
		},
	};
}

/** The second login step's answer, or false when it was cancelled or refused (a refusal's
 * reason goes to `onRefused`). `extraHeaders` ride both second-factor requests: the first step
 * of a login answering `mfa` sets no cookie, so its cookie opt-in must reach the second.
 * `cancelled` (a re-submit of the form) ends the step as a dismissal does while it is still
 * a prompt; a key assertion or code already sent finishes, since its answer may have started a
 * session that must be stored rather than orphaned. */
async function handle2fa(
	json: any,
	api: string,
	onRefused: (message: string) => void,
	extraHeaders?: Record<string, string>,
	cancelled?: AbortSignal,
): Promise<false | any> {
	if (json.ticket) {
		if (cancelled?.aborted) return false;
		if (json.webauthn) {
			const fallback = keyFallback(json);
			const result = await runWebauthnAssertion(json.webauthn, cancelled);
			// Superseded by a re-submit of the form: no fallback prompt, nothing sent.
			if (cancelled?.aborted) return false;
			if (result.kind !== "ok") {
				const keyUnavailable = result.kind === "bad_challenge" || result.kind === "unavailable";
				if (keyUnavailable) {
					// No key API on this origin, or a malformed challenge: same as a cancel, but say why.
					console.error(result.error);
				}
				const why = keyUnavailable ? I18n.backupCodes.keyUnavailable() : undefined;
				if (fallback) {
					const hint = why ? `${why} ${fallback.hint}` : fallback.hint;
					return promptLoginCode(json, api, fallback.title, hint, extraHeaders, cancelled);
				}
				if (why) onRefused(why);
				return false;
			}
			const resObj = await fetchRetryOnce(api + "/auth/mfa/webauthn", {
				method: "POST",
				headers: {
					"Content-Type": "application/json",
					...extraHeaders,
				},
				body: JSON.stringify({code: JSON.stringify(result.assertion), ticket: json.ticket}),
			}).catch(() => undefined);
			if (!resObj?.ok) {
				if (!cancelled?.aborted) {
					const body = await resObj?.json().catch(() => null);
					const msg =
						typeof body?.message === "string"
							? body.message
							: I18n.requestFailed(resObj ? "HTTP " + resObj.status : "offline");
					onRefused(fallback ? msg + " " + fallback.retry : msg);
				}
				return false;
			}
			let jsonRes: unknown;
			try {
				jsonRes = await resObj.json();
			} catch {
				// A 2xx body that isn't our JSON (a proxy's error page): say so instead of
				// rejecting out of the login.
				if (!cancelled?.aborted) {
					onRefused(I18n.requestFailed("HTTP " + resObj.status + ", bad body"));
				}
				return false;
			}
			// Valid JSON that isn't an object (null, a bare string or number, an array)
			// is just as unusable as unparseable text: refuse it the same way.
			if (typeof jsonRes !== "object" || jsonRes === null || Array.isArray(jsonRes)) {
				if (!cancelled?.aborted) {
					onRefused(I18n.requestFailed("HTTP " + resObj.status + ", bad body"));
				}
				return false;
			}
			return jsonRes;
		} else {
			return promptLoginCode(
				json,
				api,
				I18n["2faCode"](),
				json.backup === true ? I18n.backupCodes.loginHint() : undefined,
				extraHeaders,
				cancelled,
			);
		}
	} else {
		return false;
	}
}
/** "solved" when the answer asked for a captcha and the user solved it (send again), "dismissed"
 * when they closed it, its form left the page or `cancelled` fired (give up the send), "none"
 * when no captcha was asked for. */
async function handleCaptcha(
	json: any,
	build: any,
	cap: Captcha | undefined,
	cancelled: AbortSignal,
): Promise<"solved" | "dismissed" | "none"> {
	if (json.captcha_sitekey) {
		const token = cap
			? await cap.makeCaptcha(json, cancelled)
			: await Captcha.makeCaptcha(json, cancelled);
		if (token === undefined) return "dismissed";
		build.captcha_key = token;
		return "solved";
	}
	return "none";
}
export type MfaRetry = {
	factor: "totp" | "webauthn";
	/** cached MFA token, or null when none is fresh */
	token?: () => string | null;
	/** keep a minted token, or forget the cached one with null */
	store?: (token: string | null) => void;
};
/** `auth` with one JSON content type. Header names ignore case, so a session's `Content-type`
 * beside a `Content-Type` isn't replaced: fetch joins the values, and the server refuses that.
 * deriveHeaders keeps the account tag, so a 401 here still runs the dead-session path. */
function mfaRequestHeaders(auth: Record<string, string>): Record<string, string> {
	return deriveHeaders(auth, {json: false, extra: {"Content-Type": "application/json"}});
}
/** A fresh MFA token, or null when the step was dismissed, refused (the reason goes to
 * `onRefused`) or cancelled by `cancelled` (a re-submit of the form) while still a prompt. A
 * code or key assertion already sent finishes; the form decides what a late token is for. */
async function handleMfa(
	factor: "totp" | "webauthn",
	api: string,
	auth: Record<string, string>,
	onRefused: (message: string) => void,
	cancelled?: AbortSignal,
): Promise<string | null> {
	if (cancelled?.aborted) return null;
	const headers = mfaRequestHeaders(auth);
	if (factor === "webauthn") {
		const url = api + "/users/@me/mfa/webauthn";
		const step1Res = await fetchRetryOnce(
			url,
			{
				method: "POST",
				headers,
				body: JSON.stringify({}),
				signal: cancelled,
			},
			cancelled ? {shouldRetry: () => !cancelled.aborted} : undefined,
		).catch(() => undefined);
		if (cancelled?.aborted) return null;
		const step1Body = await step1Res?.json().catch(() => null);
		if (cancelled?.aborted) return null;
		if (
			!step1Res?.ok ||
			typeof step1Body?.ticket !== "string" ||
			typeof step1Body?.challenge !== "string"
		) {
			onRefused(
				typeof step1Body?.message === "string"
					? step1Body.message
					: I18n.requestFailed(step1Res ? "HTTP " + step1Res.status : "offline"),
			);
			return null;
		}
		const result = await runWebauthnAssertion(step1Body.challenge, cancelled);
		if (result.kind === "bad_challenge") {
			// A challenge that isn't the promised shape must refuse, not dead-end the submit
			// with an unhandled rejection.
			onRefused(I18n.requestFailed("bad challenge"));
			return null;
		}
		if (result.kind === "unavailable") {
			console.error(result.error);
			onRefused(I18n.backupCodes.keyUnavailable());
			return null;
		}
		if (result.kind !== "ok") return null;
		const step2Res = await fetchRetryOnce(url, {
			method: "POST",
			headers,
			body: JSON.stringify({ticket: step1Body.ticket, code: JSON.stringify(result.assertion)}),
		}).catch(() => undefined);
		const step2Body = await step2Res?.json().catch(() => null);
		if (!step2Res?.ok || typeof step2Body?.token !== "string" || step2Body.token === "") {
			if (!cancelled?.aborted) {
				onRefused(
					typeof step2Body?.message === "string"
						? step2Body.message
						: I18n.requestFailed(step2Res ? "HTTP " + step2Res.status : "offline"),
				);
			}
			return null;
		}
		return step2Body.token;
	}
	return new Promise<string | null>((resolution) => {
		let detach = () => {};
		const settle = (value: string | null) => {
			detach();
			resolution(value);
		};
		const better = new Dialog("");
		const form = better.options.addForm(
			"",
			(res: any) => {
				better.hide();
				if (typeof res?.token === "string" && res.token !== "") {
					settle(res.token);
				} else {
					if (!cancelled?.aborted) {
						onRefused(
							typeof res?.message === "string" ? res.message : I18n.requestFailed("bad body"),
						);
					}
					settle(null);
				}
			},
			{
				fetchURL: api + "/users/@me/mfa/totp",
				api: api,
				method: "POST",
				headers,
			},
		);
		form.addTitle(I18n["2faCode"]());
		const ti = form.addTextInput("", "code");
		form.onErrorBody = (res) => {
			if (typeof res.message === "string") throw new FormError(ti, res.message);
		};
		// Dismissed (outside tap, Escape): no second factor.
		better.onhide = () => settle(null);
		better.show().parentElement!.classList.add("aboveOverlay");
		detach = closeWhenCancelled(better, form, cancelled);
	});
}
async function promptMfa(
	retry: MfaRetry,
	api: string,
	headers: Record<string, string>,
	onRefused: (message: string) => void,
	cancelled?: AbortSignal,
): Promise<string | null> {
	const token = await handleMfa(retry.factor, api, headers, onRefused, cancelled);
	if (token !== null) retry.store?.(token);
	return token;
}
async function isMfaRequired(res: Response | undefined): Promise<boolean> {
	if (res?.status !== 400) return false;
	const body = await res
		.clone()
		.json()
		.catch(() => null);
	return body?.code === 60003;
}
export async function fetchWithMfa(
	retry: MfaRetry,
	api: string,
	headers: Record<string, string>,
	send: (mfaHeaders: Record<string, string>) => Promise<Response | undefined>,
	onRefused: (message: string) => void,
	cancelled?: AbortSignal,
): Promise<Response | undefined> {
	if (cancelled?.aborted) return undefined;
	const cached = retry.token?.() ?? null;
	const res = await send(cached !== null ? {"X-Discord-MFA-Authorization": cached} : {});
	if (cancelled?.aborted) return undefined;
	if (!(await isMfaRequired(res))) return res;
	if (cached !== null) retry.store?.(null);
	const token = await promptMfa(retry, api, headers, onRefused, cancelled);
	if (cancelled?.aborted) return undefined;
	if (token === null) return res;
	const retryRes = await send({"X-Discord-MFA-Authorization": token});
	if (await isMfaRequired(retryRes)) retry.store?.(null);
	if (cancelled?.aborted) return undefined;
	return retryRes;
}
export {FormError};
class Form implements OptionsElement<object> {
	name: string;
	readonly options: Options;
	readonly owner: Options;
	readonly ltr: boolean;
	readonly names: Map<string, OptionsElement<any>> = new Map();
	readonly required: WeakSet<OptionsElement<any>> = new WeakSet();
	readonly hiddenInputs: WeakSet<OptionsElement<any>> = new WeakSet();
	readonly submitText: string;
	private _fetchURL: string;
	get fetchURL(): string {
		return this._fetchURL;
	}
	set fetchURL(url: string) {
		this._fetchURL = url;
		this.syncBusy();
	}
	/** The instance api base the MFA/2FA endpoints ride; mutable, the login/register pages
	 * re-point it alongside fetchURL on instance change. */
	api: string;
	readonly headers = {};
	readonly method: string;
	value!: object;
	traditionalSubmit: boolean;
	values: {[key: string]: any} = {};
	tfaCheck: boolean;
	mfaRetry?: MfaRetry;
	/** For a form that edits something that exists: a save sends only the fields changed since
	 * the form opened or last saved, so it can't undo what someone else changed meanwhile, or
	 * write back a value the form couldn't show. With nothing changed it sends no request and
	 * finishes with an empty answer. Leave it off where the route requires fields. */
	readonly onlyChanged: boolean;
	/** What each field held when the form opened or last saved. */
	private readonly baseline = new Map<string, unknown>();
	constructor(
		name: string,
		owner: Options,
		onSubmit: (arg1: object, sent: object) => void,
		{
			ltr = false,
			submitText = I18n.submit(),
			fetchURL = "",
			api = "",
			headers = {},
			method = "POST",
			traditionalSubmit = false,
			vsmaller = false,
			tfaCheck = true,
			mfaRetry = undefined as MfaRetry | undefined,
			onlyChanged = false,
		} = {},
	) {
		this.traditionalSubmit = traditionalSubmit;
		this.name = name;
		this.tfaCheck = tfaCheck;
		this.mfaRetry = mfaRetry;
		this.onlyChanged = onlyChanged;
		this.method = method;
		this.submitText = submitText;
		this.options = new Options(name, this, {ltr, vsmaller});
		this.owner = owner;
		this._fetchURL = fetchURL;
		this.api = api;
		this.headers = headers;
		this.ltr = ltr;
		this.onSubmit = onSubmit;
	}
	private addField(name: string, input: OptionsElement<any>) {
		this.names.set(name, input);
		this.baseline.set(name, this.fieldValue(input));
	}
	/** What a field would send, except that a file field gives its list of files. */
	private fieldValue(input: OptionsElement<any>): unknown {
		if (input instanceof SelectInput) return this.selectMap.get(input)?.[input.value];
		if (input instanceof EmojiInput && input.value) return input.value.id || input.value.emoji;
		return input.value;
	}
	/** Whether a field differs from when the form opened or last saved. */
	hasEdits(): boolean {
		return [...this.names].some(
			([name, input]) => this.fieldValue(input) !== this.baseline.get(name),
		);
	}
	setValue(key: string, value: any) {
		//the value can't really be anything, but I don't care enough to fix this
		this.values[key] = value;
	}
	addSubOptions(name: string, {ltr = false, noSubmit = false, vsmaller = false} = {}) {
		if (this.button && this.button.deref()) {
			(this.button.deref() as HTMLElement).hidden = true;
		}
		return this.options.addSubOptions(name, {ltr, noSubmit, vsmaller});
	}
	addHTMLArea(html: (() => HTMLElement) | HTMLElement, onSubmit = () => {}) {
		return this.options.addHTMLArea(html, onSubmit);
	}
	private captcha?: Captcha;
	addCaptcha() {
		if (this.captcha) throw new Error("only one captcha is allowed per form");
		const cap = new Captcha(this);
		this.options.options.push(cap);
		this.options.generate(cap);
		this.captcha = cap;
		return cap;
	}
	addSubForm(
		name: string,
		onSubmit: (arg1: object, sent: object) => void,
		{
			ltr = false,
			submitText = I18n.submit(),
			fetchURL = "",
			api = "",
			headers = {},
			method = "POST",
			traditionalSubmit = false,
			vsmaller = false,
			mfaRetry = undefined as MfaRetry | undefined,
			onlyChanged = false,
		} = {},
	) {
		if (this.button && this.button.deref()) {
			(this.button.deref() as HTMLElement).hidden = true;
		}
		return this.options.addSubForm(name, onSubmit, {
			ltr,
			submitText,
			fetchURL,
			api,
			headers,
			method,
			traditionalSubmit,
			vsmaller,
			mfaRetry,
			onlyChanged,
		});
	}
	generateContainer() {
		this.options.generateContainer();
		if (this.options.isTop() && this.button && this.button.deref()) {
			(this.button.deref() as HTMLElement).hidden = false;
		}
	}
	selectMap = new WeakMap<SelectInput, readonly (number | string | null | undefined)[]>();
	addSelect(
		label: string,
		formName: string,
		selections: string[],
		{defaultIndex = 0, required = false, radio = false} = {},
		correct: readonly (string | number | null | undefined)[] = selections,
	) {
		const select = this.options.addSelect(label, (_) => {}, selections, {
			defaultIndex,
			radio,
		});
		this.selectMap.set(select, correct);
		this.addField(formName, select);
		if (required) {
			this.required.add(select);
		}
		return select;
	}
	readonly fileOptions: Map<FileInput, {files: "one" | "multi"}> = new Map();
	addFileInput(
		label: string,
		formName: string,
		{required = false, files = "one", clear = false} = {},
	) {
		const FI = this.options.addFileInput(label, (_) => {}, {clear});
		if (files !== "one" && files !== "multi") throw new Error("files should equal one or multi");
		this.fileOptions.set(FI, {files});
		this.addField(formName, FI);
		if (required) {
			this.required.add(FI);
		}
		return FI;
	}
	addImageInput(
		label: string,
		formName: string,
		{required = false, files = "one", clear = false, initImg = "", width = -1, objectFit = ""} = {},
	) {
		const FI = this.options.addImageInput(label, (_) => {}, {clear, initImg, width, objectFit});
		if (files !== "one" && files !== "multi") throw new Error("files should equal one or multi");
		this.fileOptions.set(FI, {files});
		this.addField(formName, FI);
		if (required) {
			this.required.add(FI);
		}
		return FI;
	}
	addEmojiInput(
		label: string,
		formName: string,
		localuser: Localuser,
		{initEmoji = undefined, required = false, clear = false, guild = true} = {} as {
			initEmoji?: Emoji;
			required: boolean;
			clear?: boolean;
			guild?: boolean;
		},
	) {
		const emoji = this.options.addEmojiInput(label, () => {}, localuser, {
			initEmoji: initEmoji,
			clear,
			guild,
		});
		if (required) {
			this.required.add(emoji);
		}
		this.addField(formName, emoji);
		return emoji;
	}
	addDateInput(label: string, formName: string, {initText = "", required = false} = {}) {
		const dateInput = this.options.addDateInput(label, (_) => {}, {
			initText,
		});
		this.addField(formName, dateInput);
		if (required) {
			this.required.add(dateInput);
		}
		return dateInput;
	}
	setHidden(input: OptionsElement<any>, hidden: boolean) {
		if (hidden) {
			this.hiddenInputs.add(input);
		} else {
			this.hiddenInputs.delete(input);
		}
		const html = this.options.html.get(input)?.deref();
		if (html) {
			html.hidden = hidden;
		}
	}
	addTextInput(
		label: string,
		formName: string,
		{initText = "", required = false, password = false, spaceReplace = " "} = {},
	) {
		const textInput = this.options.addTextInput(label, (_) => {}, {
			initText,
			password,
			spaceReplace,
		});
		this.addField(formName, textInput);
		if (required) {
			this.required.add(textInput);
		}
		return textInput;
	}
	addColorInput(label: string, formName: string, {initColor = "", required = false} = {}) {
		const colorInput = this.options.addColorInput(label, (_) => {}, {
			initColor,
		});
		this.addField(formName, colorInput);
		if (required) {
			this.required.add(colorInput);
		}
		return colorInput;
	}

	addMDInput(label: string, formName: string, {initText = "", required = false} = {}) {
		const mdInput = this.options.addMDInput(label, (_) => {}, {initText});
		this.addField(formName, mdInput);
		if (required) {
			this.required.add(mdInput);
		}
		return mdInput;
	}
	/**
	 * This function does not integrate with the form, so be aware of that
	 *
	 */
	addButtonInput(label: string, textContent: string, onSubmit: () => void) {
		return this.options.addButtonInput(label, textContent, onSubmit);
	}
	/**
	 * This function does not integrate with the form, so be aware of that
	 *
	 */
	addOptions(name: string, {ltr = false, noSubmit = false, vsmaller = false} = {}) {
		return this.options.addOptions(name, {ltr, noSubmit, vsmaller});
	}
	addCheckboxInput(
		label: string,
		formName: string,
		{initState = false, required = false, disabled = false} = {},
	) {
		const box = this.options.addCheckboxInput(label, (_) => {}, {initState, disabled});
		this.addField(formName, box);
		if (required) {
			this.required.add(box);
		}
		return box;
	}
	addText(str: string) {
		return this.options.addText(str);
	}
	addMDText(str: MarkDown) {
		return this.options.addMDText(str);
	}
	addHR() {
		return this.options.addHR();
	}
	addTitle(str: string) {
		this.options.addTitle(str);
	}
	handleError(error: FormError) {
		this.onFormError(error);
		const elm = this.options.html.get(error.elem);
		if (elm) {
			const html = elm.deref();
			if (html) {
				this.makeError(html, error.message);
			}
		}
	}
	button!: WeakRef<HTMLButtonElement>;
	generateHTML(): HTMLElement {
		const div = document.createElement("div");
		div.append(this.options.generateHTML());
		div.classList.add("FormSettings");
		if (!this.traditionalSubmit && this.submitText) {
			const button = document.createElement("button");
			button.onclick = async (_) => {
				await this.submit();
			};
			button.textContent = this.submitText;
			div.append(button);
			if (this.options.subOptions) {
				button.hidden = true;
			}
			this.button = new WeakRef(button);
			this.syncBusy();
		}
		return div;
	}
	onSubmit:
		((arg1: object, sent: object) => void) | ((arg1: object, sent: object) => Promise<void>);
	watchForChange(func: (arg1: object) => void) {
		this.onSubmit = func;
	}
	changed() {
		if (this.traditionalSubmit) {
			this.owner.changed();
		}
	}
	preprocessor: (obj: Object, changed: Set<string>) => void = () => {};
	/** `func` sees every field, and the names of those changed since the form opened or last
	 * saved. An `onlyChanged` form then drops the fields not in `changed`, so a preprocessor that
	 * works a field out from others adds its name; keys that aren't fields always go out. */
	addPreprocessor(func: (obj: Object, changed: Set<string>) => void) {
		this.preprocessor = func;
	}
	/** Headers for one submit's requests, second-factor steps included, worked out after the
	 * preprocessor from the body it saw (login and register's cookie opt-in). A FormError it
	 * throws shows like the preprocessor's. */
	submitHeaders?: (sent: object) => Promise<Record<string, string> | undefined>;
	/** Called once a submit is over, whatever its outcome (an answer handled, a refusal, a
	 * dismissed captcha or second factor, a captcha whose form left the page, a re-submit that
	 * superseded it, no answer), with the body submitHeaders saw. */
	submitSettled?: (sent: object) => void;
	/** Cancels the captcha and second-factor prompts of this form's latest submit: a re-submit
	 * while they are open supersedes them, so the earlier submit settles instead of waiting on a
	 * prompt that would resend its stale body. */
	private prompts?: AbortController;
	/** Set by `close()` once the form has completed its one-shot job (e.g. login or register):
	 * prevents further submits from starting or sending and cancels any pending prompts. */
	private closed = false;
	/** Closes this form after completion: cancels any pending captcha or second-factor prompts
	 * and prevents further submits from starting or sending. */
	close() {
		this.closed = true;
		this.prompts?.abort();
	}
	onFormError = (_: FormError) => {};
	/** Answers an error response (non-2xx) instead of onSubmit: throw a FormError to show it on a
	 * field, or return true once handled; otherwise the server's message shows in a popup. */
	onErrorBody?: (body: any, status: number) => boolean | void;
	subbmitting = false;
	/** URLs with a request still unanswered: a second tap waits, but a form re-pointed at
	 * another URL (login after picking another instance) may send there. */
	private readonly inFlight = new Map<
		string,
		{values?: Map<string, unknown>; queued: Array<() => void>}
	>();
	/** This form's submits not yet settled. */
	private readonly running = new Set<Promise<void>>();
	private currentVisibleValues(): Map<string, unknown> {
		const values = new Map<string, unknown>();
		for (const [name, input] of this.names) {
			if (this.hiddenInputs.has(input)) continue;
			values.set(name, this.fieldValue(input));
		}
		return values;
	}
	private hasEditSinceInFlight(inFlightValues?: Map<string, unknown>): boolean {
		if (!inFlightValues) return false;
		const now = this.currentVisibleValues();
		if (now.size !== inFlightValues.size) return true;
		for (const [name, value] of now) {
			if (value !== inFlightValues.get(name)) return true;
		}
		return false;
	}
	submit(): Promise<void> {
		const run = this.submitOnce();
		this.running.add(run);
		const forget = () => void this.running.delete(run);
		run.then(forget, forget);
		return run;
	}
	/** Resolves once every submit of this form that is out has settled. */
	async idle(): Promise<void> {
		while (this.running.size) await Promise.allSettled([...this.running]);
	}
	/** Keeps the submit button's `aria-busy` state aligned with `subbmitting` and `inFlight`
	 * (covering pending `submitHeaders` waits and the HTTP request itself, while keeping the
	 * button focusable so dialogs return focus to it and `InstancePicker` keeps `disabled`).
	 * Forms with `traditionalSubmit` or empty `submitText` render no inline submit button
	 * (`traditionalSubmit` saves through the settings save bar; none use `submitHeaders`). */
	private syncBusy() {
		const button = this.button?.deref();
		if (!button) return;
		const busy = this.subbmitting || this.inFlight.has(this.fetchURL);
		if (busy) button.setAttribute("aria-busy", "true");
		else button.removeAttribute("aria-busy");
	}
	private async submitOnce() {
		if (this.options.subOptions) {
			this.options.subOptions.submit();
			return;
		}
		// Closed forms ignore further submits, including any queued edits.
		if (this.closed) return;
		const active = this.inFlight.get(this.fetchURL);
		if (active) {
			if (
				(this.method === "PATCH" || this.method === "PUT") &&
				this.hasEditSinceInFlight(active.values)
			) {
				await new Promise<void>((resolve) => {
					active.queued.push(resolve);
				});
			}
			return;
		}
		if (this.subbmitting) return;
		let ownsSubmitting = true;
		this.subbmitting = true;
		this.syncBusy();
		this.clearAllErrors();
		let sent: object | undefined;
		const prompts = new AbortController();
		try {
			const build = {};
			sent = build;
			for (const key of Object.keys(this.values)) {
				const thing = this.values[key];
				if (thing instanceof Function) {
					try {
						(build as any)[key] = thing();
					} catch (e: any) {
						if (e instanceof FormError) {
							this.handleError(e);
						}
						return;
					}
				} else {
					(build as any)[key] = thing;
				}
			}
			const promises: Promise<void>[] = [];
			const values = this.currentVisibleValues();
			const changed = new Set<string>();
			for (const [name, value] of values) {
				if (value !== this.baseline.get(name)) changed.add(name);
			}
			for (const thing of this.names.keys()) {
				if (thing === "") continue;
				const input = this.names.get(thing) as OptionsElement<any>;
				if (this.hiddenInputs.has(input)) continue;
				if (input instanceof SelectInput) {
					(build as any)[thing] = (this.selectMap.get(input) as string[])[input.value];
					continue;
				} else if (input instanceof FileInput) {
					const options = this.fileOptions.get(input);
					if (!options) {
						throw new Error(
							"FileInput without its options is in this form, this should never happen.",
						);
					}
					if (options.files === "one") {
						// A picker closed without a file leaves the field unchanged.
						if (input.value?.length === 0) continue;
						// An earlier save sent this pick, and its file may have moved since.
						if (this.onlyChanged && !changed.has(thing)) continue;
						if (input.value) {
							const reader = new FileReader();
							const promise = new Promise<void>((res, rej) => {
								reader.onload = () => {
									(build as any)[thing] = reader.result;
									res();
								};
								reader.onerror = reader.onabort = () =>
									rej(new FormError(input, I18n.settings.fileReadFailed()));
							});
							reader.readAsDataURL(input.value[0]);
							promises.push(promise);
							continue;
						}
					} else {
						console.error(options.files + " is not currently implemented");
					}
				} else if (input instanceof EmojiInput) {
					if (!input.value) {
						(build as any)[thing] = input.value;
					} else if (input.value.id) {
						(build as any)[thing] = input.value.id;
					} else if (input.value.emoji) {
						(build as any)[thing] = input.value.emoji;
					}
					continue;
				}
				(build as any)[thing] = input.value;
			}
			const unread = (await Promise.allSettled(promises)).find((r) => r.status === "rejected");
			if (unread) {
				this.handleError(unread.reason);
				return;
			}
			if (this.closed) return;
			let submitHeaders: Record<string, string> | undefined;
			try {
				this.preprocessor(build, changed);
				// A send is going out: an earlier submit still on a prompt gives up, and its
				// submitSettled releases what it held (login's cookie hold) as early as it can.
				this.prompts?.abort();
				this.prompts = prompts;
				submitHeaders = await this.submitHeaders?.(build);
			} catch (e) {
				if (this.closed || prompts.signal.aborted) return;
				if (e instanceof FormError) {
					this.handleError(e);
				} else {
					console.error(e);
					this.showPrimError(I18n.requestFailed(e instanceof Error ? e.message : String(e)));
				}
				return;
			}
			if (this.closed || prompts.signal.aborted) return;
			if (this.fetchURL !== "") {
				// Captcha and 2FA retries go to the URL this submit started with, even if the
				// form is pointed elsewhere meanwhile (login pages re-point it on instance change).
				const fetchURL = this.fetchURL;
				if (!this.api) {
					console.warn(
						"Form: fetchURL is set without api — second-factor (2FA/MFA) prompts are" +
							" skipped for this form; pass the instance api base",
					);
				}
				// The MFA verify endpoints ride the form's explicit api base, matching the
				// base the app's own calls use (info.api), not one guessed from fetchURL.
				const mfaApi = this.api;
				let mfaAttempted = false;
				// mfaRetry forms must keep fetchURL on the mfaApi instance so the cached MFA
				// token sent on the first request never leaks cross-instance.
				const initialCachedMfa = mfaApi ? (this.mfaRetry?.token?.() ?? null) : null;
				let mfaAuthHeader: Record<string, string> | undefined = initialCachedMfa
					? {"X-Discord-MFA-Authorization": initialCachedMfa}
					: undefined;
				const onSubmit = async (json: any) => {
					// Saved: from here a field put back to its old value is a change again.
					for (const [name, value] of values) this.baseline.set(name, value);
					try {
						await this.onSubmit(json, build);
					} catch (e) {
						console.error(e);
						if (e instanceof FormError) {
							this.handleError(e);
						}
						return;
					}
				};
				// Worked out for each send: solving a captcha adds its answer to `build`.
				const body = () =>
					this.onlyChanged
						? Object.fromEntries(
								Object.entries(build).filter(
									([key, value]) =>
										value !== undefined && (changed.has(key) || !this.names.has(key)),
								),
							)
						: build;
				if (this.onlyChanged && Object.keys(body()).length === 0) {
					await onSubmit({});
					return;
				}
				const queued: Array<() => void> = [];
				const doFetch = async (): Promise<boolean> => {
					let json: any;
					let status: number;
					// A second tap waits for the answer; the captcha and 2FA prompts after it don't
					// hold the guard, so closing one leaves the form sendable.
					const flightEntry = {
						values: this.method === "PATCH" || this.method === "PUT" ? values : undefined,
						queued,
					};
					this.inFlight.set(fetchURL, flightEntry);
					this.syncBusy();
					// A payload carrying a file/image data URL (avatar, banner, icon) is an upload:
					// untimed like the attachment PUTs — the 30 s budget would refuse a large
					// image on a slow uplink as "offline". The check sees top-level string fields
					// only (the current forms are flat); extend it if a form ever nests one.
					const carriesUpload = Object.values(build).some(
						(v) => typeof v === "string" && v.startsWith("data:"),
					);
					try {
						const res = await fetchRetryOnce(
							fetchURL,
							{
								method: this.method,
								body: JSON.stringify(body()),
								headers: deriveHeaders(this.headers, {
									extra: {...submitHeaders, ...mfaAuthHeader},
								}),
							},
							carriesUpload ? {timeoutMs: 0} : undefined,
						);
						status = res.status;
						const text = await res.text();
						// An empty success (204) is still a success.
						json = text === "" ? {} : JSON.parse(text);
						if (typeof json !== "object" || json === null || Array.isArray(json)) {
							throw new TypeError("expected a JSON object, got " + text.slice(0, 40));
						}
					} catch (e) {
						if (prompts.signal.aborted) return false;
						// No answer, or one that isn't a JSON object (a proxy's error page).
						console.error(e);
						this.showPrimError(I18n.requestFailed(e instanceof Error ? e.message : String(e)));
						return false;
					} finally {
						if (this.inFlight.get(fetchURL) === flightEntry) {
							this.inFlight.delete(fetchURL);
						}
						this.syncBusy();
					}
					const captcha = await handleCaptcha(json, build, this.captcha, prompts.signal);
					if (captcha === "dismissed") return false;
					if (captcha === "solved") return await doFetch();
					const onRefused = (m: string) => {
						if (!prompts.signal.aborted) this.showPrimError(m);
					};
					if (mfaApi && this.tfaCheck) {
						const tried = await handle2fa(json, mfaApi, onRefused, submitHeaders, prompts.signal);
						if (tried) {
							await onSubmit(tried);
							return true;
						}
						// A second factor cancelled or refused: the first step alone isn't a success.
						if (json.ticket) return false;
					}
					if (json.errors) {
						if (prompts.signal.aborted) return false;
						if (this.errors(json)) return false;
					}
					// An error answer is never a success: the form's own handler gets it first.
					if (status < 200 || status >= 300) {
						if (prompts.signal.aborted) return false;
						if (mfaApi && this.mfaRetry && json?.code === 60003) {
							if (mfaAttempted) {
								this.mfaRetry.store?.(null);
							} else {
								if (mfaAuthHeader) {
									// Cached token rejected (expired/stale): clear it and prompt once.
									this.mfaRetry.store?.(null);
									mfaAuthHeader = undefined;
								}
								mfaAttempted = true;
								const token = await promptMfa(
									this.mfaRetry,
									mfaApi,
									this.headers,
									onRefused,
									prompts.signal,
								);
								// Superseded by a re-submit: that one answers for the form. A token
								// minted meanwhile is kept (promptMfa stores it) for the re-submit,
								// and this submit's stale body isn't sent again.
								if (prompts.signal.aborted) return false;
								if (token === null) {
									// dismissed: fall through to the normal refusal display, form stays open
								} else {
									mfaAuthHeader = {"X-Discord-MFA-Authorization": token};
									return await doFetch();
								}
							}
						}
						try {
							if (this.onErrorBody?.(json, status)) return false;
						} catch (e) {
							if (e instanceof FormError) {
								this.handleError(e);
								return false;
							}
							console.error(e);
						}
						this.showPrimError(serverReason(json) ?? I18n.requestFailed(String(status)));
						return false;
					}
					await onSubmit(json);
					return true;
				};
				// From here the per-URL guard in doFetch takes over.
				ownsSubmitting = false;
				this.subbmitting = false;
				const succeeded = await doFetch();
				if (queued.length) {
					try {
						if (succeeded && !this.closed && !prompts.signal.aborted) {
							await this.submitOnce();
						}
					} finally {
						for (const done of queued) done();
					}
				}
			} else {
				try {
					await this.onSubmit(build, build);
				} catch (e) {
					if (e instanceof FormError) {
						this.handleError(e);
					} else {
						// Same as the URL path's failures: log it and say something — a silent
						// catch here looks exactly like a dead Submit button.
						console.error(e);
						this.showPrimError(I18n.requestFailed(e instanceof Error ? e.message : String(e)));
					}
					return;
				}
			}
		} finally {
			if (ownsSubmitting) this.subbmitting = false;
			this.syncBusy();
			if (this.prompts === prompts) this.prompts = undefined;
			if (sent) this.submitSettled?.(sent);
		}
	}
	showPrimError(error: string) {
		const pop = new PopUp(error, {goAbove: true, buttons: popUpButtonTypes.dismiss});
		pop.show();
	}
	errors(errors: {code: number; message: string; errors: unknown}) {
		if (!(errors instanceof Object)) {
			return;
		}
		for (const [path, node] of errorPaths(errors.errors)) {
			// The empty path is the whole form's; the empty name is a field that's never sent.
			if (!path) continue;
			const elm = this.names.get(path);
			const errorMessage = nodeMessages(node)[0];
			if (elm && typeof errorMessage === "string" && this.options.html.get(elm)?.deref()) {
				// Through handleError, so the form's onFormError (e.g. closing a loading dialog) runs.
				this.handleError(new FormError(elm, errorMessage));
				return true;
			}
		}
		return false;
	}
	error(formElm: string, errorMessage: string) {
		const elm = this.names.get(formElm);
		if (elm) {
			const htmlref = this.options.html.get(elm);
			if (htmlref) {
				const html = htmlref.deref();
				if (html) {
					this.makeError(html, errorMessage);
				}
			}
		} else {
			console.warn(formElm + " is not a valid form property");
		}
	}
	private static nextErrorId = 0;
	private static readonly errorClearBound = new WeakSet<HTMLElement>();
	private static readonly errorTimers = new WeakMap<HTMLElement, ReturnType<typeof setTimeout>>();
	private static errorControls(container: HTMLElement): HTMLElement[] {
		return Array.from(
			container.querySelectorAll<HTMLElement>(
				'input:not([type="checkbox" i]):not([type="radio" i]):not([type="file" i]):not([type="hidden" i]):not([type="color" i]):not([type="range" i]):not([type="button" i]):not([type="submit" i]):not([type="reset" i]):not([type="image" i]), textarea, select',
			),
		).filter((el) => {
			const owner = el.closest(".optionElement");
			return !owner || owner === container;
		});
	}
	private static describedControls(container: HTMLElement): HTMLElement[] {
		return Array.from(
			container.querySelectorAll<HTMLElement>(
				'input:not([type="hidden" i]):not([type="button" i]):not([type="submit" i]):not([type="reset" i]):not([type="image" i]), textarea, select',
			),
		).filter((el) => {
			const owner = el.closest(".optionElement");
			return !owner || owner === container;
		});
	}
	private static addDescribedBy(control: HTMLElement, id: string) {
		const existing = control.getAttribute("aria-describedby")?.trim();
		const tokens = existing ? existing.split(/\s+/) : [];
		if (!tokens.includes(id)) {
			tokens.push(id);
			control.setAttribute("aria-describedby", tokens.join(" "));
		}
	}
	private static removeDescribedBy(control: HTMLElement, id: string) {
		const existing = control.getAttribute("aria-describedby")?.trim();
		if (!existing) return;
		const tokens = existing.split(/\s+/).filter((t) => t !== id);
		if (tokens.length) control.setAttribute("aria-describedby", tokens.join(" "));
		else control.removeAttribute("aria-describedby");
	}
	private static clearContainerError(container: HTMLElement) {
		const ids: string[] = [];
		for (const el of container.querySelectorAll<HTMLElement>(
			":scope > .suberror, :scope > .suberrora",
		)) {
			const timer = Form.errorTimers.get(el);
			if (timer !== undefined) {
				clearTimeout(timer);
				Form.errorTimers.delete(el);
			}
			if (el.id) ids.push(el.id);
			el.remove();
		}
		if (ids.length) {
			for (const control of Form.describedControls(container)) {
				for (const id of ids) Form.removeDescribedBy(control, id);
			}
		}
		for (const control of Form.errorControls(container)) control.removeAttribute("aria-invalid");
	}
	private static clearOptionsErrors(opts: Options) {
		for (const child of opts.options) {
			const html = opts.html.get(child)?.deref();
			if (html) Form.clearContainerError(html);
			if (child instanceof Options) Form.clearOptionsErrors(child);
		}
	}
	clearAllErrors() {
		Form.clearOptionsErrors(this.options);
	}
	clearError(formElm: string) {
		const elm = this.names.get(formElm);
		const html = elm ? this.options.html.get(elm)?.deref() : undefined;
		if (!html) return;
		Form.clearContainerError(html);
	}
	makeError(e: HTMLDivElement, message: string) {
		let element = e.querySelector<HTMLElement>(":scope > .suberror, :scope > .suberrora");
		if (!element) {
			const div = document.createElement("div");
			div.id = "form-error-" + ++Form.nextErrorId;
			div.setAttribute("role", "alert");
			// `.suberror` is retained for existing test/e2e selector compatibility (the fade animation was removed).
			div.classList.add("suberror", "suberrora");
			e.append(div);
			element = div;
			const target = element;
			const timer = setTimeout(() => {
				Form.errorTimers.delete(target);
				if (!target.isConnected) return;
				target.scrollIntoView(false);
			}, 100);
			Form.errorTimers.set(target, timer);
		} else {
			if (!element.id) element.id = "form-error-" + ++Form.nextErrorId;
			element.setAttribute("role", "alert");
			const prevTimer = Form.errorTimers.get(element);
			if (prevTimer !== undefined) {
				clearTimeout(prevTimer);
				Form.errorTimers.delete(element);
			}
			element.classList.remove("suberror");
			const target = element;
			const timer = setTimeout(() => {
				Form.errorTimers.delete(target);
				if (!target.isConnected) return;
				target.classList.add("suberror");
				target.scrollIntoView(false);
			}, 100);
			Form.errorTimers.set(target, timer);
		}
		for (const control of Form.errorControls(e)) {
			control.setAttribute("aria-invalid", "true");
		}
		for (const control of Form.describedControls(e)) {
			Form.addDescribedBy(control, element.id);
		}
		if (!Form.errorClearBound.has(e)) {
			Form.errorClearBound.add(e);
			const onEdit = (ev: Event) => {
				if (!e.querySelector(':scope > .suberror, :scope > .suberrora, [aria-invalid="true"]')) {
					return;
				}
				const target = ev.target;
				if (!(target instanceof HTMLElement)) return;
				const owner = target.closest(".optionElement");
				if (owner && owner !== e) return;
				Form.clearContainerError(e);
			};
			e.addEventListener("input", onEdit, true);
			e.addEventListener("change", onEdit, true);
		}
		element.textContent = message;
	}
}
export const enum popUpButtonTypes {
	ok = 1,
	dismiss,
}
export class PopUp extends Dialog {
	constructor(message: string, {buttons = popUpButtonTypes.ok, goAbove = false} = {}) {
		super(message, {goAbove});
		switch (buttons) {
			case popUpButtonTypes.ok:
				this.options.addButtonInput("", I18n.ok(), () => {
					this.hide();
				});
				break;
			case popUpButtonTypes.dismiss:
				this.options.addButtonInput("", I18n.dismiss(), () => {
					this.hide();
				});
				break;
		}
	}
}
class HorizontalRule implements OptionsElement<unknown> {
	constructor() {}
	generateHTML(): HTMLElement {
		return document.createElement("hr");
	}
	watchForChange(_: (arg1: undefined) => void) {
		throw new Error("don't do this");
	}
	submit = () => {};
	value = undefined;
}
class Settings extends Buttons {
	static readonly Buttons = Buttons;
	static readonly Options = Options;
	html!: HTMLElement | null;
	hideButtons: boolean;
	onhide: () => void = () => {};
	constructor(name: string, hideButtons = false) {
		super(name);
		this.hideButtons = hideButtons;
	}
	addButton(
		name: string,
		{
			ltr = false,
			optName = name,
			noSubmit = false,
			icon,
			fullWidth,
		}: {
			ltr?: boolean;
			optName?: string;
			noSubmit?: boolean;
			icon?: string;
			fullWidth?: boolean;
		} = {},
	): Options {
		const options = new Options(optName, this, {ltr, noSubmit});
		(options as any)._fullWidth = fullWidth;
		this.add(name, options, icon);
		return options;
	}
	show() {
		const background = document.createElement("div");
		background.classList.add("flexttb", "menu", "background");

		const title = document.createElement("h2");
		title.textContent = this.name;
		title.classList.add("settingstitle");
		background.append(title);

		background.append(this.generateHTML(this.hideButtons));

		const headerBtns = document.createElement("div");
		headerBtns.classList.add("settingsHeaderBtns", "flexltr");

		const back = document.createElement("button");
		back.type = "button";
		back.classList.add("exitsettings", "settingsback");
		back.setAttribute("aria-label", navLabel("settings.back", "Back"));
		const backIcon = document.createElement("span");
		backIcon.classList.add("svgicon", "svg-backReturn");
		back.append(backIcon);
		back.style.display = "none";
		this._backButton = back;
		back.onclick = () => {
			const buttons = this.buttonList;
			if (!buttons) return;
			const mainArea = buttons.querySelector<HTMLElement>(":scope > .settingsHTMLArea");
			if (!mainArea) return;
			const nestedVisible = mainArea.querySelector<HTMLElement>(
				".settingsHTMLArea:not(.mobileHidden)",
			);
			if (nestedVisible) {
				const nestedSidebar = nestedVisible.previousElementSibling;
				if (
					nestedSidebar instanceof HTMLElement &&
					nestedSidebar.classList.contains("settingbuttons")
				) {
					nestedVisible.classList.add("mobileHidden");
					nestedSidebar.classList.remove("mobileHidden");
				}
				return;
			}
			buttons.querySelector(".settingbuttons")?.classList.remove("mobileHidden");
			mainArea.classList.add("mobileHidden");
			this._hideMobileBack();
		};
		headerBtns.append(back);

		const exit = document.createElement("button");
		exit.type = "button";
		exit.classList.add("exitsettings");
		exit.setAttribute("aria-label", navLabel("settings.close", "Close"));
		const exitIcon = document.createElement("span");
		exitIcon.classList.add("svgicon", "svg-x");
		exit.append(exitIcon);
		headerBtns.append(exit);
		exit.onclick = (_) => {
			this.hide();
		};
		background.append(headerBtns);
		background.addEventListener("keyup", (event) => {
			if (event.key === "Escape") {
				event.preventDefault();
				event.stopImmediatePropagation();
				// Cancel the default action, if needed
				this.hide();
			}
		});
		Dialog.noteOpener(background);
		document.body.append(background);
		background.setAttribute("tabindex", "0");
		background.focus();

		this.html = background;
	}
	hide() {
		if (this.warndiv) {
			this.warndiv.remove();
		}
		if (this.html) {
			const html = this.html;
			html.classList.add("bgRemove");
			Dialog.returnFocus(html);
			html.addEventListener("animationend", (e: AnimationEvent) => {
				if (e.animationName === "bg-out") html.remove();
			});
			// bg-out takes 0.2 s; with animations off it never ends, and the invisible overlay
			// would keep taking every click.
			setTimeout(() => html.remove(), 500);
			this.html = null;
			this.onhide();
		}
	}
}

export {Settings, OptionsElement, Options, Form, Float, Captcha, InstancePicker};
