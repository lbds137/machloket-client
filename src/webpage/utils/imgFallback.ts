// No imports on purpose: modules on both sides of the app's import cycles use this; importing utils.ts from them shifts evaluation order (TASK-78).

const MAX_RECOVERY_PROBES = 5;

type RecoveryEntry =
	| {
			kind: "replace";
			anchorRef: WeakRef<HTMLElement>;
			originalSrc: string;
			probing: boolean;
			failures: number;
	  }
	| {
			kind: "inplace";
			anchorRef: WeakRef<HTMLImageElement>;
			originalSrc: string;
			fallbackSrc: string | undefined;
			unhide: boolean;
			probing: boolean;
			failures: number;
	  }
	| {
			kind: "removed";
			anchorRef: WeakRef<Element>;
			nextRef?: WeakRef<ChildNode>;
			originalSrc: string;
			probing: boolean;
			failures: number;
	  };

type EntryData = {
	img: HTMLImageElement;
	fallback: () => HTMLElement | void;
};

const recoveryEntries = new Set<RecoveryEntry>();
const anchorData = new WeakMap<object, Map<RecoveryEntry, EntryData>>();
const finalizer =
	typeof FinalizationRegistry === "function"
		? new FinalizationRegistry<RecoveryEntry>((entry) => {
				recoveryEntries.delete(entry);
			})
		: undefined;
let onlineListenerInstalled = false;

function dropEntry(entry: RecoveryEntry, anchor?: object) {
	recoveryEntries.delete(entry);
	finalizer?.unregister(entry);
	if (!anchor) return;
	const entries = anchorData.get(anchor);
	if (!entries) return;
	entries.delete(entry);
	if (entries.size === 0) anchorData.delete(anchor);
}

function restoreSrc(img: HTMLImageElement, originalSrc: string) {
	img.removeAttribute("src");
	const safe = img as HTMLImageElement & {setSrcs?: (src: string) => void};
	if (typeof safe.setSrcs === "function") {
		safe.setSrcs(originalSrc);
	} else {
		img.src = originalSrc;
	}
}

function isStillInFallbackState(entry: RecoveryEntry, img: HTMLImageElement): boolean {
	if (entry.kind !== "inplace") return true;
	if (entry.unhide && !img.hidden) return false;
	if (entry.fallbackSrc !== undefined && img.src !== entry.fallbackSrc) return false;
	return true;
}

function handleOnline() {
	for (const entry of [...recoveryEntries]) {
		const anchor = entry.anchorRef.deref();
		const data = anchor ? anchorData.get(anchor)?.get(entry) : undefined;
		if (!anchor || !data) {
			dropEntry(entry, anchor);
			continue;
		}
		const img = data.img;
		if (entry.kind === "replace") {
			if (!anchor.isConnected) continue;
		} else if (entry.kind === "inplace") {
			if (!img.isConnected) continue;
			if (!isStillInFallbackState(entry, img)) {
				dropEntry(entry, anchor);
				continue;
			}
		} else {
			if (!anchor.isConnected || img.isConnected) continue;
		}
		if (entry.probing) continue;
		entry.probing = true;
		const probe = new Image();
		probe.decoding = "async";
		if (img.crossOrigin) probe.crossOrigin = img.crossOrigin;
		probe.onload = () => {
			entry.probing = false;
			if (!recoveryEntries.has(entry)) return;
			const liveAnchor = entry.anchorRef.deref();
			const liveData = liveAnchor ? anchorData.get(liveAnchor)?.get(entry) : undefined;
			if (!liveAnchor || !liveData) {
				dropEntry(entry, liveAnchor);
				return;
			}
			const liveImg = liveData.img;
			if (entry.kind === "replace") {
				const replacement = liveAnchor as HTMLElement;
				if (!replacement.isConnected) {
					dropEntry(entry, replacement);
					return;
				}
				const label = replacement.getAttribute("aria-label");
				if (label !== null && liveImg.hasAttribute("aria-label")) {
					liveImg.setAttribute("aria-label", label);
				}
				restoreSrc(liveImg, entry.originalSrc);
				replacement.replaceWith(liveImg);
			} else if (entry.kind === "inplace") {
				if (!liveImg.isConnected || !isStillInFallbackState(entry, liveImg)) {
					dropEntry(entry, liveAnchor);
					return;
				}
				if (entry.unhide) liveImg.hidden = false;
				restoreSrc(liveImg, entry.originalSrc);
			} else {
				const parent = liveAnchor as Element;
				if (!parent.isConnected) {
					dropEntry(entry, parent);
					return;
				}
				if (!liveImg.isConnected) {
					restoreSrc(liveImg, entry.originalSrc);
					const next = entry.nextRef?.deref();
					if (next && next.parentNode === parent) parent.insertBefore(liveImg, next);
					else parent.appendChild(liveImg);
				}
			}
			dropEntry(entry, liveAnchor);
			onImgBroken(liveImg, liveData.fallback);
		};
		probe.onerror = () => {
			entry.probing = false;
			entry.failures++;
			if (entry.failures >= MAX_RECOVERY_PROBES) {
				dropEntry(entry, entry.anchorRef.deref());
			}
		};
		probe.src = entry.originalSrc;
	}
}

function registerRecovery(
	anchor: HTMLElement | Element,
	entry: RecoveryEntry,
	img: HTMLImageElement,
	fallback: () => HTMLElement | void,
) {
	recoveryEntries.add(entry);
	let entries = anchorData.get(anchor);
	if (!entries) {
		entries = new Map();
		anchorData.set(anchor, entries);
	}
	entries.set(entry, {img, fallback});
	finalizer?.register(anchor, entry, entry);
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
			const wasPending = Boolean((img as {isPendingSource?: () => boolean}).isPendingSource?.());
			const parent = img.parentNode;
			const nextSibling = img.nextSibling;
			const replacement = fallback();
			if (replacement && parent) {
				img.replaceWith(replacement);
				if (opts?.recover !== false && originalSrc) {
					registerRecovery(
						replacement,
						{
							kind: "replace",
							anchorRef: new WeakRef(replacement),
							originalSrc,
							probing: false,
							failures: 0,
						},
						img,
						fallback,
					);
				}
				return;
			}
			if (opts?.recover === false || !originalSrc) return;
			if (img.isConnected) {
				const unhide = !wasHidden && Boolean(img.hidden);
				const becamePending =
					!wasPending && Boolean((img as {isPendingSource?: () => boolean}).isPendingSource?.());
				if (unhide || becamePending || img.src !== originalSrc) {
					registerRecovery(
						img,
						{
							kind: "inplace",
							anchorRef: new WeakRef(img),
							originalSrc,
							// Async `setSrcs` hasn't committed a URL yet, so skip `fallbackSrc` equality checks.
							fallbackSrc: becamePending ? undefined : img.src,
							unhide,
							probing: false,
							failures: 0,
						},
						img,
						fallback,
					);
				}
			} else if (parent instanceof Element && parent.isConnected) {
				registerRecovery(
					parent,
					{
						kind: "removed",
						anchorRef: new WeakRef(parent),
						nextRef: nextSibling ? new WeakRef(nextSibling) : undefined,
						originalSrc,
						probing: false,
						failures: 0,
					},
					img,
					fallback,
				);
			}
		},
		{once: true},
	);
}
