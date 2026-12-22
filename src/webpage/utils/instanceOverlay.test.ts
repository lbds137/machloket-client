import {describe, expect, it} from "vitest";
import {envInstanceOverlay, mergeInstanceLists, servedInstanceList} from "./instanceOverlay";
import publicList from "../public/instances.json";

const own = [
	{name: "Mine", icon: "/logo.svg", description: "tailnet", url: "https://{hostname}:8443"},
	{name: "Mine (local)", icon: "/logo.svg", description: "LAN", url: "http://{hostname}:3001"},
];

describe("a deployment's own instances overlay the public list", () => {
	it("puts the overlay first, so the default pick (first by scheme) is the deployment's own", () => {
		const merged = mergeInstanceLists(publicList, own);

		expect(merged.map((i) => i.url).slice(0, 2)).toEqual([
			"https://{hostname}:8443",
			"http://{hostname}:3001",
		]);
		// The first https entry is the own instance, ahead of the public spacebar.chat.
		expect(merged.find((i) => i.url.startsWith("https:"))?.name).toBe("Mine");
	});

	it("keeps the public entries, minus any URL the overlay already lists", () => {
		const merged = mergeInstanceLists(publicList, own);

		expect(merged.map((i) => i.url)).toEqual([
			"https://{hostname}:8443",
			"http://{hostname}:3001",
			"https://spacebar.chat",
		]);
		// The overlay's description wins for the shared URL.
		expect(merged[1].name).toBe("Mine (local)");
	});

	it("a trailing slash doesn't make the same instance a second entry", () => {
		const merged = mergeInstanceLists(publicList, [{name: "Mine", url: "https://spacebar.chat/"}]);

		expect(merged.filter((i) => i.url.includes("spacebar.chat"))).toHaveLength(1);
	});

	it("with no overlay, the public list is served unchanged", () => {
		expect(mergeInstanceLists(publicList, undefined)).toEqual(publicList);
	});

	it("refuses an overlay that isn't a list of named instances with URLs", () => {
		expect(() => mergeInstanceLists(publicList, {name: "x"} as never)).toThrow();
		expect(() => mergeInstanceLists(publicList, [{name: "no url"}] as never)).toThrow();
	});
});

describe("build-time env instance overlay (MACHLOKET_DEFAULT_INSTANCE_URL)", () => {
	it("returns undefined when MACHLOKET_DEFAULT_INSTANCE_URL is unset or blank", () => {
		expect(envInstanceOverlay({})).toBeUndefined();
		expect(envInstanceOverlay({MACHLOKET_DEFAULT_INSTANCE_URL: "  "})).toBeUndefined();
	});

	it("builds a single-entry overlay with stripped trailing slash and hostname default name", () => {
		expect(
			envInstanceOverlay({MACHLOKET_DEFAULT_INSTANCE_URL: "https://api.machloket.chat/"}),
		).toEqual([
			{
				name: "api.machloket.chat",
				icon: "/logo.svg",
				url: "https://api.machloket.chat",
			},
		]);
	});

	it("keeps a path in the URL", () => {
		const env = {MACHLOKET_DEFAULT_INSTANCE_URL: "https://machloket.chat/Server/"};
		expect(envInstanceOverlay(env)?.[0].url).toBe("https://machloket.chat/Server");
	});

	it("uses explicit name and description when provided", () => {
		expect(
			envInstanceOverlay({
				MACHLOKET_DEFAULT_INSTANCE_URL: "https://api.machloket.chat",
				MACHLOKET_DEFAULT_INSTANCE_NAME: "Machloket",
				MACHLOKET_DEFAULT_INSTANCE_DESCRIPTION: "The public Machloket instance",
			}),
		).toEqual([
			{
				name: "Machloket",
				icon: "/logo.svg",
				description: "The public Machloket instance",
				url: "https://api.machloket.chat",
			},
		]);
	});

	it.each([
		["not a URL", "api.machloket.chat"],
		["non-http scheme", "javascript:alert(1)"],
		["a query string", "https://api.machloket.chat?a=1"],
		["a fragment", "https://api.machloket.chat#x"],
		["embedded credentials", "https://u:p@api.machloket.chat"],
		["whitespace", "https://api.machloket.chat /"],
	])("refuses an invalid default instance URL (%s)", (_why, url) => {
		expect(() => envInstanceOverlay({MACHLOKET_DEFAULT_INSTANCE_URL: url})).toThrow(
			/MACHLOKET_DEFAULT_INSTANCE_URL/,
		);
	});
});

describe("the list a build serves", () => {
	const env = {MACHLOKET_DEFAULT_INSTANCE_URL: "https://api.machloket.chat"};
	const urls = (list: {url: string}[]) => list.map((i) => i.url);

	it("a build that names its own server drops the public LAN entry", () => {
		expect(urls(servedInstanceList(publicList, undefined, env))).toEqual([
			"https://api.machloket.chat",
			"https://spacebar.chat",
		]);
	});

	it("a build that names no server keeps the public LAN entry", () => {
		expect(servedInstanceList(publicList, undefined, {})).toEqual(publicList);
		// An unset Docker build argument arrives as an empty string.
		const blank = {MACHLOKET_DEFAULT_INSTANCE_URL: ""};
		expect(servedInstanceList(publicList, undefined, blank)).toEqual(publicList);
		expect(urls(publicList)).toContain("http://{hostname}:3001");
	});

	it("the deployment's own {hostname} entries stay, after the environment's server", () => {
		expect(urls(servedInstanceList(publicList, own, env))).toEqual([
			"https://api.machloket.chat",
			"https://{hostname}:8443",
			"http://{hostname}:3001",
			"https://spacebar.chat",
		]);
	});

	it("the environment's entry wins a URL the file lists too, however either is spelled", () => {
		const served = servedInstanceList(
			publicList,
			[{name: "From the file", url: "https://Api.Machloket.chat:443"}],
			{
				MACHLOKET_DEFAULT_INSTANCE_URL: "HTTPS://API.machloket.chat:443/",
				MACHLOKET_DEFAULT_INSTANCE_NAME: "From the environment",
			},
		);

		expect(served.map((i) => i.name)).toEqual(["From the environment", "Spacebar"]);
		expect(served[0].url).toBe("https://api.machloket.chat");
	});
});
