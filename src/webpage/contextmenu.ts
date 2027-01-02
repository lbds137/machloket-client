import {ignoreHeldKey} from "./utils/heldKey.js";
import {fromMenuKey} from "./utils/menuKey.js";
import {enterMenu, leavePanel, stopPanel} from "./utils/panelFocus.js";
import {getViewportHeight, getViewportWidth, removeAni} from "./utils/utils.js";
type iconJson =
	| {
			src: string;
	  }
	| {
			css: string;
	  }
	| {
			html: HTMLElement;
	  };
type iconResolvable<x, y> = iconJson | ((this: x, arg: y) => iconJson | undefined);

interface menuPart<x, y> {
	group?: string;
	makeContextHTML(
		obj1: x,
		obj2: y,
		menu: HTMLDivElement,
		layered: contextCluster<unknown, unknown>[],
		processed: WeakSet<menuPart<unknown, unknown>>,
	): void;
}

class ContextButton<x, y> implements menuPart<x, y> {
	private text: string | ((this: x, arg: y) => string);
	private onClick: (this: x, arg: y, e: MouseEvent) => void;
	private icon?: iconResolvable<x, y>;
	private visible?: (this: x, arg: y) => boolean;
	private enabled?: (this: x, arg: y) => boolean;
	//TODO there *will* be more colors
	private color?: "red" | "blue";
	group?: string;
	constructor(
		text: ContextButton<x, y>["text"],
		onClick: ContextButton<x, y>["onClick"],
		addProps: {
			icon?: iconResolvable<x, y>;
			visible?: (this: x, arg: y) => boolean;
			enabled?: (this: x, arg: y) => boolean;
			color?: "red" | "blue";
			group?: string;
		} = {},
	) {
		this.text = text;
		this.onClick = onClick;
		this.icon = addProps.icon;
		this.visible = addProps.visible;
		this.enabled = addProps.enabled;
		this.color = addProps.color;
		this.group = addProps.group;
	}
	private resolveIcon(obj1: x, obj2: y): iconJson | undefined {
		if (typeof this.icon === "function") {
			return this.icon.call(obj1, obj2);
		}
		return this.icon;
	}
	isVisible(obj1: x, obj2: y): boolean {
		if (!this.visible) return true;
		return this.visible.call(obj1, obj2);
	}
	makeContextHTML(obj1: x, obj2: y, menu: HTMLDivElement) {
		if (!this.isVisible(obj1, obj2)) {
			return;
		}

		const intext = document.createElement("button");
		intext.classList.add("contextbutton");
		intext.append(this.textContent(obj1, obj2));

		intext.disabled = !!this.enabled && !this.enabled.call(obj1, obj2);

		const resolvedIcon = this.resolveIcon(obj1, obj2);
		if (resolvedIcon) {
			if ("src" in resolvedIcon) {
				const icon = document.createElement("img");
				icon.classList.add("svgicon");
				icon.src = resolvedIcon.src;
				intext.append(icon);
			} else if ("css" in resolvedIcon) {
				const icon = document.createElement("span");
				icon.classList.add(resolvedIcon.css, "svgicon");
				switch (this.color) {
					case "red":
						icon.style.background = "var(--icon-danger)";
						break;
					case "blue":
						icon.style.background = "var(--blue)";
						break;
				}
				intext.append(icon);
			} else {
				intext.append(resolvedIcon.html);
			}
		}

		switch (this.color) {
			case "red":
				intext.style.color = "var(--icon-danger)";
				break;
			case "blue":
				intext.style.color = "var(--blue)";
				break;
		}

		intext.onclick = (e) => {
			e.preventDefault();
			e.stopImmediatePropagation();
			// Before what the item opens, which gives the focus back to where it found it.
			leavePanel(menu);
			// Held down, Enter would press what has the focus now.
			if (e.detail === 0) ignoreHeldKey();
			Contextmenu.closeMenu(menu);
			this.onClick.call(obj1, obj2, e);
		};

		menu.append(intext);
	}
	textContent(x: x, y: y) {
		if (this.text instanceof Function) {
			return this.text.call(x, y);
		}
		return this.text;
	}
}
class ContextGroup<x, y> implements menuPart<x, y> {
	private visible?: (this: x, arg: y) => boolean;
	groupSel: string;
	group = undefined;
	constructor(
		group: string,
		addProps: {
			visible?: (this: x, arg: y) => boolean;
		} = {},
	) {
		this.visible = addProps.visible;

		this.groupSel = group;
	}
	isVisible(obj1: x, obj2: y): boolean {
		if (!this.visible) return true;
		return this.visible.call(obj1, obj2);
	}
	makeContextHTML(
		x: x,
		y: y,
		menuHtml: HTMLDivElement,
		layered: contextCluster<unknown, unknown>[],
		processed: WeakSet<menuPart<unknown, unknown>>,
	) {
		if (!this.isVisible(x, y)) {
			return;
		}
		for (const [menu, x, y] of layered) {
			for (const part of menu.buttons) {
				if (part.group === this.groupSel && !processed.has(part)) {
					processed.add(part);
					part.makeContextHTML(x, y, menuHtml, [], processed);
				}
			}
		}
	}
}
class Seperator<x, y> implements menuPart<x, y> {
	private visible?: (obj1: x, obj2: y) => boolean;
	group?: string;
	constructor(visible?: (obj1: x, obj2: y) => boolean, group?: string) {
		this.visible = visible;
		this.group = group;
	}
	makeContextHTML(obj1: x, obj2: y, menu: HTMLDivElement): void {
		if (!this.visible || this.visible(obj1, obj2)) {
			if (
				!menu.children[menu.children.length - 1] ||
				menu.children[menu.children.length - 1].tagName === "HR"
			) {
				return;
			}
			menu.append(document.createElement("hr"));
		}
	}
}

