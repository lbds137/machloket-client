/** Adds rows to `div` in batches; a batch still waiting when `live` turns false is dropped. */
function fragAppend(div: HTMLElement, live: () => boolean, pre = false) {
	let qued = false;
	const par = div.parentElement as Element;
	if (!par) throw new Error("parrent is missing");
	function appendFrag() {
		if (!live()) return frag.replaceChildren();
		const elms = Array.from(frag.children) as HTMLElement[];
		let didForce = false;
		if (pre) {
			if (supports) {
				if (par.scrollTop === 0) {
					par.scrollTop += 3;
					didForce = true;
				}
			}
		}
		div[pre ? "prepend" : "append"](frag);

		if (didForce) {
			par.scrollTop -= 3;
		}
		if (pre && !supports) {
			let top = -Infinity;
			let bottom = Infinity;
			elms.forEach((_) => {
				const rec = _.getBoundingClientRect();
				top = Math.max(top, rec.top);
				bottom = Math.min(bottom, rec.bottom);
			});
			const h = top - bottom;
			const p = div.parentNode;
			if (p instanceof HTMLElement) {
				p.scrollTop += h;
			}
		}
	}
	const frag = document.createDocumentFragment();
	let count = 0;
	return (elm: HTMLElement) =>
		new Promise<void>((res) => {
			count++;
			frag[pre ? "prepend" : "append"](elm);
			elm.classList.add("noFlex");
			if (!qued) {
				let lcount = count;
				function wait(t = 0) {
					if (count !== lcount) {
						lcount = count;
						t = 0;
					}
					if (t === 10) {
						appendFrag();
						qued = false;
						res();
						return;
					}
					queueMicrotask(() => {
						wait(t + 1);
					});
				}
				wait();
				qued = true;
			} else {
				res();
			}
		});
}

const supports = CSS.supports("overflow-anchor", "auto");
class InfiniteScroller {
	readonly getIDFromOffset: (ID: string, offset: number) => Promise<string | undefined>;
	readonly getHTMLFromID: (ID: string) => HTMLElement;
	readonly destroyFromID: (ID: string) => Promise<boolean>;
	readonly reachesBottom: () => void;

	private weakDiv = new WeakRef(document.createElement("div"));
	private curFocID?: string;
	private curElms = new Map<string, HTMLElement>();
	private backElm = new Map<string, string | undefined>();
	private forElm = new Map<string, string | undefined>();
	private weakElmId = new WeakMap<HTMLElement, string>();
	private visibleElements = new Set<Element>();

	public scrolling: boolean = false;
	onVisibilityChange?: (id: string, visible: boolean) => void;

	get div() {
		return this.weakDiv.deref();
	}
	set div(div: HTMLDivElement | undefined) {
		this.weakDiv = new WeakRef(div || document.createElement("div"));
	}
	get scroller() {
		return this.div?.children[0] as HTMLDivElement | undefined;
	}

	constructor(
		getIDFromOffset: InfiniteScroller["getIDFromOffset"],
		getHTMLFromID: InfiniteScroller["getHTMLFromID"],
		destroyFromID: InfiniteScroller["destroyFromID"],
		reachesBottom: InfiniteScroller["reachesBottom"] = () => {},
	) {
		this.getIDFromOffset = getIDFromOffset;
		this.getHTMLFromID = getHTMLFromID;
		this.destroyFromID = destroyFromID;
		this.reachesBottom = reachesBottom;
	}
	observer: IntersectionObserver = new IntersectionObserver(() => {});
	private observerReady = false;

