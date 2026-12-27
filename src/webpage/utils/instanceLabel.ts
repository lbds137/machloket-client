/**
 * What a page may show for a link's `?instance=`: the host of an http(s) address, or the host of
 * a listed instance's address when the value is that instance's name (`names`: lowercased name →
 * URL, as utils' getStringURLMap). Anything else is undefined: whoever writes the link writes
 * `?instance=`, so its raw text would let a link put any sentence on the page.
 */
export function instanceLabel(
	well: string,
	names: ReadonlyMap<string, string>,
): string | undefined {
	return hostOf(well) ?? hostOf(names.get(well.trim().toLowerCase()));
}

/**
 * As instanceLabel, but with the path when there is one ("host/tenant"): two instances can share
 * a host, and the path is what tells them apart. Never the query, fragment or userinfo.
 */
export function instanceAddress(
	well: string,
	names: ReadonlyMap<string, string>,
): string | undefined {
	const url = hostOf(well) ? well : names.get(well.trim().toLowerCase());
	const host = hostOf(url);
	if (!url || !host) return undefined;
	const path = new URL(url).pathname.replace(/\/+$/, "");
	// Percent-encoded, so no spaces; capped so a link can't fill the card with it.
	return host + (path.length > 48 ? path.slice(0, 48) + "…" : path);
}

function hostOf(url: string | undefined): string | undefined {
	if (!url || !URL.canParse(url)) return undefined;
	const parsed = new URL(url);
	// data:, javascript: and the like parse with an empty host.
	if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return undefined;
	return parsed.host || undefined;
}
