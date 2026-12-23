function fragAppend(div: HTMLElement, pre = false) {
	let qued = false;
	const par = div.parentElement as Element;
	if (!par) throw new Error("parrent is missing");
	function appendFrag() {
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
		if ("ResizeObserver" in globalThis) {
			let height = 0;
			new ResizeObserver((e) => {
				const nh = e[0].target.getBoundingClientRect().height;
				if (height) {
					if (this.scrollBottom - height + nh < 2) root.scrollTop = root.scrollHeight;
					else if (root.scrollTop + nh + 6 > root.scrollHeight) root.scrollTop += -height + nh;
					else root.scrollTop += height - nh;
				}
				height = nh;
			}).observe(root);
		}
		// The list changes height as images load. A view at the newest message follows it down.
		// Watching the list and not its rows also catches an image that lands before a row's
		// first measurement.
		if ("ResizeObserver" in globalThis)
			new ResizeObserver(() => {
				if (this.pinned && this.newestLoaded()) this.toBottom();
			}).observe(scroller);
		// Any other view keeps its place. The browser's scroll anchoring sees to that where there
		// is any; elsewhere, a row that starts above the view is made up for when it changes height.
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
						if (above && !anchored && !this.pinned) root.scrollTop += above;
					})
				: undefined;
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
		let time = Date.now();
		const handleScroll = async () => {
			await new Promise((res) => requestAnimationFrame(res));
			if (this.scrollBottom < 5) {
				const scroll = this.scroller;
				if (!scroll) return;
				const last = this.weakElmId.get(Array.from(scroll.children).at(-1) as HTMLElement);
				if (!last) return;
				if (this.backElm.get(last) || !this.backElm.has(last)) return;
				this.reachesBottom();
			}
		};
		let last = 0;
		let scrollIdleTimer: ReturnType<typeof setTimeout> | undefined;
		const markScrollIdle = () => {
			if (scrollIdleTimer) clearTimeout(scrollIdleTimer);
			scrollIdleTimer = setTimeout(() => {
				this.scrolling = false;
				scrollIdleTimer = undefined;
			}, 700);
		};
		root.addEventListener("scroll", async () => {
			this.scrolling = true;
			this.notePin();
			markScrollIdle();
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
			if (scrollIdleTimer) clearTimeout(scrollIdleTimer);
			this.scrolling = false;
		});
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
		return this.newestLoaded() && this.scrollBottom < 4;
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
		if (this.div) this.div.scrollTop = this.div.scrollHeight;
	}

	snapBottom(): () => void {
		if (this.div && this.atBottom()) {
			const trigger = this.scrollBottom < 4;
			return () => {
				if (this.div && trigger) this.toBottom();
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

	private async clearElms() {
		await Promise.all(this.curElms.keys().map((id) => this.destroyFromID(id)));
		this.curElms.clear();
		this.backElm.clear();
		this.forElm.clear();
		const scroller = this.scroller;
		if (!scroller) return;
		scroller.innerHTML = "";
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
		const app = fragAppend(scroll, true);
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
		const app = fragAppend(scroll);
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
				this.addLink(id, bottom);

				if (id) {
					proms.push(app(this.getFromID(id)));
				}
				bottom = id;
			}
		}

		await Promise.all(proms);
	}

	private filling?: Promise<void>;
	private async fillIn(refill = false) {
		if (this.filling && !refill) {
			return this.filling;
		}

		await this.filling;
		if (this.filling) return;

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
		// meanwhile (a channel switch) never will be: stop waiting for it.
		const div = this.div;
		(async () => {
			while (div && this.div === div) {
				if (div.parentElement) {
					if (div.parentElement.clientHeight !== div.clientHeight) this.reachesBottom();
					break;
				}
				await new Promise((res) => setTimeout(res, 100));
			}
		})();

		return;
	}

	async focus(id: string, flash = true, sec = false): Promise<void> {
		const scroller = this.scroller;
		if (!scroller) return;

		let div = this.curElms.get(id);
		if (div && !document.contains(div)) div = undefined;
		let had = true;
		this.curFocID = id;

		if (!div) {
			await this.clearElms();
			had = false;
			const obj = this.getFromID(id);
			scroller.append(obj);
			div = obj;
		}
		await this.fillIn(true);
		// Not before the fill: a list still waiting for its older page can fit the view, and a
		// view of all of it is at the newest message.
		this.pinned = false;
		if (had && !sec) {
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
		// A jump that stays at the newest message scrolls nothing, so no scroll event says so. One
		// that is about to glide away takes the pin with its first move up.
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
		if (this.div) {
			this.div.remove();
		}
		await this.clearElms();
		this.weakDiv = new WeakRef(document.createElement("div"));
		this.observerReady = false;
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
