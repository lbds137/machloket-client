// @ts-expect-error Vite's ?raw import; its vite/client types aren't loaded here
import appHtml from "../app.html?raw";
// @ts-expect-error Vite's ?inline import returns the stylesheet text.
import style from "../public/style.css?inline";

/** The composer as app.html ships it, in a frame `width` wide so the page's width rules apply, with
 * its transitions off. The caller removes the frame. */
export function mountComposer(width: number) {
	const frame = document.createElement("iframe");
	frame.style.cssText = `width: ${width}px; height: 640px; border: 0`;
	document.body.append(frame);
	const doc = frame.contentDocument!;
	doc.head.insertAdjacentHTML(
		"beforeend",
		`<style>${style}</style><style>* {transition: none !important}</style>`,
	);
	const page = new DOMParser().parseFromString(appHtml, "text/html");
	const composer = doc.importNode(page.querySelector(".outerTypeBox")!, true) as HTMLElement;
	doc.body.append(composer);
	return {frame, doc, composer};
}