class ContextMenuText<x, y> implements menuPart<x, y> {
	private visible?: (obj1: x, obj2: y) => boolean;
	group?: string;
	text: string;
	constructor(text: string, visible?: (obj1: x, obj2: y) => boolean, group?: string) {
		this.visible = visible;
		this.group = group;
		this.text = text;
	}
	makeContextHTML(obj1: x, obj2: y, menu: HTMLDivElement): void {
		if (!this.visible || this.visible(obj1, obj2)) {
			const span = document.createElement("span");
			span.textContent = this.text;
			menu.append(span);
		}
	}
}
class ContextMenuSlider<x, y> implements menuPart<x, y> {
	private visible?: (obj1: x, obj2: y) => boolean;
	group?: string;
	text: ContextButton<x, y>["text"];
	slider: (obj1: x, obj2: y, slide: number) => unknown;
	startVal?: (obj1: x, obj2: y) => number;
	constructor(
		text: ContextButton<x, y>["text"],
		slider: (obj1: x, obj2: y, slide: number) => unknown,
		visible?: (obj1: x, obj2: y) => boolean,
		group?: string,
		{startVal}: {startVal?: (obj1: x, obj2: y) => number} = {},
	) {
		this.visible = visible;
		this.group = group;
		this.text = text;
		this.slider = slider;
		this.startVal = startVal;
	}
	makeContextHTML(obj1: x, obj2: y, menu: HTMLDivElement): void {
		if (!this.visible || this.visible(obj1, obj2)) {
			const sliderDiv = document.createElement("div");
			sliderDiv.classList.add("flexttb");
			const span = document.createElement("span");
			span.textContent = typeof this.text == "string" ? this.text : this.text.call(obj1, obj2);
			sliderDiv.append(span);

			const slider = document.createElement("input");
			slider.type = "range";
			sliderDiv.append(slider);
			slider.value = String(this.startVal?.(obj1, obj2) ?? 100);
			slider.oninput = () => {
				this.slider(obj1, obj2, +slider.value);
			};
			menu.append(sliderDiv);
		}
	}
}