	private heightMap = new WeakMap<HTMLElement, number>();
	private createObserver(root: HTMLDivElement) {
		const scroller = root.children[0];
		this.observerReady = true;
		const sorted = () => {
			return Array.from(scroller.children).filter((_) =>
				this.visibleElements.has(_),
			) as HTMLElement[];
		};
		this.viewHeight = 0;
		const watch = (observer: ResizeObserver, elm: Element) => {
			observer.observe(elm);
			this.watchers.push(observer);
		};
		if ("ResizeObserver" in globalThis) {
			const view = new ResizeObserver((e) => {
				const height = this.viewHeight;
				const nh = e[0].target.getBoundingClientRect().height;
				this.viewHeight = nh;
				if (!height || height === nh || this.gliding) return;
				if (this.scrollBottom - height + nh < 2) root.scrollTop = root.scrollHeight;
				else if (root.scrollTop + nh + 6 > root.scrollHeight) root.scrollTop += -height + nh;
				else root.scrollTop += height - nh;
			});
			watch(view, root);
		}
		// The list changes height as images load. A view at the newest message follows it down.
		// Watching the list and not its rows also catches an image that lands before a row's
		// first measurement.
		if ("ResizeObserver" in globalThis) {
			const list = new ResizeObserver(() => {
				if (this.pinned && this.newestLoaded()) this.toBottom();
			});
			watch(list, scroller);
		}
		// Any other view keeps its place. The browser's scroll anchoring sees to that where there
		// is any; elsewhere, a row that starts above the view is made up for when it changes height.
		// A browser that has it can still hold it back for a change (its suppression triggers), and
		// then nothing makes up for that one.
		const heights = new WeakMap<Element, number>();
		const re =
			"ResizeObserver" in globalThis
				? new ResizeObserver((e) => {
						const anchored = supports && getComputedStyle(root).overflowAnchor !== "none";
						const top = root.getBoundingClientRect().top;
						let above = 0;
						for (const {target} of e) {
							const row = target.getBoundingClientRect();
							const height = heights.get(target);
							heights.set(target, row.height);
							if (height && row.height && row.top < top) above += row.height - height;
						}
						if (above && !anchored && !this.pinned && !this.gliding) root.scrollTop += above;
					})
				: undefined;
		if (re) this.watchers.push(re);
		//TODO maybe a workarround?
		this.observer = new IntersectionObserver(
			(obvs) => {
				for (const obv of obvs) {
					if (obv.target instanceof HTMLElement) {
						if (obv.isIntersecting) {
							this.visibleElements.add(obv.target);
							re?.observe(obv.target);
						} else {
							this.visibleElements.delete(obv.target);
							re?.unobserve(obv.target);
							heights.delete(obv.target);
						}

						this.heightMap.set(obv.target, obv.boundingClientRect.height);

						const id = this.weakElmId.get(obv.target);
						if (id) this.onVisibilityChange?.(id, obv.isIntersecting);
					}
				}
				for (const obv of obvs) {
					if (obv.target instanceof HTMLElement) {
						const id = this.weakElmId.get(obv.target);
						if (id && !obv.isIntersecting && id === this.curFocID) {
							const elms = sorted();

							const middle = elms[(elms.length / 2) | 0];
							const id = this.weakElmId.get(middle);
							if (!id) continue;
							this.curFocID = id;
							this.fillIn(true);
						}
					}
				}
			},
			{root, threshold: 0.1},
		);
		this.watchers.push(this.observer);
		let time = Date.now();
		const handleScroll = async () => {
			await new Promise((res) => requestAnimationFrame(res));
			if (!this.gliding && this.scrollBottom < 5 && this.newestLoaded()) this.reachesBottom();
		};
		let last = 0;
		root.addEventListener("scroll", async () => {
			this.scrolling = true;
			this.notePin();
			this.stopWhenIdle();
			const now = Date.now();
			const thisid = ++last;
			if (now - time < 500) {
				await new Promise((res) => setTimeout(res, 500));
				if (thisid !== last) return;
			}
			time = now;
			handleScroll();
		});
		root.addEventListener("scrollend", () => {
			// A glide that hasn't moved yet: this is the end of an earlier scroll.
			if (this.gliding && Math.abs(root.scrollTop - this.glideFrom) < 1) return;
			this.scrollStopped();
		});
	}
	/** Everything watching the list, to be let go of with it. */
	private watchers: {disconnect(): void}[] = [];

	private idleTimer?: ReturnType<typeof setTimeout>;
	/** For browsers without `scrollend`, and a glide that never moves. */
	private stopWhenIdle() {
		clearTimeout(this.idleTimer);
		this.idleTimer = setTimeout(() => this.scrollStopped(), 700);
	}
	private scrollStopped() {
		clearTimeout(this.idleTimer);
		this.scrolling = false;
		if (!this.gliding) return;
		this.gliding = false;
		this.notePin();
	}

