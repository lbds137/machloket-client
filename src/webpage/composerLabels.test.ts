import {expect, it, onTestFinished} from "vitest";
import {I18n} from "./i18n";
// @ts-expect-error Vite's ?raw import; its vite/client types aren't loaded here
import appHtml from "./app.html?raw";

it("the composer's buttons are named in the app's language", async () => {
	onTestFinished(async () => {
		document.body.replaceChildren();
		await I18n.create("en");
	});
	const page = new DOMParser().parseFromString(appHtml, "text/html");
	document.body.append(page.querySelector("#realbox")!);
	const name = (id: string) => document.getElementById(id)?.getAttribute("aria-label");

	await I18n.create("es");
	I18n.translatePage();

	expect(["upload", "gifTB", "stickerTB", "emojiTB"].map(name)).toEqual([
		"Subir archivos",
		"GIF",
		"Stickers",
		"Emojis",
	]);
	// Any other name written into the page would stay English.
	expect([...page.querySelectorAll("[aria-label]")].map((elm) => elm.id)).toEqual([]);
});