declare global {
	interface HTMLElementEventMap {
		layered: LayeredEvent;
	}
}
type contextCluster<X, Y> = [Contextmenu<X, Y>, X, Y];
class LayeredEvent extends CustomEvent<unknown> {
	menus: contextCluster<unknown, unknown>[];
	primary?: contextCluster<unknown, unknown>;
	side: "top" | "bottom";
	constructor(
		mouse: MouseEvent,
		menus: LayeredEvent["menus"],
		side: "top" | "bottom",
		anchor?: HTMLElement,
	) {
		super("layered", {bubbles: true});
		this.side = side;
		this.menus = menus;
		// Keyboard activation on a native button dispatches a click with detail === 0
		// (unlike pointer clicks, which set detail >= 1, and mouse contextmenu events,
		// whose detail may be 0 even at non-zero cursor coordinates).
		const keyboardClick = mouse.type === "click" && mouse.detail === 0;
		const byKey = keyboardClick || (mouse.type !== "click" && fromMenuKey());
		// The menu's own element may only hold what has the focus.
		const active = document.activeElement;
		const from = active instanceof HTMLElement && anchor?.contains(active) ? active : anchor;
		queueMicrotask(() => {
			const pop = this.primary || menus.pop();
			if (!pop) return;
			const [menu, addinfo, other] = pop;
			let x = mouse.clientX;
			let y = mouse.clientY;
			// Chromium gives the menu key the middle of the focused element for a place, which will do.
			const contextMenuWithoutPlace = mouse.type === "contextmenu" && x === 0 && y === 0;
			// Without a place, the menu goes to the trigger's box instead of the viewport corner.
			if ((keyboardClick || contextMenuWithoutPlace) && anchor) {
				const rect = anchor.getBoundingClientRect();
				x = Math.max(1, Math.round(rect.left));
				y = Math.round(this.side === "bottom" ? rect.top : rect.bottom);
			}
			const div = menu.makemenu(x, y, addinfo, other, undefined, menus, "left", this.side);
			if (div && from && byKey) enterMenu(div, from, () => menu.findRebuilt?.(from, addinfo));
		});
	}
}

class Contextmenu<x, y> {
	static currentmenu: HTMLElement | "" = "";
	static prevmenus: HTMLElement[] = [];
	private static closeListeners = new WeakMap<HTMLElement, (() => void)[]>();
	name: string;
	buttons: menuPart<x, y>[];
	/** Finds what has taken the place of an element this menu was opened on, once that has gone. */
	findRebuilt?: (from: HTMLElement, addinfo: x) => HTMLElement | undefined;
	/** Registers a one-shot callback invoked when `menu` is closed via `Contextmenu.closeMenu` or
	 * `Contextmenu.declareMenu` (menus removed directly from the DOM do not trigger it). */
	static onClose(menu: HTMLElement, fn: () => void) {
		const list = Contextmenu.closeListeners.get(menu);
		if (list) list.push(fn);
		else Contextmenu.closeListeners.set(menu, [fn]);
	}
	static closeMenu(menu: HTMLElement) {
		stopPanel(menu);
		const listeners = Contextmenu.closeListeners.get(menu);
		if (listeners) {
			Contextmenu.closeListeners.delete(menu);
			for (const fn of listeners) fn();
		}
		removeAni(menu);
	}
	static declareMenu(html: HTMLElement | false = false, keep: false | true | HTMLElement = false) {
		if (Contextmenu.currentmenu !== "") {
			if (keep === false) {
				Contextmenu.closeMenu(Contextmenu.currentmenu);
			} else if (keep === true) {
				this.prevmenus.push(Contextmenu.currentmenu);
			} else {
				while (Contextmenu.currentmenu && Contextmenu.currentmenu !== keep) {
					Contextmenu.closeMenu(Contextmenu.currentmenu);
					Contextmenu.currentmenu = this.prevmenus.pop() || "";
				}
				if (Contextmenu.currentmenu) {
					this.prevmenus.push(Contextmenu.currentmenu);
				}
			}
		}
		if (html) {
			Contextmenu.currentmenu = html;
		} else {
			Contextmenu.currentmenu = this.prevmenus.pop() || "";
		}
	}
	static setup() {
		Contextmenu.declareMenu();
		const closeIfOutside = (event: Event) => {
			const target = event.target as Node | null;
			if (!target) return;
			while (
				Contextmenu.currentmenu &&
				!Contextmenu.currentmenu.contains(target) &&
				!Contextmenu.prevmenus.some((m) => m.contains(target))
			) {
				// Without a scroll of its own: this may be the user's.
				leavePanel(Contextmenu.currentmenu, {preventScroll: true});
				Contextmenu.declareMenu();
			}
		};
		document.addEventListener("click", closeIfOutside);
		document.addEventListener("wheel", closeIfOutside, {passive: true});
		document.addEventListener("touchmove", closeIfOutside, {passive: true});
		window.addEventListener("scroll", closeIfOutside, {passive: true});
	}
	private layered = false;
	constructor(name: string, layered = false) {
		this.name = name;
		this.layered = layered;
		this.buttons = [];
	}