	async getDiv(initialId: string, flash = false): Promise<HTMLDivElement> {
		if (this.div) {
			if (!this.div.classList.contains("scroller")) {
				this.div.classList.add("scroller");
			}
			if (!this.div.children.length) {
				const scroll = document.createElement("div");
				this.div.append(scroll);
			}
			if (!this.observerReady) {
				this.createObserver(this.div);
			}
			await this.focus(initialId, flash, true);
			return this.div;
		}

		const div = document.createElement("div");
		div.classList.add("scroller");
		this.div = div;

		const scroll = document.createElement("div");
		div.append(scroll);

		this.createObserver(div);

		await this.focus(initialId, flash, true);
		return div;
	}
	private get scrollBottom() {
		if (this.div) {
			return this.div.scrollHeight - this.div.scrollTop - this.div.clientHeight;
		} else {
			return 0;
		}
	}

	async addedBottom(): Promise<void> {
		const snap = this.snapBottom();
		const scroll = this.scroller;
		if (!scroll) return;
		const last = this.weakElmId.get(Array.from(scroll.children).at(-1) as HTMLElement);
		if (!last) return;
		this.backElm.delete(last);
		await this.fillIn();
		snap();
	}

	/** Whether the list ends at the channel's newest message, with no page left to load. */
	private newestLoaded() {
		const scroll = this.scroller;
		if (!scroll) return false;
		const last = this.weakElmId.get(Array.from(scroll.children).at(-1) as HTMLElement);
		if (!last) return false;
		return this.backElm.has(last) && !this.backElm.get(last);
	}
	atBottom() {
		return !this.gliding && this.newestLoaded() && this.scrollBottom < 4;
	}

	/** Whether a smooth jump to somewhere above the bottom is under way. Its first frames can still
	 * be at the bottom, and any write to `scrollTop` ends it there, so what keeps the view in place
	 * waits until it lands. */
	private gliding = false;
	/** Where the view was when it began. */
	private glideFrom = 0;
	/** The view's height that its place was last set for. */
	private viewHeight = 0;
	/** Whether centring this row moves the view, and to somewhere above the bottom. */
	private glidesTo(elm: HTMLElement) {
		const div = this.div;
		if (!div) return false;
		const row = elm.getBoundingClientRect();
		const view = div.getBoundingClientRect();
		const by = row.top + row.height / 2 - (view.top + view.height / 2);
		const end = div.scrollHeight - div.clientHeight;
		const to = Math.max(div.scrollTop + by, 0);
		return to < end - 1 && Math.abs(to - div.scrollTop) >= 1;
	}

	/** Whether the view is resting at the newest message. `atBottom` can't say so once an image
	 * has made the list taller, so this is kept from before. */
	private pinned = false;
	private pinTop = 0;
	/** Only a move up takes the pin away: a taller list also puts the bottom out of view. */
	private notePin() {
		const div = this.div;
		if (!div) return;
		// A list that isn't on the page yet has no height, and every view of it is the bottom.
		if (div.clientHeight && this.atBottom()) this.pinned = true;
		else if (div.scrollTop < this.pinTop) this.pinned = false;
		this.pinTop = div.scrollTop;
	}
	/** Whether any of this row is in the scroller's visible area. */
	shows(elm: HTMLElement) {
		if (!this.div || !elm.isConnected) return false;
		const row = elm.getBoundingClientRect();
		const view = this.div.getBoundingClientRect();
		return row.bottom > view.top && row.top < view.bottom;
	}
	toBottom() {
		this.gliding = false;
		if (this.div) this.div.scrollTop = this.div.scrollHeight;
	}

	snapBottom(): () => void {
		const div = this.div;
		if (div && this.atBottom()) {
			this.notePin();
			const {scrollTop} = div;
			return () => {
				// Not for a reader who has scrolled up since.
				if (!this.pinned && div.scrollTop < scrollTop) return;
				if (!this.gliding) this.toBottom();
			};
		} else {
			return () => {};
		}
	}

	async deleteId(id: string) {
		const prev = this.backElm.get(id) || (this.backElm.has(id) ? null : undefined);
		const next = this.forElm.get(id) || (this.forElm.has(id) ? null : undefined);
		await this.removeElm(id);
		// null is an end of the channel, which its neighbour becomes; undefined isn't known, and
		// stays unlinked for a later fill to ask.
		if (prev && next !== undefined) this.forElm.set(prev, next ?? undefined);
		if (next && prev !== undefined) this.backElm.set(next, prev ?? undefined);
	}

