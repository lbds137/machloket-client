import {trySetItem} from "./trySetItem.js";

/** Where the composer keeps unsent drafts: one map, keyed `<account uid>:<channel id>`. */
export const DRAFT_STORAGE_KEY = "channelDraftsV1";

/**
 * Drops one account's drafts (it's being removed from this device). A uid holds colons (it
 * ends in the instance's URL), and another account's uid can start with this one's (the same
 * host on another port), so a key is this account's only when what follows the uid and its
 * colon is a bare channel id. A store that can't be read or rewritten is dropped whole: it may
 * hold this account's drafts, and nothing can read it back anyway.
 */
export function forgetDrafts(uid: string) {
	try {
		const raw = localStorage.getItem(DRAFT_STORAGE_KEY);
		if (raw === null) return;
		let drafts: unknown;
		try {
			drafts = JSON.parse(raw);
		} catch {}
		if (drafts && typeof drafts === "object" && !Array.isArray(drafts)) {
			const prefix = uid + ":";
			const kept = Object.entries(drafts).filter(
				([key]) => !key.startsWith(prefix) || key.slice(prefix.length).includes(":"),
			);
			if (trySetItem(DRAFT_STORAGE_KEY, JSON.stringify(Object.fromEntries(kept)))) return;
		}
		localStorage.removeItem(DRAFT_STORAGE_KEY);
	} catch (error) {
		// Where storage is blocked, reaching it throws: there are no drafts stored either.
		console.error(error);
	}
}
