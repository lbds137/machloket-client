import {expect, it} from "vitest";
import {prunePrecacheTree, type PrecacheTree} from "./precacheManifest";

function sampleDistTree(): PrecacheTree {
	return {
		_headers: "_headers",
		_redirects: "_redirects",
		"404.html": "404.html",
		"app.html": "app.html",
		"index.html": "index.html",
		"invite.html": "invite.html",
		"login.html": "login.html",
		"register.html": "register.html",
		"reset.html": "reset.html",
		"template.html": "template.html",
		"style.css": "style.css",
		"emoji.bin": "emoji.bin",
		"instances.json": "instances.json",
		"manifest.json": "manifest.json",
		"custom-badges.json": "custom-badges.json",
		"favicon.ico": "favicon.ico",
		"logo.svg": "logo.svg",
		"logo.webp": "logo.webp",
		getupdates: "getupdates",
		"files.json": "files.json",
		"robots.txt": "robots.txt",
		"sitemap.xml": "sitemap.xml",
		"service.js": "service.js",
		"service.js.map": "service.js.map",
		emoji: {
			"BlobmojiCompat.ttf": "BlobmojiCompat.ttf",
			"NotoColorEmoji-Regular.ttf": "NotoColorEmoji-Regular.ttf",
			"OpenMoji-color-glyf_colr_0.woff2": "OpenMoji-color-glyf_colr_0.woff2",
			"Twemoji-16.0.1.ttf": "Twemoji-16.0.1.ttf",
			"OFL.txt": "OFL.txt",
		},
		home: {
			"SS1.webp": "SS1.webp",
			"SS2.webp": "SS2.webp",
		},
		features: {
			"mobile-view.webp": "mobile-view.webp",
		},
		assets: {
			"localuser-abc.js": "localuser-abc.js",
			"localuser-abc.js.map": "localuser-abc.js.map",
			"en-abc.json": "en-abc.json",
			"Commissioner-Regular.ttf": "Commissioner-Regular.ttf",
		},
		audio: {"index.html": "index.html"},
		brand: {"icon-192.png": "icon-192.png"},
		icons: {"gear.svg": "gear.svg"},
		oauth2: {"authorize.html": "authorize.html"},
	};
}

it("excludes optional emoji fonts, marketing screenshots, host config, crawler files, and SW meta files (TASK-42)", () => {
	const pruned = prunePrecacheTree(sampleDistTree());
	for (const excluded of [
		"_headers",
		"_redirects",
		"emoji",
		"home",
		"features",
		"getupdates",
		"files.json",
		"service.js",
		"service.js.map",
		"robots.txt",
		"sitemap.xml",
	]) {
		expect(pruned).not.toHaveProperty(excluded);
	}
});

it("keeps core app shells, bundles, assets, icons, audio, brand, and oauth2 in the precache tree", () => {
	const pruned = prunePrecacheTree(sampleDistTree());
	expect(pruned["app.html"]).toBe("app.html");
	expect(pruned["index.html"]).toBe("index.html");
	expect(pruned["style.css"]).toBe("style.css");
	expect(pruned["emoji.bin"]).toBe("emoji.bin");
	expect(pruned["manifest.json"]).toBe("manifest.json");
	expect(pruned["assets"]).toEqual({
		"localuser-abc.js": "localuser-abc.js",
		"localuser-abc.js.map": "localuser-abc.js.map",
		"en-abc.json": "en-abc.json",
		"Commissioner-Regular.ttf": "Commissioner-Regular.ttf",
	});
	expect(pruned["icons"]).toEqual({"gear.svg": "gear.svg"});
	expect(pruned["brand"]).toEqual({"icon-192.png": "icon-192.png"});
	expect(pruned["audio"]).toEqual({"index.html": "index.html"});
	expect(pruned["oauth2"]).toEqual({"authorize.html": "authorize.html"});
});

it("does not mutate the input tree", () => {
	const input = sampleDistTree();
	prunePrecacheTree(input);
	expect(input).toHaveProperty("emoji");
	expect(input).toHaveProperty("getupdates");
});