	/** How many times the list has been emptied. */
	private cleared = 0;
	/** Says whether the list is still the one there is now: a page asked for before it was emptied
	 * doesn't belong in what replaced it. */
	private sameList() {
		const {cleared} = this;
		return () => cleared === this.cleared;
	}
	private clearing?: Promise<void>;
	private clearElms() {
		if (this.clearing) return this.clearing;
		this.cleared++;
		// What it was loading is dropped when it comes, so the next list doesn't wait for it.
		this.filling = undefined;
		const clearing = this.emptyList().finally(() => {
			if (this.clearing === clearing) this.clearing = undefined;
		});
		this.clearing = clearing;
		return clearing;
	}
	private async emptyList() {
		const {scroller} = this;
		await Promise.all(this.curElms.keys().map((id) => this.destroyFromID(id)));
		this.curElms.clear();
		this.backElm.clear();
		this.forElm.clear();
		scroller?.replaceChildren();
	}

	private async removeElm(id: string) {
		const back = this.backElm.get(id);
		if (back) this.forElm.delete(back);
		this.backElm.delete(id);

		const forward = this.forElm.get(id);
		if (forward) this.backElm.delete(forward);
		this.forElm.delete(id);

		const elm = this.curElms.get(id);
		this.curElms.delete(id);
		await this.destroyFromID(id);
		elm?.remove();
	}
	private getFromID(id: string) {
		if (this.curElms.has(id)) {
			return this.curElms.get(id) as HTMLElement;
		}
		const elm = this.getHTMLFromID(id);
		this.curElms.set(id, elm);
		this.weakElmId.set(elm, id);
		this.observer.observe(elm);
		return elm;
	}
	private addLink(prev: string | undefined, next: string | undefined) {
		if (prev) this.forElm.set(prev, next);
		if (next) this.backElm.set(next, prev);
	}
	private async fillInTop() {
		const scroll = this.scroller;
		if (!scroll) return;
		let top = this.curFocID;
		let count = 0;
		let limit = 50;
		const live = this.sameList();
		const app = fragAppend(scroll, live, true);
		const proms: Promise<void>[] = [];

		while (top) {
			count++;
			if (count > 100) {
				const list: string[] = [];
				while (top) {
					list.push(top);
					top = this.forElm.get(top);
				}
				if (!supports) {
					const heights = list
						.map((_) => this.curElms.get(_))
						.map((_) => this.heightMap.get(_ as HTMLElement))
						.filter((_) => _ !== undefined)
						.reduce((a, b) => a + b, 0);
					this.div!.scrollTop -= heights;
				}
				list.forEach((_) => this.removeElm(_));
				break;
			}
			if (this.forElm.has(top) && this.curElms.has(top)) {
				top = this.forElm.get(top);
			} else if (count > limit) {
				break;
			} else {
				limit = 75;
				let id: string | undefined;
				try {
					id = await this.getIDFromOffset(top, 1);
				} catch (e) {
					// A page that failed to load isn't the top: link nothing, and the next
					// scroll asks again.
					console.error(e);
					break;
				}
				if (!live()) break;
				this.addLink(top, id);

				if (id) {
					proms.push(app(this.getFromID(id)));
				}
				top = id;
			}
		}

		await Promise.all(proms);
	}
	private async fillInBottom() {
		const scroll = this.scroller;
		if (!scroll) return;
		let bottom = this.curFocID;
		let count = 0;
		let limit = 50;
		const live = this.sameList();
		const app = fragAppend(scroll, live);
		const proms: Promise<void>[] = [];
		while (bottom) {
			count++;
			if (count > 100) {
				const list: string[] = [];
				while (bottom) {
					list.push(bottom);
					bottom = this.backElm.get(bottom);
				}
				list.forEach((_) => this.removeElm(_));
				break;
			}
			if (this.backElm.has(bottom) && this.curElms.has(bottom)) {
				bottom = this.backElm.get(bottom);
			} else if (count > limit) {
				break;
			} else {
				limit = 75;
				let id: string | undefined;
				try {
					id = await this.getIDFromOffset(bottom, -1);
				} catch (e) {
					console.error(e); // as in fillInTop: not the bottom, asked again later
					break;
				}
				if (!live()) break;
				this.addLink(id, bottom);

				if (id) {
					proms.push(app(this.getFromID(id)));
				}
				bottom = id;
			}
		}

		await Promise.all(proms);
	}

