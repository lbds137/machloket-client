import {File} from "./file.js";
import {removeAni} from "./utils/utils.js";

class ImagesDisplay {
	files: File[];
	index = 0;
	constructor(files: File[], index = 0) {
		this.files = files;
		this.index = index;
		// The viewer opens on the picture the user tapped, already on screen: that one's asked
		// for. Stepping to another from another host asks again (makeHTML).
		files[index]?.allowLoad();
	}
	/** Draws the current file in place of the one shown; set while the viewer is open. */
	private redraw?: () => void;
	weakbg = new WeakRef<HTMLElement>(document.createElement("div"));
	get background(): HTMLElement | undefined {
		return this.weakbg.deref();
	}
	set background(e: HTMLElement) {
		this.weakbg = new WeakRef(e);
	}
	makeHTML(): HTMLElement {
		const imageWrapper = document.createElement("div");
		const file = this.files[this.index];
		if (file.heldForTap()) {
			// Redrawn whole on Load: the zoom and drag below bind to the picture this draws.
			imageWrapper.classList.add("centeritem");
			imageWrapper.append(file.loadPrompt(() => this.redraw?.()));
			return imageWrapper;
		}
		// With no message around it, it's the reader's own upload: never blocked.
		const image = file.getHTML(!file.owner, true);
		imageWrapper.classList.add("imgfit", "centeritem");
		imageWrapper.appendChild(image);

		let scale = 1;
		let translateX = 0;
		let translateY = 0;
		let moved = false;
		const moveThreshold = 10;
		const pointers = new Map<number, {x: number; y: number; startX: number; startY: number}>();
		let initialDistance = 0;
		let pinchStartScale = 1;
		let downOnImage = false;

		const imageElement = imageWrapper.querySelector("img");
		if (imageElement) {
			imageElement.draggable = false;
			imageElement.ondragstart = (e) => e.preventDefault();
		}
		let baseWidth = 0;
		let baseHeight = 0;
		const refreshBaseSize = () => {
			if (!imageElement) return;
			const rect = imageElement.getBoundingClientRect();
			baseWidth = rect.width;
			baseHeight = rect.height;
		};
		const clampTranslate = () => {
			if (!baseWidth || !baseHeight) return;
			const rect = imageWrapper.getBoundingClientRect();
			const maxX = Math.max(0, (baseWidth * scale - rect.width) / 2);
			const maxY = Math.max(0, (baseHeight * scale - rect.height) / 2);
			translateX = Math.min(maxX, Math.max(-maxX, translateX));
			translateY = Math.min(maxY, Math.max(-maxY, translateY));
		};
		const updateTransform = () => {
			if (!imageElement) return;
			clampTranslate();
			imageElement.style.transform = `translate(${translateX}px, ${translateY}px) scale(${scale})`;
		};

		const reset = () => {
			scale = 1;
			translateX = 0;
			translateY = 0;
			refreshBaseSize();
			updateTransform();
		};

		const getDistance = (a: {x: number; y: number}, b: {x: number; y: number}) =>
			Math.hypot(a.x - b.x, a.y - b.y);

		imageWrapper.onwheel = (event) => {
			event.preventDefault();
			const delta = Math.sign(event.deltaY) * -0.15;
			const oldScale = scale;
			scale = Math.max(1, Math.min(10, scale + delta));
			if (!imageElement || scale === oldScale) return;
			const rect = imageWrapper.getBoundingClientRect();
			const offsetX = event.clientX - rect.left - rect.width / 2;
			const offsetY = event.clientY - rect.top - rect.height / 2;
			translateX -= offsetX * (scale / oldScale - 1);
			translateY -= offsetY * (scale / oldScale - 1);
			updateTransform();
		};

		imageWrapper.onpointerdown = (event) => {
			if (event.button !== 0 && event.pointerType !== "touch") return;
			pointers.set(event.pointerId, {
				x: event.clientX,
				y: event.clientY,
				startX: event.clientX,
				startY: event.clientY,
			});
			downOnImage = imageWrapper.contains(event.target as Node) && event.target !== imageWrapper;
			imageWrapper.setPointerCapture(event.pointerId);
			moved = false;
			if (pointers.size === 2) {
				const [a, b] = Array.from(pointers.values());
				initialDistance = getDistance(a, b);
				pinchStartScale = scale;
			}
			imageWrapper.classList.add("dragging");
		};

		imageWrapper.onpointermove = (event) => {
			if (!pointers.has(event.pointerId)) return;
			event.preventDefault();
			const previous = pointers.get(event.pointerId)!;
			const dx = event.clientX - previous.x;
			const dy = event.clientY - previous.y;
			pointers.set(event.pointerId, {
				x: event.clientX,
				y: event.clientY,
				startX: previous.startX,
				startY: previous.startY,
			});
			if (pointers.size === 2) {
				const [a, b] = Array.from(pointers.values());
				const currentDistance = getDistance(a, b);
				if (initialDistance > 0) {
					const newScale = Math.max(
						1,
						Math.min(10, pinchStartScale * (currentDistance / initialDistance)),
					);
					if (newScale !== scale && imageElement) {
						const rect = imageWrapper.getBoundingClientRect();
						const center = {x: (a.x + b.x) / 2, y: (a.y + b.y) / 2};
						const offsetX = center.x - rect.left - rect.width / 2;
						const offsetY = center.y - rect.top - rect.height / 2;
						translateX -= offsetX * (newScale / scale - 1);
						translateY -= offsetY * (newScale / scale - 1);
						scale = newScale;
						updateTransform();
					}
				}
				moved = true;
			} else if (pointers.size === 1) {
				const start = pointers.get(event.pointerId)!;
				if (
					Math.hypot(event.clientX - start.startX, event.clientY - start.startY) > moveThreshold
				) {
					moved = true;
				}
				if (scale > 1) {
					translateX += dx;
					translateY += dy;
					updateTransform();
				}
			}
		};

		imageWrapper.onpointerup = (event) => {
			if (event.pointerId) {
				imageWrapper.releasePointerCapture(event.pointerId);
			}
			pointers.delete(event.pointerId);
			imageWrapper.classList.remove("dragging");
		};

		imageWrapper.onpointercancel = () => {
			pointers.clear();
			imageWrapper.classList.remove("dragging");
		};

		imageWrapper.addEventListener("click", (event) => {
			if (moved || downOnImage) {
				event.stopPropagation();
			}
		});

		imageWrapper.ondblclick = () => {
			if (scale > 1) {
				reset();
			} else {
				scale = 2;
				updateTransform();
			}
		};

		if (imageElement) {
			imageElement.addEventListener("load", () => {
				reset();
			});
			if (imageElement.complete) {
				reset();
			}
		}

		return imageWrapper;
	}
	show() {
		this.background = document.createElement("div");
		this.background.classList.add("background");
		const close = document.createElement("span");
		close.classList.add("imgClose", "svgicon", "svg-x");
		close.onclick = (event) => {
			event.stopImmediatePropagation();
			this.hide();
		};
		let cur = this.makeHTML();
		this.redraw = () => {
			cur.remove();
			cur = this.makeHTML();
			if (this.background) {
				this.background.appendChild(cur);
				// A Load tap removed the focused button: keep the viewer's keys (arrows, Escape) live.
				if (!this.background.contains(document.activeElement)) this.background.focus();
			}
		};
		this.background.appendChild(close);
		if (this.files.length !== 1) {
			const right = document.createElement("span");
			right.classList.add("rightArrow", "svg-intoMenu");
			right.onclick = (e) => {
				e.preventDefault();
				e.stopImmediatePropagation();
				this.index++;
				this.index %= this.files.length;
				this.redraw?.();
			};

			const left = document.createElement("span");
			left.onclick = (e) => {
				e.preventDefault();
				e.stopImmediatePropagation();
				this.index += this.files.length - 1;
				this.index %= this.files.length;
				this.redraw?.();
			};
			left.classList.add("leftArrow", "svg-leftArrow");
			this.background.append(right, left);
			this.background.addEventListener("keydown", (e) => {
				if (e.key === "ArrowRight") {
					e.preventDefault();
					e.stopImmediatePropagation();
					right.click();
				}
				if (e.key === "ArrowLeft") {
					e.preventDefault();
					e.stopImmediatePropagation();
					left.click();
				}
			});
		}

		this.background.appendChild(cur);
		this.background.onclick = (event) => {
			if (event.target === this.background || event.target === cur) {
				this.hide();
			}
		};
		this.background.onkeydown = (e) => {
			if (e.key === "Escape") {
				this.hide();
			}
		};
		document.body.append(this.background);
		this.background.setAttribute("tabindex", "0");
		this.background.focus();
	}
	hide() {
		if (this.background) {
			removeAni(this.background);
		}
	}
}
export {ImagesDisplay};