	addButton(
		text: ContextButton<x, y>["text"],
		onClick: ContextButton<x, y>["onClick"],
		addProps: {
			icon?: iconResolvable<x, y>;
			visible?: (this: x, arg: y) => boolean;
			enabled?: (this: x, arg: y) => boolean;
			color?: "red" | "blue";
			group?: string;
		} = {},
	) {
		const button = new ContextButton(text, onClick, addProps);
		this.buttons.push(button);
		return button;
	}
	excluded = [] as string[];
	excludeGroup(group: string) {
		this.excluded.push(group);
	}
	addSeperator(visible?: (obj1: x, obj2: y) => boolean, group?: string) {
		this.buttons.push(new Seperator(visible, group));
	}
	addText(text: string, visible?: (obj1: x, obj2: y) => boolean, group?: string) {
		this.buttons.push(new ContextMenuText(text, visible, group));
	}
	addSlider(
		text: ContextButton<x, y>["text"],
		slider: (obj1: x, obj2: y, val: number) => unknown,
		visible?: (obj1: x, obj2: y) => boolean,
		group?: string,
		opts: {startVal?: (obj1: x, obj2: y) => number} = {},
	) {
		this.buttons.push(new ContextMenuSlider(text, slider, visible, group, opts));
	}
	addGroup(
		group: string,
		addprops?: {
			visible?: (this: x, arg: y) => boolean;
		},
	) {
		this.buttons.push(new ContextGroup<x, y>(group, addprops));
	}
	makemenu(
		x: number,
		y: number,
		addinfo: x,
		other: y,
		keep: boolean | HTMLElement = false,
		layered: LayeredEvent["menus"] = [],
		align: "left" | "center" = "left",
		side: "top" | "bottom" = "top",
	): HTMLDivElement | undefined {
		if (side === "bottom") {
			y = y - window.innerHeight;
		}
		const div = document.createElement("div");
		div.classList.add("contextmenu", "flexttb");
		const processed = new WeakSet<menuPart<unknown, unknown>>();

		const excluded = new Set(layered.flatMap((_) => _[0].excluded));

		for (const button of this.buttons) {
			if (excluded.has(button.group || "")) continue;
			button.makeContextHTML(addinfo, other, div, layered, processed);
		}
		if (div.children[div.children.length - 1]?.tagName !== "HR") {
			div.append(document.createElement("hr"));
		}
		new ContextGroup<x, y>("default").makeContextHTML(addinfo, other, div, layered, processed);

		while (div.children[div.children.length - 1]?.tagName === "HR") {
			div.children[div.children.length - 1].remove();
		}
		if (div.childNodes.length === 0) return;

		Contextmenu.declareMenu(div, keep);

		if (y > 0) {
			div.style.top = y + "px";
		} else {
			div.style.bottom = y * -1 + "px";
		}
		if (x > 0) {
			div.style.left = x + "px";
		} else {
			div.style.right = x * -1 + "px";
		}

		document.body.appendChild(div);
		if (align === "center" && x > 0) {
			const menuRect = div.getBoundingClientRect();
			const centerLeft = Math.round(x - menuRect.width / 2);
			div.style.left = `${Math.max(0, centerLeft)}px`;
			div.style.removeProperty("right");
		}
		Contextmenu.keepOnScreen(div);

		return div;
	}
	bindContextmenu(
		obj: HTMLElement,
		addinfo: x,
		other: y,
		touchDrag: (x: number, y: number, event: TouchEvent) => unknown = () => {},
		touchEnd: (x: number, y: number, event: TouchEvent) => unknown = () => {},
		click: "right" | "left" = "right",
		side: "top" | "bottom" = "top",
		dontlayer = false,
	) {
		const func = (event: MouseEvent) => {
			const selectedText = window.getSelection();
			if (selectedText) {
				//Don't override context menus for highlighted text
				for (let ranges = 0; ranges < selectedText.rangeCount; ranges++) {
					const range = selectedText.getRangeAt(ranges);
					const rect = range.getBoundingClientRect();
					if (
						rect.left < event.clientX &&
						rect.right > event.clientX &&
						rect.top < event.clientY &&
						rect.bottom > event.clientY
					) {
						return;
					}
				}
			}
			event.stopImmediatePropagation();
			event.preventDefault();
			const layered = new LayeredEvent(event, [], side, obj);
			obj.dispatchEvent(layered);
		};
		obj.addEventListener("layered", (layered) => {
			if (this.layered && !dontlayer) {
				layered.menus.push([this as Contextmenu<unknown, unknown>, addinfo, other]);
			} else if (!layered.primary) {
				layered.primary = [this as Contextmenu<unknown, unknown>, addinfo, other];
			}
			return;
		});
		if (click === "right") {
			obj.addEventListener("contextmenu", func);
		} else {
			obj.addEventListener("click", func);
		}
		//NOTE not sure if this code is correct, seems fine at least for now
		let hold: ReturnType<typeof setTimeout> | undefined;
		let x!: number;
		let y!: number;
		// On multi-touch, a second touchstart re-seats x/y at the FIRST finger's position (touches[0]
		// is still that finger), and touchEnd(0, 0) still fires on the lift, but x is unobservable
		// in this two-finger path. A drag riding under the two-finger menu must not act: the gesture
		// stays suppressed (springs back, never fires the drag owner's end) until the next
		// one-finger touchstart.
		let multitouch = false;
		// The menu a long-press opened is that gesture's whole action: its lift must not also
		// click the element (a member row would open its profile under the menu).
		let held = false;
		obj.addEventListener(
			"touchstart",
			(event: TouchEvent) => {
				x = event.touches[0].pageX;
				y = event.touches[0].pageY;
				// Each touch measures its own drag: the last gesture's distance made a still
				// long-press after any scroll or swipe fail the 10px check.
				lastx = 0;
				lasty = 0;
				multitouch = event.touches.length > 1;
				held = false;
				// A second finger opens the menu at once; the first finger's hold mustn't
				// open it again.
				if (hold) clearTimeout(hold);
				if (multitouch) {
					event.preventDefault();
					event.stopImmediatePropagation();
					// Any drag the first finger had going dies here (the message row springs back).
					touchEnd(0, 0, event);
					this.makemenu(event.touches[0].clientX, event.touches[0].clientY, addinfo, other);
				} else {
					//
					event.stopImmediatePropagation();
					hold = setTimeout(() => {
						if (lastx ** 2 + lasty ** 2 > 10 ** 2) return;
						held = true;
						this.makemenu(event.touches[0].clientX, event.touches[0].clientY, addinfo, other);
					}, 500);
				}
			},
			{passive: false},
		);
		let lastx = 0;
		let lasty = 0;
		obj.addEventListener("touchend", (event: TouchEvent) => {
			if (hold) {
				clearTimeout(hold);
			}
			if (multitouch) {
				// A finger lifting out of a multi-finger gesture: spring back, don't act.
				lastx = 0;
				lasty = 0;
				touchEnd(0, 0, event);
				return;
			}
			if (held) {
				held = false;
				event.preventDefault();
			}
			touchEnd(lastx, lasty, event);
		});
		// A touch the system took over (e.g. Android's edge back) is no long-press, and the
		// drag it interrupted ends with no movement: touchEnd(0, 0) lets a drag owner (the
		// message row's swipe-to-reply) spring back without acting.
		obj.addEventListener("touchcancel", (event: TouchEvent) => {
			if (hold) clearTimeout(hold);
			lastx = 0;
			lasty = 0;
			multitouch = false;
			held = false;
			touchEnd(0, 0, event);
		});
		obj.addEventListener(
			"touchmove",
			(event: TouchEvent) => {
				if (multitouch || event.touches.length > 1) {
					return;
				}
				lastx = event.touches[0].pageX - x;
				lasty = event.touches[0].pageY - y;
				touchDrag(lastx, lasty, event);
			},
			{passive: false},
		);
		return func;
	}
	static keepOnScreen(obj: HTMLElement) {
		const docheight = getViewportHeight();
		const docwidth = getViewportWidth();
		const margin = 0;
		const box = obj.getBoundingClientRect();
		if (box.right > docwidth) {
			obj.style.left = Math.max(margin, Math.floor(docwidth - box.width - margin)) + "px";
			obj.style.removeProperty("right");
		}
		if (box.bottom > docheight) {
			obj.style.top = Math.max(margin, Math.floor(docheight - box.height - margin)) + "px";
			obj.style.removeProperty("bottom");
		}
		const top = obj.getBoundingClientRect().top;
		if (top < margin) {
			obj.style.top = margin + "px";
			obj.style.removeProperty("bottom");
		}
		const maxHeight = docheight - margin * 2;
		if (obj.getBoundingClientRect().height > maxHeight) {
			obj.style.maxHeight = maxHeight + "px";
			obj.style.overflowY = "auto";
		}
	}
}
Contextmenu.setup();
export {Contextmenu};
