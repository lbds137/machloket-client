import {I18n} from "../i18n.js";
import {DEFAULT_ANIMATE_GIFS, getPreferences} from "./storage/userPreferences.js";

/** Whether the OS / user agent requests reduced motion. */
export function prefersReducedMotion(): boolean {
	return (
		typeof window !== "undefined" &&
		typeof window.matchMedia === "function" &&
		window.matchMedia("(prefers-reduced-motion: reduce)").matches
	);
}

/** OS `prefers-reduced-motion: reduce` makes `"always"` behave as `"hover"` — GIFs stay still
 * until hovered or keyboard-focused — for both `gifv` videos and animated images. Sampled when
 * each media element is built; live OS toggles take effect when messages re-render. */
export function effectiveAnimateMode(mode: string): string {
	return mode === "always" && prefersReducedMotion() ? "hover" : mode;
}

/** Reads the raw animation preference (`"always" | "hover" | "never"`). Wrapped on an object so
 * tests can stub it without mutating shared `localStorage` across concurrent browser test files. */
export const animatePrefs = {
	async getMode(type: "gif" | "icon"): Promise<string> {
		try {
			const prefs = await getPreferences();
			return (type === "gif" ? prefs.animateGifs : prefs.animateIcons) || DEFAULT_ANIMATE_GIFS;
		} catch {
			return DEFAULT_ANIMATE_GIFS;
		}
	},
};

/** Per-GIF pause/play toggle button for autoplaying GIFs (WCAG 2.2.2). */
export function createGifPauseButton(onToggle: (paused: boolean) => void): {
	button: HTMLButtonElement;
	setPaused: (paused: boolean) => void;
} {
	const button = document.createElement("button");
	button.type = "button";
	button.classList.add("gifPauseBtn");
	const icon = document.createElement("span");
	icon.setAttribute("aria-hidden", "true");
	button.append(icon);

	let paused = false;
	const sync = () => {
		const label = paused ? I18n.media.playGif() : I18n.media.pauseGif();
		button.setAttribute("aria-label", label);
		button.title = label;
		icon.className = paused ? "svg-play" : "svg-pause";
	};
	sync();

	button.addEventListener("click", (e) => {
		e.stopPropagation();
		paused = !paused;
		sync();
		onToggle(paused);
	});

	return {
		button,
		setPaused: (next: boolean) => {
			if (paused === next) return;
			paused = next;
			sync();
		},
	};
}