	private attachPollDiv?: HTMLDivElement;
	private filling?: Promise<void>;
	private async fillIn(refill = false) {
		if (this.filling && !refill) {
			return this.filling;
		}

		await this.filling;
		// The rows there are on their way out, and what empties the list also fills the next one.
		if (this.clearing) return;
		// Another that waited has started it.
		if (this.filling) return this.filling;

		const fill = new Promise<void>(async (res) => {
			try {
				await Promise.all([this.fillInTop(), this.fillInBottom()]);
			} catch (e) {
				// Whatever threw, the fill ends: a fill that never settles wedges every later one.
				console.error(e);
			} finally {
				if (this.filling === fill) {
					this.filling = undefined;
				}
				res();
			}
		});
		this.filling = fill;
		await fill;

		// Once the list is on the page, check whether it fills it. A list deleted or replaced
		// meanwhile (a channel switch) never will be: stop waiting for it, and cap waiting for a
		// detached list at 5 s (50 * 100 ms; reachesBottom() is skipped if still detached)
		// so an orphaned scroller cannot poll forever.
		const div = this.div;
		if (div && this.attachPollDiv !== div) {
			this.attachPollDiv = div;
			(async () => {
				try {
					for (let attempts = 0; attempts < 50 && this.div === div; attempts++) {
						if (div.parentElement) {
							if (div.parentElement.clientHeight !== div.clientHeight) this.reachesBottom();
							break;
						}
						await new Promise((res) => setTimeout(res, 100));
					}
				} finally {
					if (this.attachPollDiv === div) this.attachPollDiv = undefined;
				}
			})().catch(console.error);
		}

		return;
	}

	/** Counts the jumps, so that one overtaken by another, or by the list's end, stops there. */
	private jumps = 0;
	async focus(id: string, flash = true, sec = false): Promise<void> {
		const jump = ++this.jumps;
		const overtaken = () => jump !== this.jumps;
		// An earlier jump may be emptying the list: what is loaded isn't known until it's done.
		if (this.clearing) await this.clearing;
		const scroller = this.scroller;
		if (!scroller || overtaken()) return;

		let div = this.curElms.get(id);
		if (div && !document.contains(div)) div = undefined;
		let had = true;
		this.curFocID = id;

		if (!div) {
			await this.clearElms();
			if (overtaken()) return;
			had = false;
			const obj = this.getFromID(id);
			scroller.append(obj);
			div = obj;
		}
		await this.fillIn(true);
		if (overtaken()) return;
		// Not before the fill: a list still waiting for its older page can fit the view, and a
		// view of all of it is at the newest message.
		this.pinned = false;
		this.gliding = had && !sec && this.glidesTo(div);
		if (had && !sec) {
			if (this.gliding) {
				this.glideFrom = this.div?.scrollTop ?? 0;
				this.stopWhenIdle();
			}
			div.scrollIntoView({
				behavior: "smooth",
				inline: "center",
				block: "center",
			});
		} else {
			div.scrollIntoView({
				block: "center",
			});
		}
		// The jump was placed for the view as it is now. The page that just landed may have made it
		// taller, which its observer has yet to report: that change is already accounted for.
		this.viewHeight = this.div?.getBoundingClientRect().height ?? 0;
		// A jump that stays at the newest message scrolls nothing, so no scroll event says so.
		this.notePin();

		if (flash) {
			await new Promise((resolve) => {
				setTimeout(resolve, 1000);
			});
			div.classList.remove("jumped");
			await new Promise((resolve) => {
				setTimeout(resolve, 100);
			});
			div.classList.add("jumped");
		}
	}

	async delete(): Promise<void> {
		this.jumps++;
		for (const watcher of this.watchers.splice(0)) watcher.disconnect();
		this.visibleElements.clear();
		this.scrollStopped();
		if (this.div) {
			this.div.remove();
		}
		const emptied = this.clearElms();
		// Given up before the wait: a list opened again meanwhile gets an element of its own.
		this.weakDiv = new WeakRef(document.createElement("div"));
		this.observerReady = false;
		await emptied;
	}

	getVisibleIds(): string[] {
		const ids: string[] = [];
		for (const elm of this.visibleElements) {
			const id = this.weakElmId.get(elm as HTMLElement);
			if (id) ids.push(id);
		}
		return ids;
	}
}

export {InfiniteScroller};
