// No imports on purpose: modules on both sides of the app's import cycles use this; importing utils.ts from them shifts evaluation order (TASK-78).

type RecoveryEntry =
	| {
			kind: "replace";
			imgRef: WeakRef<HTMLImageElement>;
			replacementRef: WeakRef<HTMLElement>;
			originalSrc: string;
			fallback: () => HTMLElement | void;
			probing: boolean;
	  }
	| {
			kind: "inplace";
			imgRef: WeakRef<HTMLImageElement>;
			originalSrc: string;
			unhide: boolean;
			fallback: () => HTMLElement | void;
			probing: boolean;
	  }
	| {
			kind: "removed";
			imgRef: WeakRef<HTMLImageElement>;
			parentRef: WeakRef<Element>;
			nextRef?: WeakRef<ChildNode>;
			originalSrc: string;
			fallback: () => HTMLElement | void;
			probing: boolean;
	  };

const recoveryEntries = new Set<RecoveryEntry>();
let onlineListenerInstalled = false;

function restoreSrc(img: HTMLImageElement, originalSrc: string) {
	const safe = img as HTMLImageElement & {setSrcs?: (src: string) => void};
	if (typeof safe.setSrcs === "function") {
		safe.setSrcs(originalSrc);
	} else {
		img.removeAttribute("src");
		img.src = originalSrc;
	}
}

function handleOnline() {
	for (const entry of [...recoveryEntries]) {
		const img = entry.imgRef.deref();
		if (!img) {
			recoveryEntries.delete(entry);
			continue;
		}
		if (entry.kind === "replace") {
			const replacement = entry.replacementRef.deref();
			if (!replacement) {
				recoveryEntries.delete(entry);
				continue;
			}
			if (!replacement.isConnected) continue;
		} else if (entry.kind === "inplace") {
			if (!img.isConnected) continue;
		} else {
			const parent = entry.parentRef.deref();
			if (!parent) {
				recoveryEntries.delete(entry);
				continue;
			}
			if (!parent.isConnected || img.isConnected) continue;
		}
		if (entry.probing) continue;
		entry.probing = true;
		const probe = new Image();
		probe.decoding = "async";
		probe.onload = () => {
			entry.probing = false;
			if (!recoveryEntries.has(entry)) return;
			const liveImg = entry.imgRef.deref();
			if (!liveImg) {
				recoveryEntries.delete(entry);
				return;
			}
			if (entry.kind === "replace") {
				const replacement = entry.replacementRef.deref();
				if (!replacement || !replacement.isConnected) {
					recoveryEntries.delete(entry);
					return;
				}
				const label = replacement.getAttribute("aria-label");
				if (label !== null && liveImg.hasAttribute("aria-label")) {
					liveImg.setAttribute("aria-label", label);
				}
				restoreSrc(liveImg, entry.originalSrc);
				replacement.replaceWith(liveImg);
			} else if (entry.kind === "inplace") {
				if (!liveImg.isConnected) {
					recoveryEntries.delete(entry);
					return;
				}
				if (entry.unhide) liveImg.hidden = false;
				restoreSrc(liveImg, entry.originalSrc);
			} else {
				const parent = entry.parentRef.deref();
				if (!parent || !parent.isConnected) {
					recoveryEntries.delete(entry);
					return;
				}
				if (!liveImg.isConnected) {
					restoreSrc(liveImg, entry.originalSrc);
					const next = entry.nextRef?.deref();
					if (next && next.parentNode === parent) parent.insertBefore(liveImg, next);
					else parent.appendChild(liveImg);
				}
			}
			recoveryEntries.delete(entry);
			onImgBroken(liveImg, entry.fallback);
		};
		probe.onerror = () => {
			entry.probing = false;
		};
		probe.src = entry.originalSrc;
	}
}

function registerRecovery(entry: RecoveryEntry) {
	recoveryEntries.add(entry);
	if (!onlineListenerInstalled && typeof window !== "undefined") {
		onlineListenerInstalled = true;
		window.addEventListener("online", handleOnline);
	}
}

/**
 * When `img` fails to load (the CDN deleted the file, or the network failed), run `fallback` once.
 * A fallback that returns an element replaces `img` in place; one that returns nothing has handled
 * it itself (swapped the src, removed the img). Only the first error counts, so a fallback src that
 * also fails can't loop. Unless `{recover: false}` is passed, the original URL is probed again on
 * `window` `"online"` and restored in place when it loads.
 */
export function onImgBroken(
	img: HTMLImageElement,
	fallback: () => HTMLElement | void,
	opts?: {recover?: boolean},
): void {
	img.addEventListener(
		"error",
		() => {
			const originalSrc = img.currentSrc || img.src;
			const wasHidden = img.hidden;
			const parent = img.parentNode;
			const nextSibling = img.nextSibling;
			const replacement = fallback();
			if (replacement && parent) {
				img.replaceWith(replacement);
				if (opts?.recover !== false && originalSrc) {
					registerRecovery({
						kind: "replace",
						imgRef: new WeakRef(img),
						replacementRef: new WeakRef(replacement),
						originalSrc,
						fallback,
						probing: false,
					});
				}
				return;
			}
			if (opts?.recover === false || !originalSrc) return;
			if (img.isConnected) {
				const unhide = !wasHidden && Boolean(img.hidden);
				if (unhide || img.src !== originalSrc) {
					registerRecovery({
						kind: "inplace",
						imgRef: new WeakRef(img),
						originalSrc,
						unhide,
						fallback,
						probing: false,
					});
				}
			} else if (parent instanceof Element && parent.isConnected) {
				registerRecovery({
					kind: "removed",
					imgRef: new WeakRef(img),
					parentRef: new WeakRef(parent),
					nextRef: nextSibling ? new WeakRef(nextSibling) : undefined,
					originalSrc,
					fallback,
					probing: false,
				});
			}
		},
		{once: true},
	);
}
