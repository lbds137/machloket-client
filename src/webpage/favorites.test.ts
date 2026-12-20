import {afterEach, describe, expect, it, vi} from "vitest";
import type {freq} from "./jsontypes.js";
import {captureRequests, drain} from "./test/setup";

// The app's modules import each other in cycles that evaluate correctly only in the entry's
// order (index.ts imports localuser first) — same bootstrap as guildCommands.test.ts.
await import("./localuser");
const {Favorites, MAX_FRECENCY_ENTRIES} = await import("./favorites.js");
const {Emoji} = await import("./emoji.js");
const {I18n} = await import("./i18n.js");
await I18n.done;

const API_ROOT = "http://fav.test";
const SYNC_URL = API_ROOT + "/users/@me/settings-proto/2/json";

/** A Favorites with only what startSync and saveDifs read (same Object.create pattern as
 * guildCommands.test.ts). The store matches what loadFromLocal guarantees before startSync
 * runs; lastDecay is "now" so decayScore's 12h gate skips its save path. */
function favoritesWithStore() {
	const old = {
		favoriteGifs: {gifs: {}, hideTooltip: false},
		emojiFrecency: {emojis: {}},
		emojiReactionFrecency: {emojis: {}},
		guildAndChannelFrecency: {guildAndChannels: {}},
		favorite_stickers: {sticker_ids: []},
		sticker_frecency: {stickers: {}},
		favorite_emojis: {emojis: []},
	};
	const store = {
		current: {
			gifs: {},
			emojiFrecency: {},
			emojiReactionFrecency: {},
			guildAndChannelFrecency: {},
			favorite_stickers: [],
			sticker_frecency: {},
			favorite_emojis: [],
		},
		needsSave: 0,
		lastSave: 0,
		lastDecay: Date.now(),
		old,
	};
	return Object.assign(Object.create(Favorites.prototype), {
		owner: {info: {api: API_ROOT}, headers: {}, perminfo: {favoriteStore: store}},
		emojiReactionFrecency: {},
		emojiFrecency: {},
		gifs: {},
		guildAndChannelFrecency: {},
		sticker_frecency: {},
		favorite_stickers: [],
		favorite_emojis: [],
		needsSave: 0,
		lastSave: 0,
		lastDecay: Date.now(),
		old,
	}) as InstanceType<typeof Favorites>;
}

describe("favorites startSync", () => {
	it("the fork's empty-map shape (emojiReactionFrecency {} with no emojis) syncs without throwing", async () => {
		const favorites = favoritesWithStore();
		captureRequests(SYNC_URL, () => Response.json({settings: {emojiReactionFrecency: {}}}));
		await favorites.startSync();
		expect(favorites.emojiReactFreq()).toEqual([]);
	});

	it("a null emojis map syncs without throwing", async () => {
		const favorites = favoritesWithStore();
		captureRequests(SYNC_URL, () =>
			Response.json({settings: {emojiReactionFrecency: {emojis: null}}}),
		);
		await favorites.startSync();
		expect(favorites.emojiReactFreq()).toEqual([]);
	});

	it("a null settings object syncs without throwing", async () => {
		const favorites = favoritesWithStore();
		captureRequests(SYNC_URL, () => Response.json({settings: null}));
		await favorites.startSync();
		expect(favorites.emojiReactFreq()).toEqual([]);
	});

	it("real frecency data still flows through sync", async () => {
		const favorites = favoritesWithStore();
		captureRequests(SYNC_URL, () =>
			Response.json({
				settings: {
					emojiReactionFrecency: {
						emojis: {
							probeemoji: {totalUses: 1, recentUses: ["1760000000000"], frecency: -1, score: 100},
						},
					},
				},
			}),
		);
		await favorites.startSync();
		expect(favorites.emojiReactFreq()).toEqual([
			["probeemoji", expect.objectContaining({score: 100})],
		]);
	});
});

describe("favorites merge with the server", () => {
	it("a favorite added locally survives a sync (ids, not array indexes, are compared)", () => {
		const favorites = favoritesWithStore() as unknown as {
			old: {favorite_emojis: {emojis: string[]}};
			favorite_emojis: string[];
			saveDifs: (diffs: object, save?: boolean) => void;
			getFavoriteEmojis: () => string[];
		};
		favorites.old.favorite_emojis.emojis = ["a", "b"];
		favorites.favorite_emojis = ["a", "b", "c"];

		favorites.saveDifs({favorite_emojis: {emojis: ["a", "b"]}}, false);

		expect(favorites.favorite_emojis).toEqual(["a", "b", "c"]);
	});
});

describe("favorites on reload", () => {
	it("keeps the saved favorite emojis and stickers (the next sync would read them as removed)", () => {
		const favorites = favoritesWithStore() as unknown as {
			owner: {
				perminfo: {
					favoriteStore: {current: {favorite_emojis: string[]; favorite_stickers: string[]}};
				};
			};
			loadFromLocal: () => void;
			favorite_emojis: string[];
			favorite_stickers: string[];
		};
		const store = favorites.owner.perminfo.favoriteStore;
		store.current.favorite_emojis = ["e1"];
		store.current.favorite_stickers = ["s1"];

		favorites.loadFromLocal();

		expect(favorites.favorite_emojis).toEqual(["e1"]);
		expect(favorites.favorite_stickers).toEqual(["s1"]);
	});
});

describe("favorites edits", () => {
	it("favouriting the same emoji or sticker twice keeps one", async () => {
		const favorites = favoritesWithStore();
		captureRequests(SYNC_URL, () => Response.json({settings: {}}));

		await favorites.favoriteEmoji("🦊");
		await favorites.favoriteEmoji("🦊");
		await favorites.favoriteSticker("700");
		await favorites.favoriteSticker("700");

		expect(favorites.favoriteEmojis().filter((e) => e === "🦊")).toHaveLength(1);
		const stickers = (favorites as unknown as {favorite_stickers: string[]}).favorite_stickers;
		expect(stickers.filter((s) => s === "700")).toHaveLength(1);
	});

	it("a gif favourited after a removal takes a new place, not a kept one's", async () => {
		const favorites = favoritesWithStore();
		captureRequests(SYNC_URL, () => Response.json({settings: {}}));
		const gif = {src: "s", width: 1, height: 1};

		await favorites.favoriteGif("a", gif);
		await favorites.favoriteGif("b", gif);
		await favorites.removeFavoriteGif("a");
		await favorites.favoriteGif("c", gif);

		const gifs = (favorites as unknown as {gifs: Record<string, {order: number}>}).gifs;
		const orders = Object.values(gifs).map((g) => g.order);
		expect(new Set(orders).size).toBe(orders.length);
	});

	it("a save that can't read the server's favourites first doesn't overwrite them, and doesn't throw", async () => {
		const favorites = favoritesWithStore();
		let calls = 0;
		const written = captureRequests(SYNC_URL, () =>
			calls++ === 0 ? new Response("<html>bad gateway</html>", {status: 502}) : Response.json({}),
		);

		await expect(favorites.favoriteEmoji("🦊")).resolves.toBeUndefined();

		expect(written.filter((body) => body !== undefined)).toHaveLength(0);
	});
});

describe("favorites decay", () => {
	it("a large score decays to a smaller positive score", async () => {
		const favorites = favoritesWithStore();
		Object.assign(favorites, {
			lastDecay: Date.now() - 48 * 3600 * 1000,
			emojiFrecency: {"🦊": {totalUses: 1, recentUses: [], frecency: 1, score: 3e9}},
		});

		await favorites.decayScore(false);

		const score = (favorites as unknown as {emojiFrecency: Record<string, {score: number}>})
			.emojiFrecency["🦊"].score;
		expect(score).toBeGreaterThan(0);
		expect(score).toBeLessThan(3e9);
	});

	it("an entry the server sent without a score decays to 0, not NaN", async () => {
		const favorites = favoritesWithStore();
		Object.assign(favorites, {
			lastDecay: Date.now() - 48 * 3600 * 1000,
			// Fresh recentUses keeps the entry live while its missing score normalizes to 0.
			emojiFrecency: {"🦊": {totalUses: 1, recentUses: [String(Date.now())], frecency: 1}},
		});

		await favorites.decayScore(false);

		const fox = (favorites as unknown as {emojiFrecency: Record<string, {score: number}>})
			.emojiFrecency["🦊"];
		expect(fox.score).toBe(0);
	});

	it("sticker scores decay like emoji scores", async () => {
		const favorites = favoritesWithStore();
		Object.assign(favorites, {
			lastDecay: Date.now() - 48 * 3600 * 1000,
			sticker_frecency: {"700": {totalUses: 1, recentUses: [], frecency: 1, score: 1000}},
		});

		await favorites.decayScore(false);

		const sticker = (favorites as unknown as {sticker_frecency: Record<string, {score: number}>})
			.sticker_frecency["700"];
		expect(sticker.score).toBeLessThan(1000);
	});
});

describe("emojiRecentsMerged and picker recents rail", () => {
	const savedEmojis = Emoji.emojis;

	afterEach(() => {
		Emoji.emojis = savedEmojis;
		document.querySelectorAll(".emojiPicker").forEach((e) => e.remove());
	});

	it("a reaction-only entry (no composer picks) appears in the merged accessor", async () => {
		const favorites = favoritesWithStore();
		Object.assign(favorites, {lastSave: Date.now()});
		await favorites.addReactEmoji("🔥");

		expect(favorites.emojiRecentsMerged().map(([k]) => k)).toEqual(["🔥"]);
	});

	it("a composer-only entry appears and a key present in both maps sums its weight", () => {
		const favorites = favoritesWithStore();
		const now = Date.now();
		const oneHourAgo = String(now - 3600_000);
		const fiveDaysAgo = String(now - 5 * 86_400_000);

		Object.assign(favorites, {
			emojiFrecency: {
				"🚀": {totalUses: 2, recentUses: [oneHourAgo, fiveDaysAgo], frecency: -1, score: 200},
				"🎉": {totalUses: 1, recentUses: [oneHourAgo], frecency: -1, score: 100},
				"👍": {totalUses: 1, recentUses: [oneHourAgo], frecency: -1, score: 100},
			},
			emojiReactionFrecency: {
				"👍": {totalUses: 1, recentUses: [oneHourAgo], frecency: -1, score: 100},
			},
		});

		expect(favorites.emojiRecentsMerged().map(([k]) => k)).toEqual(["👍", "🚀", "🎉"]);
	});

	it("drops the >=15 gate: 1 entry yields a non-empty list, shows the recents rail, and opens on recents", async () => {
		const favorites = favoritesWithStore();
		Object.assign(favorites, {lastSave: Date.now()});
		await favorites.addReactEmoji("🔥");

		expect(favorites.emojiRecentsMerged()).toHaveLength(1);

		Emoji.emojis = [{name: "Smileys", emojis: [{name: "grinning", emoji: "😀"}]}];
		const guild = {
			id: "g1",
			properties: {id: "g1", name: "Test Guild", icon: ""},
			emojis: [{id: "9001", name: "blob", animated: false}],
		};
		const localuser = {
			info: {api: API_ROOT, cdn: "http://cdn.test"},
			headers: {},
			guilds: [guild],
			lookingguild: guild,
			favorites,
		};

		void Emoji.emojiPicker(10, 10, localuser as never);
		const picker = document.querySelector(".emojiPicker")!;

		expect(picker.querySelector(".emojirow .svg-history")).not.toBeNull();
		expect(picker.querySelector(".emojiTitle")?.textContent).toBe(I18n.recentEmoji());
	});

	it("preserves open priority when recents is empty: first guild section > first unicode category", () => {
		const favorites = favoritesWithStore();
		Emoji.emojis = [{name: "Smileys", emojis: [{name: "grinning", emoji: "😀"}]}];
		const guild = {
			id: "g1",
			properties: {id: "g1", name: "Test Guild", icon: ""},
			emojis: [{id: "9001", name: "blob", animated: false}],
		};
		const withGuild = {
			info: {api: API_ROOT, cdn: "http://cdn.test"},
			headers: {},
			guilds: [guild],
			lookingguild: guild,
			favorites,
		};

		void Emoji.emojiPicker(10, 10, withGuild as never);
		const guildPicker = document.querySelector(".emojiPicker")!;
		expect(guildPicker.querySelector(".emojirow .svg-history")).toBeNull();
		expect(guildPicker.querySelector(".emojiTitle")?.textContent).toBe("Test Guild");
		guildPicker.remove();

		const withoutGuild = {
			info: {api: API_ROOT, cdn: "http://cdn.test"},
			headers: {},
			guilds: [],
			lookingguild: undefined,
			favorites,
		};
		void Emoji.emojiPicker(10, 10, withoutGuild as never);
		const unicodePicker = document.querySelector(".emojiPicker")!;
		expect(unicodePicker.querySelector(".emojiTitle")?.textContent).toBe("Smileys");
	});

	it("decay ordering: equal use counts (~1h old vs ~30d old) rank newer first from a today-shaped storage blob", () => {
		const favorites = favoritesWithStore();
		const now = Date.now();
		const oneHourAgo = String(now - 3600_000);
		const twoHoursAgo = String(now - 7200_000);
		const thirtyDaysAgo = String(now - 30 * 86_400_000);
		const thirtyOneDaysAgo = String(now - 31 * 86_400_000);

		const store = (
			favorites as unknown as {
				owner: {perminfo: {favoriteStore: {current: {emojiFrecency: Record<string, unknown>}}}};
			}
		).owner.perminfo.favoriteStore;
		store.current.emojiFrecency = {
			"⏳": {
				totalUses: 2,
				recentUses: [thirtyDaysAgo, thirtyOneDaysAgo],
				frecency: -1,
				score: 200,
			},
			"⚡": {
				totalUses: 2,
				recentUses: [oneHourAgo, twoHoursAgo],
				frecency: -1,
				score: 200,
			},
		};

		favorites.loadFromLocal();

		expect(favorites.emojiRecentsMerged().map(([k]) => k)).toEqual(["⚡", "⏳"]);
	});

	it("entries whose uses are all older than 90 days drop from recents (zero weight)", () => {
		const favorites = favoritesWithStore();
		const now = Date.now();
		const hundredDaysAgo = String(now - 100 * 86_400_000);
		const eightyDaysAgo = String(now - 80 * 86_400_000);

		Object.assign(favorites, {
			emojiFrecency: {
				"🦕": {
					totalUses: 3,
					recentUses: [hundredDaysAgo, hundredDaysAgo, hundredDaysAgo],
					frecency: -1,
					score: 300,
				},
				"🌱": {
					totalUses: 1,
					recentUses: [eightyDaysAgo],
					frecency: -1,
					score: 100,
				},
				"🦖": {
					totalUses: 10,
					recentUses: [hundredDaysAgo],
					frecency: -1,
					score: 100,
				},
			},
		});

		expect(favorites.emojiRecentsMerged().map(([k]) => k)).toEqual(["🌱"]);
	});

	it("a future-stamped use clamps to full weight; equal weights tie-break by totalUses", () => {
		const favorites = favoritesWithStore();
		const now = Date.now();

		Object.assign(favorites, {
			emojiFrecency: {
				"⏩": {totalUses: 1, recentUses: [String(now + 60_000)], frecency: -1, score: 100},
				// Future-stamped too: both weights clamp to exactly 1, so the totalUses
				// tie-break decides deterministically (a now-stamped seed decays below 1
				// after one millisecond and the order flips on slow machines).
				"🗿": {totalUses: 5, recentUses: [String(now + 60_000)], frecency: -1, score: 500},
			},
		});

		const merged = favorites.emojiRecentsMerged();
		// Clock skew clamps to age 0: weight exactly 1.
		expect(merged.find(([k]) => k === "⏩")?.[1].weight).toBe(1);
		expect(merged.map(([k]) => k)).toEqual(["🗿", "⏩"]);
	});

	it("emojiReactFreq ranks by decay: a newer single-use entry outranks an older heavily-used one", () => {
		const favorites = favoritesWithStore();
		const now = Date.now();
		const oneHourAgo = String(now - 3600_000);
		const twentyDaysAgo = String(now - 20 * 86_400_000);

		Object.assign(favorites, {
			emojiReactionFrecency: {
				"🐇": {totalUses: 1, recentUses: [oneHourAgo], frecency: -1, score: 100},
				"🐢": {totalUses: 5, recentUses: [twentyDaysAgo], frecency: -1, score: 500},
			},
		});

		// Under the old lifetime-score sort, 🐢 (500) beat 🐇 (100); decay flips it.
		// The accessor feeds the hover quick-reaction bar (message.ts).
		expect(favorites.emojiReactFreq().map(([k]) => k)).toEqual(["🐇", "🐢"]);
	});

	it("a foreign custom emoji (id from a guild the user is not in) never reaches the rail", async () => {
		const favorites = favoritesWithStore();
		Object.assign(favorites, {lastSave: Date.now()});
		// One reaction on someone else's custom emoji (bare snowflake id) plus a
		// normal unicode reaction.
		await favorites.addReactEmoji("999999999999999999");
		await favorites.addReactEmoji("🔥");

		Emoji.emojis = [{name: "Smileys", emojis: [{name: "grinning", emoji: "😀"}]}];
		const guild = {
			id: "g1",
			properties: {id: "g1", name: "Test Guild", icon: ""},
			emojis: [{id: "9001", name: "blob", animated: false}],
		};
		const localuser = {
			info: {api: API_ROOT, cdn: "http://cdn.test"},
			headers: {},
			guilds: [guild],
			lookingguild: guild,
			favorites,
		};

		void Emoji.emojiPicker(10, 10, localuser as never);
		const picker = document.querySelector(".emojiPicker")!;
		// Only 🔥 renders; the unresolvable id must not become a nameless Emoji
		// on the rail (picking it would insert a broken `<::id>`).
		const rail = picker.querySelectorAll(".emojiBody .emojiSelect");
		expect(rail).toHaveLength(1);
		expect(rail[0]!.textContent).toBe("🔥");
	});

	it("a guild click does not steal the search-clear restore target (recents)", async () => {
		const favorites = favoritesWithStore();
		Object.assign(favorites, {lastSave: Date.now()});
		await favorites.addReactEmoji("🔥");

		Emoji.emojis = [{name: "Smileys", emojis: [{name: "grinning", emoji: "😀"}]}];
		const guild = {
			id: "g1",
			properties: {id: "g1", name: "Test Guild", icon: ""},
			emojis: [{id: "9001", name: "blob", animated: false}],
		};
		const localuser = {
			info: {api: API_ROOT, cdn: "http://cdn.test"},
			headers: {},
			guilds: [guild],
			lookingguild: guild,
			favorites,
		};

		void Emoji.emojiPicker(10, 10, localuser as never);
		const picker = document.querySelector(".emojiPicker")!;
		// Recents open first and sit first in the rail.
		expect(picker.querySelector(".emojiTitle")?.textContent).toBe(I18n.recentEmoji());

		// The first emojiSelect in the rail is now the guild's.
		const guildSelect = picker.querySelectorAll(".emojirow .emojiSelect")[0]!;
		guildSelect.dispatchEvent(new Event("click"));
		expect(picker.querySelector(".emojiTitle")?.textContent).toBe("Test Guild");

		const search = picker.querySelector("input")!;
		search.value = "grinning";
		search.dispatchEvent(new Event("input"));
		search.value = "";
		search.dispatchEvent(new Event("input"));
		expect(picker.querySelector(".emojiTitle")?.textContent).toBe(I18n.recentEmoji());
	});

	it("clearing the search restores the section the picker opened on", async () => {
		const favorites = favoritesWithStore();
		Object.assign(favorites, {lastSave: Date.now()});
		await favorites.addReactEmoji("🔥");

		Emoji.emojis = [{name: "Smileys", emojis: [{name: "grinning", emoji: "😀"}]}];
		const guild = {
			id: "g1",
			properties: {id: "g1", name: "Test Guild", icon: ""},
			emojis: [{id: "9001", name: "blob", animated: false}],
		};
		const localuser = {
			info: {api: API_ROOT, cdn: "http://cdn.test"},
			headers: {},
			guilds: [guild],
			lookingguild: guild,
			favorites,
		};

		void Emoji.emojiPicker(10, 10, localuser as never);
		const picker = document.querySelector(".emojiPicker")!;
		const search = picker.querySelector("input")!;

		search.value = "grinning";
		search.dispatchEvent(new Event("input"));
		expect(picker.querySelector(".emojiTitle")?.textContent).toBe("");

		search.value = "";
		search.dispatchEvent(new Event("input"));
		// Recents opened first (it exists), so the cleared search returns to it —
		// not to a stale result body under an empty title.
		expect(picker.querySelector(".emojiTitle")?.textContent).toBe(I18n.recentEmoji());
	});
});

describe("favorites merge with a malformed server recentUses entry (TASK-232)", () => {
	afterEach(() => {
		vi.restoreAllMocks();
	});

	it("drops unparseable recent-use ids in the server copy on added and shared keys, keeping valid ids newest-first", () => {
		const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
		const favorites = favoritesWithStore();
		const net: Record<string, freq> = {
			added: {
				totalUses: 1,
				score: 1,
				recentUses: ["bad", "", "10", null as unknown as string],
				frecency: -1,
			},
			shared: {totalUses: 2, score: 2, recentUses: ["nope", "100"], frecency: -1},
			serverOnly: {totalUses: 1, score: 1, recentUses: ["junk", "42"], frecency: -1},
		};
		const old: Record<string, freq> = {
			shared: {totalUses: 1, score: 1, recentUses: [], frecency: -1},
		};
		const incoming: Record<string, freq> = {
			added: {totalUses: 1, score: 1, recentUses: ["5", "20"], frecency: -1},
			shared: {totalUses: 2, score: 2, recentUses: ["50"], frecency: -1},
		};

		expect(() => favorites.mixNewOldNetwork(incoming, old, net)).not.toThrow();
		expect(net.added.recentUses).toEqual(["20", "10", "5"]);
		expect(net.shared.recentUses).toEqual(["100", "50"]);
		expect(net.serverOnly.recentUses).toEqual(["42"]);
		expect(warn).toHaveBeenCalled();
	});

	it("tolerates omitted or non-array recentUses and non-object server frecency entries without throwing", () => {
		const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
		const favorites = favoritesWithStore();

		// Proto-JSON omits empty repeated fields: undefined recentUses must merge cleanly with no warning.
		const omittedNet = {
			k: {totalUses: 1, score: 10, frecency: -1},
		} as unknown as Record<string, freq>;
		const incoming: Record<string, freq> = {
			k: {totalUses: 1, score: 10, recentUses: ["5"], frecency: -1},
		};
		expect(() => favorites.mixNewOldNetwork(incoming, {}, omittedNet)).not.toThrow();
		expect(omittedNet.k.recentUses).toEqual(["5"]);
		expect(warn).not.toHaveBeenCalled();

		// Non-array recentUses and non-object server rows degrade gracefully and log a warning.
		const malformedNet = {
			nonArray: {totalUses: 1, score: 10, recentUses: "oops", frecency: -1},
			badRow: null,
			replacedRow: "corrupt",
		} as unknown as Record<string, freq>;
		const incoming2: Record<string, freq> = {
			nonArray: {totalUses: 1, score: 10, recentUses: ["9"], frecency: -1},
			replacedRow: {totalUses: 2, score: 20, recentUses: ["12"], frecency: -1},
		};
		expect(() => favorites.mixNewOldNetwork(incoming2, {}, malformedNet)).not.toThrow();
		expect(malformedNet.nonArray.recentUses).toEqual(["9"]);
		expect("badRow" in malformedNet).toBe(false);
		expect(malformedNet.replacedRow).toEqual(incoming2.replacedRow);
		expect(warn).toHaveBeenCalled();

		// Local non-object entry must not prevent sanitizing the server copy at that key.
		const localBadNet: Record<string, freq> = {
			corruptLocal: {totalUses: 1, score: 10, recentUses: ["bad", "77"], frecency: -1},
		};
		const corruptIncoming = {corruptLocal: "not-an-object"} as unknown as Record<string, freq>;
		expect(() => favorites.mixNewOldNetwork(corruptIncoming, {}, localBadNet)).not.toThrow();
		expect(localBadNet.corruptLocal.recentUses).toEqual(["77"]);
	});

	it("preserves precision past 2^53, caps merged recentUses at 20, and drops junk in emojiRecentsMerged", () => {
		const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
		const favorites = favoritesWithStore();
		const bigIds = Array.from({length: 25}, (_, i) => String(1234567890123456700n + BigInt(i)));
		const net: Record<string, freq> = {
			big: {totalUses: 25, score: 100, recentUses: bigIds.slice(0, 12), frecency: -1},
		};
		const incoming: Record<string, freq> = {
			big: {totalUses: 13, score: 100, recentUses: bigIds.slice(12), frecency: -1},
		};

		favorites.mixNewOldNetwork(incoming, {}, net);
		expect(net.big.recentUses).toHaveLength(20);
		expect(net.big.recentUses[0]).toBe("1234567890123456724");
		expect(net.big.recentUses[19]).toBe("1234567890123456705");
		expect(warn).not.toHaveBeenCalled();

		// emojiRecentsMerged uses the same bigint parser: junk like "", null, "1e3" is dropped
		// instead of coerced to "0"/"1000", and >2^53 ids keep exact precision without warning.
		const now = String(Date.now());
		const largeId = "1234567890123456789";
		Object.assign(favorites, {
			emojiFrecency: {
				"🔥": {
					totalUses: 2,
					recentUses: [now, "", null as unknown as string, "1e3", "bad"],
					frecency: -1,
					score: 200,
				},
			},
			emojiReactionFrecency: {
				"🔥": {totalUses: 1, recentUses: [largeId], frecency: -1, score: 100},
			},
		});
		const merged = favorites.emojiRecentsMerged();
		expect(merged).toHaveLength(1);
		expect(merged[0][1].recentUses).toEqual([largeId, now]);
		expect(warn).not.toHaveBeenCalled();
	});

	it("saveNetwork syncs and PATCHes instead of stalling when a server frecency entry carries a bad recent-use id", async () => {
		const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
		const favorites = favoritesWithStore() as unknown as {
			old: {sticker_frecency: {stickers: Record<string, freq>}};
			sticker_frecency: Record<string, freq>;
			needsSave: number;
			saveNetwork: () => Promise<void>;
		};
		favorites.old.sticker_frecency.stickers = {
			y: {totalUses: 1, recentUses: ["1760000000000"], frecency: -1, score: 10},
		};
		favorites.sticker_frecency = {
			y: {totalUses: 2, recentUses: ["1760000001000"], frecency: -1, score: 20},
		};
		let calls = 0;
		const bodies = captureRequests(SYNC_URL, () => {
			calls++;
			if (calls === 1)
				return Response.json({
					settings: {
						sticker_frecency: {
							stickers: {
								y: {
									totalUses: 1,
									recentUses: ["bad", "1760000000500"],
									frecency: -1,
									score: 10,
								},
							},
						},
					},
				});
			return new Response(null, {status: 200});
		});

		await favorites.saveNetwork();

		expect(calls).toBe(2); // GET + PATCH both ran
		expect(favorites.needsSave).toBe(0);
		expect(favorites.sticker_frecency.y.recentUses).toEqual(["1760000001000", "1760000000500"]);
		expect(favorites.sticker_frecency.y.totalUses).toBe(2);
		const patchBody = bodies[1] as {
			settings: {sticker_frecency: {stickers: {y: {recentUses: string[]}}}};
		};
		expect(patchBody.settings.sticker_frecency.stickers.y.recentUses).toEqual([
			"1760000001000",
			"1760000000500",
		]);
		expect(warn).toHaveBeenCalled();
	});

	it("normalizes omitted recentUses on unmerged server rows quietly and keeps add* working (TASK-236)", async () => {
		const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
		const favorites = favoritesWithStore();
		const maps = favorites as unknown as {
			emojiFrecency: Record<string, freq>;
			sticker_frecency: Record<string, freq>;
			emojiReactionFrecency: Record<string, freq>;
			guildAndChannelFrecency: Record<string, freq>;
		};
		favorites.lastSave = Date.now();

		const net = {
			serverOnly: {totalUses: 2, score: 200, frecency: -1},
		} as unknown as Record<string, freq>;
		expect(() => favorites.mixNewOldNetwork({}, {}, net)).not.toThrow();
		expect(net.serverOnly.recentUses).toEqual([]);
		expect(warn).not.toHaveBeenCalled();

		// End-to-end via saveDifs + all four add* helpers with omitted server recentUses.
		favorites.saveDifs(
			{
				emojiFrecency: {emojis: {e1: {totalUses: 1, score: 100, frecency: -1} as freq}},
				sticker_frecency: {stickers: {s1: {totalUses: 1, score: 100, frecency: -1} as freq}},
				emojiReactionFrecency: {emojis: {r1: {totalUses: 1, score: 100, frecency: -1} as freq}},
				guildAndChannelFrecency: {
					guildAndChannels: {c1: {totalUses: 1, score: 100, frecency: -1} as freq},
				},
			},
			false,
		);

		await favorites.addEmoji("e1");
		await favorites.addStickerFreq("s1");
		await favorites.addReactEmoji("r1");
		await favorites.addChannelGuild("c1");

		expect(maps.emojiFrecency.e1.recentUses).toHaveLength(1);
		expect(maps.emojiFrecency.e1.totalUses).toBe(2);
		expect(maps.sticker_frecency.s1.recentUses).toHaveLength(1);
		expect(maps.sticker_frecency.s1.totalUses).toBe(2);
		expect(maps.emojiReactionFrecency.r1.recentUses).toHaveLength(1);
		expect(maps.emojiReactionFrecency.r1.totalUses).toBe(2);
		expect(maps.guildAndChannelFrecency.c1.recentUses).toHaveLength(1);
		expect(maps.guildAndChannelFrecency.c1.totalUses).toBe(2);
		expect(warn).not.toHaveBeenCalled();
	});

	it("add* tolerates pre-existing local entries with omitted or non-array recentUses (TASK-236)", async () => {
		const favorites = favoritesWithStore();
		const maps = favorites as unknown as {
			emojiFrecency: Record<string, freq>;
			sticker_frecency: Record<string, freq>;
			emojiReactionFrecency: Record<string, freq>;
			guildAndChannelFrecency: Record<string, freq>;
		};
		favorites.lastSave = Date.now();
		maps.emojiFrecency.localMissing = {totalUses: 3, score: 300, frecency: -1} as freq;
		maps.sticker_frecency.localBad = {
			totalUses: 1,
			score: 100,
			recentUses: "oops" as unknown as string[],
			frecency: -1,
		};
		maps.emojiReactionFrecency.corrupt = null as unknown as freq;
		maps.guildAndChannelFrecency.localChan = {totalUses: 2, score: 200, frecency: -1} as freq;

		await favorites.addEmoji("localMissing");
		await favorites.addStickerFreq("localBad");
		await favorites.addReactEmoji("corrupt");
		await favorites.addChannelGuild("localChan");

		expect(maps.emojiFrecency.localMissing.recentUses).toHaveLength(1);
		expect(maps.emojiFrecency.localMissing.totalUses).toBe(4);
		expect(maps.sticker_frecency.localBad.recentUses).toHaveLength(1);
		expect(maps.sticker_frecency.localBad.totalUses).toBe(2);
		expect(maps.emojiReactionFrecency.corrupt.recentUses).toHaveLength(1);
		expect(maps.emojiReactionFrecency.corrupt.totalUses).toBe(1);
		expect(maps.guildAndChannelFrecency.localChan.recentUses).toHaveLength(1);
		expect(maps.guildAndChannelFrecency.localChan.totalUses).toBe(3);

		// Unsafe prototype keys are ignored without mutating Object.prototype, re-pointing map
		// prototypes, or writing own entries onto the frecency maps.
		await favorites.addEmoji("__proto__");
		await favorites.addStickerFreq("constructor");
		await favorites.addReactEmoji("prototype");
		await favorites.addChannelGuild("__proto__");
		expect(({} as Record<string, unknown>).totalUses).toBeUndefined();
		expect(Object.getPrototypeOf(maps.emojiFrecency)).toBe(Object.prototype);
		expect(Object.hasOwn(maps.sticker_frecency, "constructor")).toBe(false);
		expect(Object.hasOwn(maps.emojiReactionFrecency, "prototype")).toBe(false);
		expect(Object.getPrototypeOf(maps.guildAndChannelFrecency)).toBe(Object.prototype);
	});

	it("caps parseRecentUse digit length at 20 digits so hostile long digit strings are dropped", () => {
		const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
		const favorites = favoritesWithStore();
		const max20 = "18446744073709551615";
		const over21 = "123456789012345678901";
		const huge = "9".repeat(1000);
		const net: Record<string, freq> = {
			cap: {totalUses: 3, score: 100, recentUses: [max20, over21, huge], frecency: -1},
		};

		favorites.mixNewOldNetwork({}, {}, net);

		expect(net.cap.recentUses).toEqual([max20]);
		expect(warn).toHaveBeenCalled();
	});

	it("decayedWeight rejects Number()-coercible edge strings that parseRecentUse drops", () => {
		const favorites = favoritesWithStore();
		const maps = favorites as unknown as {emojiFrecency: Record<string, freq>};
		const now = Date.now();
		const valid = String(now);
		const edgeStrings = [
			` ${now}`,
			`0x${now.toString(16)}`,
			now.toExponential(),
			`${now}.5`,
			"1" + "0".repeat(20),
		];
		maps.emojiFrecency = {
			"🧪": {totalUses: 5, recentUses: [...edgeStrings], frecency: -1, score: 500},
			"✅": {totalUses: 2, recentUses: [valid, ...edgeStrings], frecency: -1, score: 200},
		};

		// Ranking must agree with mergeRecentUses: edge-string-only entry weighs 0 and is omitted.
		const merged = favorites.emojiRecentsMerged();
		expect(merged.map(([k]) => k)).toEqual(["✅"]);
		expect(merged[0][1].recentUses).toEqual([valid]);
	});

	it("decayScore isFreshTimestamp rejects Number()-coercible edge strings that parseRecentUse drops", async () => {
		const favorites = favoritesWithStore();
		const maps = favorites as unknown as {emojiFrecency: Record<string, freq>};
		const now = Date.now();
		const valid = String(now);
		const edgeStrings = [
			` ${now}`,
			`0x${now.toString(16)}`,
			now.toExponential(),
			`${now}.5`,
			"1" + "0".repeat(20),
		];
		maps.emojiFrecency = {
			"🧪": {totalUses: 5, recentUses: [...edgeStrings], frecency: -1, score: 500},
			"✅": {totalUses: 2, recentUses: [valid, ...edgeStrings], frecency: -1, score: 200},
		};
		favorites.lastDecay = now - 24 * 60 * 60 * 1000;

		await favorites.decayScore(false);

		expect(maps.emojiFrecency["✅"].recentUses).toEqual([valid]);
		expect(maps.emojiFrecency["🧪"]).toBeUndefined();
	});
});

describe("favorites merge with a server's __proto__ key", () => {
	const unsafeFreq = '{"__proto__":{"totalUses":1,"recentUses":[],"frecency":-1,"score":1}}';
	// A merge that went wrong would have written these onto Object.prototype.
	const strays = ["totalUses", "recentUses", "score"];
	afterEach(() => {
		for (const key of strays) delete (Object.prototype as Record<string, unknown>)[key];
	});

	it("a use count keyed __proto__ doesn't reach Object.prototype", () => {
		const favorites = favoritesWithStore();
		const net: Record<string, unknown> = {};
		const fresh: Record<string, unknown> = {};

		favorites.mixNewOldNetwork(JSON.parse(unsafeFreq), {}, net as never);

		expect(fresh.totalUses).toBeUndefined();
	});

	it("a use count keyed by an inherited name (toString) is merged as an entry, not onto the built-in", () => {
		const favorites = favoritesWithStore();
		const net: Record<string, unknown> = {};
		const builtin = Object.prototype.toString as unknown as Record<string, unknown>;
		try {
			favorites.mixNewOldNetwork(
				JSON.parse('{"toString":{"totalUses":1,"recentUses":[],"frecency":-1,"score":1}}'),
				{},
				net as never,
			);

			expect(builtin.totalUses).toBeUndefined();
			expect(Object.hasOwn(net, "toString")).toBe(true);
		} finally {
			for (const key of strays) delete builtin[key];
		}
	});

	it("a gif keyed __proto__ in the saved copy doesn't re-point the synced gifs' prototype", () => {
		const favorites = favoritesWithStore() as unknown as {
			gifs: Record<string, unknown>;
			saveDifs: (diffs: object, save?: boolean) => void;
		};
		// As loadFromLocal reads them back out of storage.
		favorites.gifs = JSON.parse(
			'{"a":{"src":"s","width":1,"height":1,"order":0},"__proto__":{"evil":true}}',
		);

		favorites.saveDifs({favoriteGifs: {gifs: {}, hideTooltip: false}}, false);

		expect(Object.getPrototypeOf(favorites.gifs)).toBe(Object.prototype);
		expect(favorites.gifs.evil).toBeUndefined();
		expect(favorites.gifs.a).toBeDefined();
	});
});

describe("favorites growth bounds (TASK-15)", () => {
	const DAY = 86_400_000;
	const CAP = MAX_FRECENCY_ENTRIES;

	it("saveLocal omits the duplicate old snapshot and omits pending when clean", async () => {
		const favorites = favoritesWithStore();
		captureRequests(SYNC_URL, () =>
			Response.json({
				settings: {
					favorite_emojis: {emojis: ["🦊"]},
					emojiFrecency: {
						emojis: {
							"🔥": {totalUses: 2, recentUses: [String(Date.now())], frecency: -1, score: 200},
						},
					},
				},
			}),
		);

		await favorites.startSync();

		const persisted = (
			favorites as unknown as {owner: {perminfo: {favoriteStore: Record<string, unknown>}}}
		).owner.perminfo.favoriteStore;
		expect("old" in persisted).toBe(false);
		expect("pending" in persisted).toBe(false);
	});

	it("migrates a legacy store.old on reload without losing an offline edit, and drops store.old", async () => {
		const now = String(Date.now());
		const legacyStore = {
			current: {
				gifs: {},
				emojiFrecency: {},
				emojiReactionFrecency: {},
				guildAndChannelFrecency: {},
				favorite_stickers: [],
				sticker_frecency: {},
				favorite_emojis: ["a", "offline-fav"],
			},
			old: {
				favoriteGifs: {gifs: {}, hideTooltip: false},
				emojiFrecency: {emojis: {}},
				emojiReactionFrecency: {emojis: {}},
				guildAndChannelFrecency: {guildAndChannels: {}},
				favorite_stickers: {sticker_ids: []},
				sticker_frecency: {stickers: {}},
				favorite_emojis: {emojis: ["a"]},
			},
			needsSave: 4,
			lastSave: Number(now),
			lastDecay: Number(now),
		};
		const favorites = Object.assign(Object.create(Favorites.prototype), {
			owner: {info: {api: API_ROOT}, headers: {}, perminfo: {favoriteStore: legacyStore}},
		}) as InstanceType<typeof Favorites>;

		favorites.loadFromLocal();

		const afterLoad = (
			favorites as unknown as {owner: {perminfo: {favoriteStore: Record<string, unknown>}}}
		).owner.perminfo.favoriteStore;
		expect("old" in afterLoad).toBe(false);
		expect(afterLoad.pending).toEqual({favorite_emojis: {added: ["offline-fav"]}});

		captureRequests(SYNC_URL, () =>
			Response.json({settings: {favorite_emojis: {emojis: ["a", "b"]}}}),
		);
		await favorites.startSync();
		expect(favorites.favoriteEmojis()).toEqual(["a", "b", "offline-fav"]);
	});

	it("offline favorite and frecency edits survive a reload via compact pending diff without persisting old", async () => {
		const now = Date.now();
		const favorites = favoritesWithStore();
		Object.assign(favorites, {lastSave: now});
		captureRequests(SYNC_URL, () =>
			Response.json({
				settings: {
					favorite_emojis: {emojis: ["keep", "drop-me"]},
					favoriteGifs: {
						gifs: {
							"https://gif.test/1": {
								src: "https://gif.test/1",
								width: 100,
								height: 100,
								format: "GIF_TYPE_IMAGE",
								order: 1,
							},
							"https://gif.test/remove-me": {
								src: "https://gif.test/remove-me",
								width: 50,
								height: 50,
								format: "GIF_TYPE_IMAGE",
								order: 2,
							},
						},
						hideTooltip: false,
					},
					emojiFrecency: {
						emojis: {
							"🔥": {totalUses: 5, recentUses: [String(now - 3600_000)], frecency: -1, score: 500},
						},
					},
				},
			}),
		);
		await favorites.startSync();

		// Now offline (502) while editing favorites and using emojis.
		captureRequests(SYNC_URL, () => new Response("bad gateway", {status: 502}));
		await favorites.favoriteEmoji("added-offline");
		await favorites.unfavoriteEmoji("drop-me");
		await favorites.favoriteGif("https://gif.test/2", {
			src: "https://gif.test/2",
			width: 200,
			height: 200,
		});
		await favorites.removeFavoriteGif("https://gif.test/remove-me");
		await favorites.addEmoji("🔥");
		await favorites.addEmoji("🆕");

		const perminfo = (
			favorites as unknown as {owner: {perminfo: {favoriteStore: Record<string, unknown>}}}
		).owner.perminfo;
		expect("old" in perminfo.favoriteStore).toBe(false);
		expect(perminfo.favoriteStore.pending).toBeDefined();

		// Simulate a full page reload from the persisted JSON blob.
		const reloadedStore = JSON.parse(JSON.stringify(perminfo.favoriteStore));
		const reloaded = Object.assign(Object.create(Favorites.prototype), {
			owner: {info: {api: API_ROOT}, headers: {}, perminfo: {favoriteStore: reloadedStore}},
		}) as InstanceType<typeof Favorites>;
		reloaded.loadFromLocal();

		// Back online: server gained a remote favorite and a remote emoji use in the meantime.
		captureRequests(SYNC_URL, () =>
			Response.json({
				settings: {
					favorite_emojis: {emojis: ["keep", "drop-me", "remote-add"]},
					favoriteGifs: {
						gifs: {
							"https://gif.test/1": {
								src: "https://gif.test/1",
								width: 100,
								height: 100,
								format: "GIF_TYPE_IMAGE",
								order: 1,
							},
							"https://gif.test/remove-me": {
								src: "https://gif.test/remove-me",
								width: 50,
								height: 50,
								format: "GIF_TYPE_IMAGE",
								order: 2,
							},
						},
						hideTooltip: false,
					},
					emojiFrecency: {
						emojis: {
							"🔥": {totalUses: 7, recentUses: [String(now - 1800_000)], frecency: -1, score: 700},
						},
					},
				},
			}),
		);
		await reloaded.startSync();

		expect(reloaded.favoriteEmojis()).toEqual(["keep", "remote-add", "added-offline"]);
		expect(reloaded.hasGif("https://gif.test/1")).toBe(true);
		expect(reloaded.hasGif("https://gif.test/2")).toBe(true);
		expect(reloaded.hasGif("https://gif.test/remove-me")).toBe(false);
		const emojis = (
			reloaded as unknown as {emojiFrecency: Record<string, {totalUses: number; score: number}>}
		).emojiFrecency;
		// Server had 7 (+2 remote) + local delta (+1) = 8; score 700 + 100 = 800.
		expect(emojis["🔥"].totalUses).toBe(8);
		expect(emojis["🔥"].score).toBe(800);
		expect(emojis["🆕"].totalUses).toBe(1);
	});

	it("saveNetwork clears needsSave and pending on disk even when server GET returns empty settings", async () => {
		const favorites = favoritesWithStore();
		captureRequests(SYNC_URL, () => Response.json({settings: {}}));

		await favorites.favoriteEmoji("🦊");

		const persisted = (
			favorites as unknown as {owner: {perminfo: {favoriteStore: Record<string, unknown>}}}
		).owner.perminfo.favoriteStore;
		expect(persisted.needsSave).toBe(0);
		expect("old" in persisted).toBe(false);
		expect("pending" in persisted).toBe(false);
	});

	it("decayScore prunes zero-weight expired entries across all four frecency maps and trims expired timestamps", async () => {
		const now = Date.now();
		const oldTs = String(now - 100 * DAY);
		const freshTs = String(now - 2 * DAY);
		const favorites = favoritesWithStore();
		Object.assign(favorites, {
			lastDecay: now - 48 * 3600 * 1000,
			emojiFrecency: {
				expired: {totalUses: 5, recentUses: [oldTs], frecency: -1, score: 500},
				mixed: {totalUses: 2, recentUses: [freshTs, oldTs], frecency: -1, score: 200},
				deadScoreOnly: {totalUses: 1, recentUses: [], frecency: -1, score: 0},
				liveScoreOnly: {totalUses: 1, recentUses: [], frecency: -1, score: 1000},
			},
			emojiReactionFrecency: {
				oldReact: {totalUses: 3, recentUses: [oldTs], frecency: -1, score: 300},
				freshReact: {totalUses: 1, recentUses: [freshTs], frecency: -1, score: 100},
			},
			guildAndChannelFrecency: {
				oldChan: {totalUses: 2, recentUses: [oldTs], frecency: -1, score: 200},
				freshChan: {totalUses: 1, recentUses: [freshTs], frecency: -1, score: 100},
			},
			sticker_frecency: {
				oldSticker: {totalUses: 4, recentUses: [oldTs], frecency: -1, score: 400},
				freshSticker: {totalUses: 1, recentUses: [freshTs], frecency: -1, score: 100},
			},
		});

		await favorites.decayScore(false);

		const state = favorites as unknown as {
			emojiFrecency: Record<string, {recentUses: string[]; score: number}>;
			emojiReactionFrecency: Record<string, unknown>;
			guildAndChannelFrecency: Record<string, unknown>;
			sticker_frecency: Record<string, unknown>;
		};
		expect(Object.keys(state.emojiFrecency).sort()).toEqual(["liveScoreOnly", "mixed"]);
		expect(state.emojiFrecency.mixed.recentUses).toEqual([freshTs]);
		expect(Object.keys(state.emojiReactionFrecency)).toEqual(["freshReact"]);
		expect(Object.keys(state.guildAndChannelFrecency)).toEqual(["freshChan"]);
		expect(Object.keys(state.sticker_frecency)).toEqual(["freshSticker"]);
	});

	it("pruned zero-weight entries do not resurrect from the server after a reload", async () => {
		const now = Date.now();
		const oldTs = String(now - 100 * DAY);
		const freshTs = String(now - DAY);
		const favorites = favoritesWithStore();
		Object.assign(favorites, {lastSave: now, lastDecay: now});
		const serverPayload = {
			emojiFrecency: {
				emojis: {
					expired: {totalUses: 2, recentUses: [oldTs], frecency: -1, score: 200},
					alive: {totalUses: 1, recentUses: [freshTs], frecency: -1, score: 100},
				},
			},
		};
		captureRequests(SYNC_URL, () => Response.json({settings: serverPayload}));
		await favorites.startSync();

		// Trigger decay (>12h later, within the 24h network save window so it stays local).
		Object.assign(favorites, {lastDecay: now - 48 * 3600 * 1000});
		await favorites.decayScore(true);

		const perminfo = (
			favorites as unknown as {owner: {perminfo: {favoriteStore: Record<string, unknown>}}}
		).owner.perminfo;
		const reloaded = Object.assign(Object.create(Favorites.prototype), {
			owner: {
				info: {api: API_ROOT},
				headers: {},
				perminfo: {favoriteStore: JSON.parse(JSON.stringify(perminfo.favoriteStore))},
			},
		}) as InstanceType<typeof Favorites>;
		reloaded.loadFromLocal();

		// Server still holds the expired key until the client's next PATCH; sync must keep it pruned.
		captureRequests(SYNC_URL, () =>
			Response.json({settings: JSON.parse(JSON.stringify(serverPayload))}),
		);
		await reloaded.startSync();
		const emojis = (reloaded as unknown as {emojiFrecency: Record<string, unknown>}).emojiFrecency;
		expect(Object.keys(emojis)).toEqual(["alive"]);
	});

	it("evicts lowest-weight entries at cap on add across all four frecency maps while keeping the newly added entry", async () => {
		const now = Date.now();
		const favorites = favoritesWithStore();
		Object.assign(favorites, {lastSave: now});

		const makeFullMap = (prefix: string) => {
			const map: Record<
				string,
				{totalUses: number; recentUses: string[]; frecency: number; score: number}
			> = {};
			for (let i = 0; i < CAP; i++) {
				// Every existing entry weighs > 1.0 (stronger than a brand-new single use), with
				// entry 0 the weakest (~1.92) and entries 1..99 higher (~2.5+). That proves
				// protectedKey is what keeps the new entry alive while entry 0 is evicted.
				const ts = String(now - (CAP - i) * 60_000);
				const uses =
					i === 0 ? [String(now - 10 * 3600_000), String(now - 10 * 3600_000)] : [ts, ts, ts];
				map[`${prefix}-${i}`] = {
					totalUses: uses.length,
					recentUses: uses,
					frecency: -1,
					score: uses.length * 100,
				};
			}
			return map;
		};

		Object.assign(favorites, {
			emojiFrecency: makeFullMap("e"),
			emojiReactionFrecency: makeFullMap("r"),
			guildAndChannelFrecency: makeFullMap("c"),
			sticker_frecency: makeFullMap("s"),
		});

		await favorites.addEmoji("e-brand-new");
		await favorites.addReactEmoji("r-brand-new");
		await favorites.addChannelGuild("c-brand-new");
		await favorites.addStickerFreq("s-brand-new");

		const state = favorites as unknown as {
			emojiFrecency: Record<string, unknown>;
			emojiReactionFrecency: Record<string, unknown>;
			guildAndChannelFrecency: Record<string, unknown>;
			sticker_frecency: Record<string, unknown>;
		};
		for (const [map, prefix] of [
			[state.emojiFrecency, "e"],
			[state.emojiReactionFrecency, "r"],
			[state.guildAndChannelFrecency, "c"],
			[state.sticker_frecency, "s"],
		] as const) {
			expect(Object.keys(map)).toHaveLength(CAP);
			expect(`${prefix}-brand-new` in map).toBe(true);
			expect(`${prefix}-0` in map).toBe(false);
		}
	});

	it("saveDifs caps oversized server frecency payloads and keeps the highest-weight entries", async () => {
		const now = Date.now();
		const favorites = favoritesWithStore();
		const serverEmojis: Record<
			string,
			{totalUses: number; recentUses: string[]; frecency: number; score: number}
		> = {};
		for (let i = 0; i < CAP + 25; i++) {
			// Higher index = more recent = higher weight.
			serverEmojis[`k-${i}`] = {
				totalUses: 1,
				recentUses: [String(now - (CAP + 25 - i) * 60_000)],
				frecency: -1,
				score: 100,
			};
		}
		captureRequests(SYNC_URL, () =>
			Response.json({settings: {emojiFrecency: {emojis: serverEmojis}}}),
		);

		await favorites.startSync();

		const emojis = (favorites as unknown as {emojiFrecency: Record<string, unknown>}).emojiFrecency;
		expect(Object.keys(emojis)).toHaveLength(CAP);
		expect("k-0" in emojis).toBe(false);
		expect("k-24" in emojis).toBe(false);
		expect("k-25" in emojis).toBe(true);
		expect(`k-${CAP + 24}` in emojis).toBe(true);
		const persisted = (
			favorites as unknown as {owner: {perminfo: {favoriteStore: Record<string, unknown>}}}
		).owner.perminfo.favoriteStore;
		expect("old" in persisted).toBe(false);
		expect("pending" in persisted).toBe(false);
	});

	it("keeps needsSave and pending when a concurrent edit lands during an in-flight PATCH", async () => {
		const favorites = favoritesWithStore();
		Object.assign(favorites, {lastSave: Date.now()});
		let calls = 0;
		let releasePatch!: () => void;
		const patchStarted = new Promise<void>((r) => {
			captureRequests(SYNC_URL, () => {
				const n = calls++;
				if (n === 0) return Response.json({settings: {}});
				if (n === 1) {
					r();
					return new Promise<Response>((resolve) => {
						releasePatch = () => resolve(Response.json({settings: {}}));
					});
				}
				// While PATCH #1 is in flight, any overlapping sync attempt fails cleanly so
				// the concurrent edit remains purely local when PATCH #1 finishes.
				return new Response("busy", {status: 503});
			});
		});

		const firstSave = favorites.favoriteEmoji("first");
		await patchStarted;
		// Concurrent local edit after PATCH body was already serialized. Syncs are
		// serialised, so this edit's save queues behind PATCH #1 — release the PATCH
		// before awaiting, or the queued save would wait on the PATCH forever.
		const secondEdit = favorites.addEmoji("concurrent");
		releasePatch();
		await Promise.all([firstSave, secondEdit]);

		const persisted = (
			favorites as unknown as {owner: {perminfo: {favoriteStore: Record<string, unknown>}}}
		).owner.perminfo.favoriteStore;
		expect(persisted.needsSave).toBeGreaterThan(0);
		expect(persisted.pending).toEqual({emojiFrecency: {added: ["concurrent"]}});
	});

	it("survives malformed legacy store.old, malformed pending, non-object frecency entries, and Proxy-backed perminfo", async () => {
		const now = Date.now();
		// Recursive Proxy mimicking Specialuser.proxySave (structuredClone throws DataCloneError on Proxies).
		const wrapProxy = <T extends object>(obj: T): T =>
			new Proxy(obj, {
				get(target, prop, receiver) {
					const val = Reflect.get(target, prop, receiver);
					return val && typeof val === "object" ? wrapProxy(val) : val;
				},
			});
		const backing = {
			favoriteStore: {
				current: {
					gifs: {
						"https://gif.test/a": {
							src: "https://gif.test/a",
							width: 10,
							height: 10,
							format: "GIF_TYPE_IMAGE",
							order: 1,
						},
					},
					emojiFrecency: {
						corrupt: "not-an-object",
						fresh: {totalUses: 1, recentUses: [String(now)], frecency: -1, score: 100},
					},
					favorite_emojis: ["a"],
				},
				old: {
					favoriteGifs: "bad",
					favorite_emojis: {emojis: 123},
					emojiFrecency: {emojis: []},
				},
				lastDecay: now - 48 * 3600 * 1000,
				lastSave: now,
				needsSave: 0,
			} as Record<string, unknown>,
		};
		const favorites = Object.assign(Object.create(Favorites.prototype), {
			owner: {info: {api: API_ROOT}, headers: {}, perminfo: wrapProxy(backing)},
		}) as InstanceType<typeof Favorites>;

		expect(() => favorites.loadFromLocal()).not.toThrow();
		expect("old" in backing.favoriteStore).toBe(false);

		// Malformed pending shapes (array changed, Infinity values) also load cleanly through Proxy.
		backing.favoriteStore.pending = {
			emojiFrecency: {changed: [["Infinity", "bad"]]},
			favorite_emojis: "not-an-object",
		};
		expect(() => favorites.loadFromLocal()).not.toThrow();

		// decayScore drops the non-object truthy entry without throwing.
		await expect(favorites.decayScore(false)).resolves.toBeUndefined();
		const emojis = (favorites as unknown as {emojiFrecency: Record<string, unknown>}).emojiFrecency;
		expect(Object.keys(emojis)).toEqual(["fresh"]);

		// Malformed server JSON section types do not throw in startSync/saveDifs.
		captureRequests(SYNC_URL, () =>
			Response.json({
				settings: {
					favorite_emojis: {emojis: {}},
					emojiFrecency: {emojis: "bad"},
					emojiReactionFrecency: {emojis: []},
				},
			}),
		);
		await expect(favorites.startSync()).resolves.toBe(true);
	});
});

describe("favorites saveNetwork with a failed PATCH", () => {
	it("a local removal survives a failed PATCH and the next merge", async () => {
		const favorites = favoritesWithStore() as unknown as {
			old: {favorite_emojis: {emojis: string[]}};
			favorite_emojis: string[];
			saveNetwork: () => Promise<void>;
		};
		favorites.old.favorite_emojis.emojis = ["e1", "e2"];
		favorites.favorite_emojis = ["e1"];
		let calls = 0;
		const bodies = captureRequests(SYNC_URL, () => {
			calls++;
			if (calls === 1) return Response.json({settings: {favorite_emojis: {emojis: ["e1", "e2"]}}});
			return new Response(null, {status: 500});
		});
		await favorites.saveNetwork();
		expect(bodies.length).toBe(2); // the merge GET, then the failed PATCH

		const favorites2 = favoritesWithStore() as unknown as {
			owner: {perminfo: {favoriteStore: object}};
			favorite_emojis: string[];
			loadFromLocal: () => void;
			startSync: () => Promise<boolean>;
		};
		favorites2.owner.perminfo.favoriteStore = structuredClone(
			(favorites as unknown as {owner: {perminfo: {favoriteStore: object}}}).owner.perminfo
				.favoriteStore,
		);
		favorites2.loadFromLocal();
		captureRequests(SYNC_URL, () =>
			Response.json({settings: {favorite_emojis: {emojis: ["e1", "e2"]}}}),
		);
		await favorites2.startSync();
		expect(favorites2.favorite_emojis).toEqual(["e1"]);
	});

	it("a local frecency increment survives a failed PATCH and the next merge", async () => {
		type freq = {totalUses: number; recentUses: string[]; score: number};
		const favorites = favoritesWithStore() as unknown as {
			old: {emojiFrecency: {emojis: Record<string, freq>}};
			emojiFrecency: Record<string, freq>;
			saveNetwork: () => Promise<void>;
		};
		favorites.old.emojiFrecency.emojis = {
			x: {totalUses: 1, recentUses: ["1760000000000"], score: 10},
		};
		favorites.emojiFrecency = {x: {totalUses: 3, recentUses: ["1760000000000"], score: 30}};
		let calls = 0;
		captureRequests(SYNC_URL, () => {
			calls++;
			if (calls === 1)
				return Response.json({
					settings: {
						emojiFrecency: {emojis: {x: {totalUses: 1, recentUses: ["1760000000000"], score: 10}}},
					},
				});
			return new Response(null, {status: 500});
		});
		await favorites.saveNetwork();

		const favorites2 = favoritesWithStore() as unknown as {
			owner: {perminfo: {favoriteStore: object}};
			emojiFrecency: Record<string, freq>;
			loadFromLocal: () => void;
			startSync: () => Promise<boolean>;
		};
		favorites2.owner.perminfo.favoriteStore = structuredClone(
			(favorites as unknown as {owner: {perminfo: {favoriteStore: object}}}).owner.perminfo
				.favoriteStore,
		);
		favorites2.loadFromLocal();
		captureRequests(SYNC_URL, () =>
			Response.json({
				settings: {
					emojiFrecency: {emojis: {x: {totalUses: 1, recentUses: ["1760000000000"], score: 10}}},
				},
			}),
		);
		await favorites2.startSync();
		expect(favorites2.emojiFrecency.x?.totalUses).toBe(3);
	});

	it("another device's concurrent change is not re-applied as local delta after a failed PATCH", async () => {
		type freq = {totalUses: number; recentUses: string[]; score: number};
		const favorites = favoritesWithStore() as unknown as {
			old: {emojiFrecency: {emojis: Record<string, freq>}};
			emojiFrecency: Record<string, freq>;
			saveNetwork: () => Promise<void>;
		};
		favorites.old.emojiFrecency.emojis = {
			x: {totalUses: 1, recentUses: ["1760000000000"], score: 10},
		};
		favorites.emojiFrecency = {x: {totalUses: 3, recentUses: ["1760000000000"], score: 30}};
		let calls = 0;
		// Another device saved +4 while this client's baseline still says 1.
		const serverNow = {x: {totalUses: 5, recentUses: ["1760000000000"], score: 50}};
		captureRequests(SYNC_URL, () => {
			calls++;
			if (calls === 1) return Response.json({settings: {emojiFrecency: {emojis: serverNow}}});
			return new Response(null, {status: 500});
		});
		await favorites.saveNetwork();

		const favorites2 = favoritesWithStore() as unknown as {
			owner: {perminfo: {favoriteStore: object}};
			emojiFrecency: Record<string, freq>;
			loadFromLocal: () => void;
			startSync: () => Promise<boolean>;
		};
		favorites2.owner.perminfo.favoriteStore = structuredClone(
			(favorites as unknown as {owner: {perminfo: {favoriteStore: object}}}).owner.perminfo
				.favoriteStore,
		);
		favorites2.loadFromLocal();
		captureRequests(SYNC_URL, () =>
			Response.json({settings: {emojiFrecency: {emojis: serverNow}}}),
		);
		await favorites2.startSync();
		// The local +2 applies once onto the server's 5: 7. Rewinding to the pre-merge
		// baseline would re-count the other device's +4 (11); rewinding to nothing loses
		// the local delta (5).
		expect(favorites2.emojiFrecency.x?.totalUses).toBe(7);
	});

	it("a section the GET leaves out keeps its baseline through a failed PATCH", async () => {
		type freq = {totalUses: number; recentUses: string[]; score: number};
		const favorites = favoritesWithStore() as unknown as {
			old: {emojiFrecency: {emojis: Record<string, freq>}};
			emojiFrecency: Record<string, freq>;
			saveNetwork: () => Promise<void>;
		};
		favorites.old.emojiFrecency.emojis = {
			x: {totalUses: 1, recentUses: ["1760000000000"], score: 10},
		};
		favorites.emojiFrecency = {x: {totalUses: 3, recentUses: ["1760000000000"], score: 30}};
		let calls = 0;
		captureRequests(SYNC_URL, () => {
			calls++;
			// The fork's proto-JSON omits empty sections; emojiFrecency is simply not sent.
			if (calls === 1) return Response.json({settings: {}});
			return new Response(null, {status: 500});
		});
		await favorites.saveNetwork();

		const favorites2 = favoritesWithStore() as unknown as {
			owner: {perminfo: {favoriteStore: object}};
			emojiFrecency: Record<string, freq>;
			loadFromLocal: () => void;
			startSync: () => Promise<boolean>;
		};
		favorites2.owner.perminfo.favoriteStore = structuredClone(
			(favorites as unknown as {owner: {perminfo: {favoriteStore: object}}}).owner.perminfo
				.favoriteStore,
		);
		favorites2.loadFromLocal();
		captureRequests(SYNC_URL, () =>
			Response.json({
				settings: {
					emojiFrecency: {emojis: {x: {totalUses: 1, recentUses: ["1760000000000"], score: 10}}},
				},
			}),
		);
		await favorites2.startSync();
		// The GET said nothing about emojiFrecency, so the rewound baseline must keep the old
		// section: 1 + 2 = 3. An empty rewound section would re-add the whole entry (4).
		expect(favorites2.emojiFrecency.x?.totalUses).toBe(3);
	});

	it("a throw mid-merge leaves the persisted delta local-only", async () => {
		type freq = {totalUses: number; recentUses: string[]; score: number};
		const favorites = favoritesWithStore() as unknown as {
			old: {
				emojiFrecency: {emojis: Record<string, freq>};
				sticker_frecency: {stickers: Record<string, freq>};
			};
			emojiFrecency: Record<string, freq>;
			sticker_frecency: Record<string, freq>;
			saveNetwork: () => Promise<void>;
		};
		favorites.old.emojiFrecency.emojis = {
			x: {totalUses: 1, recentUses: ["1760000000000"], score: 10},
		};
		favorites.emojiFrecency = {x: {totalUses: 3, recentUses: ["1760000000000"], score: 30}};
		favorites.old.sticker_frecency.stickers = {
			y: {totalUses: 1, recentUses: ["1760000000000"], score: 10},
		};
		favorites.sticker_frecency = {y: {totalUses: 3, recentUses: ["1760000000000"], score: 30}};
		let calls = 0;
		captureRequests(SYNC_URL, () => {
			calls++;
			if (calls === 1)
				return Response.json({
					settings: {
						emojiFrecency: {emojis: {x: {totalUses: 5, recentUses: ["1760000000000"], score: 50}}},
						sticker_frecency: {
							stickers: {y: {totalUses: 1, recentUses: ["1760000000000"], score: 10}},
						},
					},
				});
			return new Response(null, {status: 500});
		});
		// Simulate an unexpected throw during the sticker section's merge (after emojiFrecency has
		// already merged) so saveDifs's deferred-write atomicity stays directly pinned regardless
		// of section merge order.
		const origMix = Favorites.prototype.mixNewOldNetwork;
		const mixSpy = vi
			.spyOn(favorites as unknown as InstanceType<typeof Favorites>, "mixNewOldNetwork")
			.mockImplementation(function (this: InstanceType<typeof Favorites>, newf, old, net) {
				if ("y" in net) throw new Error("injected mid-merge throw");
				return origMix.call(this, newf, old, net);
			});
		try {
			await favorites.saveNetwork(); // the throw is caught; the save just stays pending
		} finally {
			mixSpy.mockRestore();
		}
		expect(calls).toBe(1); // threw mid-merge: GET only, no PATCH was sent

		const favorites2 = favoritesWithStore() as unknown as {
			owner: {perminfo: {favoriteStore: object}};
			emojiFrecency: Record<string, freq>;
			sticker_frecency: Record<string, freq>;
			loadFromLocal: () => void;
			startSync: () => Promise<boolean>;
		};
		favorites2.owner.perminfo.favoriteStore = structuredClone(
			(favorites as unknown as {owner: {perminfo: {favoriteStore: object}}}).owner.perminfo
				.favoriteStore,
		);
		favorites2.loadFromLocal();
		captureRequests(SYNC_URL, () =>
			Response.json({
				settings: {
					emojiFrecency: {emojis: {x: {totalUses: 5, recentUses: ["1760000000000"], score: 50}}},
					sticker_frecency: {
						stickers: {y: {totalUses: 1, recentUses: ["1760000000000"], score: 10}},
					},
				},
			}),
		);
		await favorites2.startSync();
		// emojiFrecency merged before the throw, but the persisted delta must still be
		// local-only (+2 onto the server's 5: 7) — merged minus the stale pre-merge baseline
		// would persist +6 and give 11. The thrown sticker section stays local (+2 onto 1: 3).
		expect(favorites2.emojiFrecency.x?.totalUses).toBe(7);
		expect(favorites2.sticker_frecency.y?.totalUses).toBe(3);
	});
});

describe("favorites saveNetwork in-flight window", () => {
	it("state saved while the PATCH is in flight persists only the local delta", async () => {
		type freq = {totalUses: number; recentUses: string[]; score: number};
		const favorites = favoritesWithStore() as unknown as {
			old: {emojiFrecency: {emojis: Record<string, freq>}};
			emojiFrecency: Record<string, freq>;
			saveLocal: () => void;
			saveNetwork: () => Promise<void>;
			owner: {perminfo: {favoriteStore: object}};
		};
		favorites.old.emojiFrecency.emojis = {
			x: {totalUses: 1, recentUses: ["1760000000000"], score: 10},
		};
		favorites.emojiFrecency = {x: {totalUses: 3, recentUses: ["1760000000000"], score: 30}};
		// Another device saved +4 while this client's baseline still says 1.
		const serverNow = {x: {totalUses: 5, recentUses: ["1760000000000"], score: 50}};
		let release!: () => void;
		const heldPatch = new Promise<Response>(
			(resolve) => (release = () => resolve(new Response(null, {status: 500}))),
		);
		let calls = 0;
		captureRequests(SYNC_URL, () => {
			calls++;
			if (calls === 1) return Response.json({settings: {emojiFrecency: {emojis: serverNow}}});
			if (calls === 2) return heldPatch;
			return new Response(null, {status: 500});
		});
		const saving = favorites.saveNetwork();
		await drain(); // the merge has run; the PATCH is still in flight
		favorites.saveLocal(); // any save() during the window persists current + pending

		// The tab "closes" here: reload what was persisted and sync again.
		const favorites2 = favoritesWithStore() as unknown as {
			owner: {perminfo: {favoriteStore: object}};
			emojiFrecency: Record<string, freq>;
			loadFromLocal: () => void;
			startSync: () => Promise<boolean>;
		};
		favorites2.owner.perminfo.favoriteStore = structuredClone(
			(favorites as unknown as {owner: {perminfo: {favoriteStore: object}}}).owner.perminfo
				.favoriteStore,
		);
		favorites2.loadFromLocal();
		captureRequests(SYNC_URL, () =>
			Response.json({settings: {emojiFrecency: {emojis: serverNow}}}),
		);
		await favorites2.startSync();
		// The persisted pending was merged minus the server copy (the local +2), so the next
		// merge applies it once onto the server's 5: 7. A stale pre-merge baseline would
		// persist +6 and give 11.
		expect(favorites2.emojiFrecency.x?.totalUses).toBe(7);
		release();
		await saving;
	});

	it("a second saveNetwork waits for the in-flight PATCH before merging again", async () => {
		type freq = {totalUses: number; recentUses: string[]; score: number};
		const favorites = favoritesWithStore() as unknown as {
			old: {emojiFrecency: {emojis: Record<string, freq>}};
			emojiFrecency: Record<string, freq>;
			saveNetwork: () => Promise<void>;
		};
		favorites.old.emojiFrecency.emojis = {
			x: {totalUses: 1, recentUses: ["1760000000000"], score: 10},
		};
		favorites.emojiFrecency = {x: {totalUses: 3, recentUses: ["1760000000000"], score: 30}};
		const serverNow = {x: {totalUses: 5, recentUses: ["1760000000000"], score: 50}};
		let release!: () => void;
		const heldPatch = new Promise<Response>(
			(resolve) => (release = () => resolve(new Response(null, {status: 500}))),
		);
		let calls = 0;
		const bodies = captureRequests(SYNC_URL, () => {
			calls++;
			if (calls === 1) return Response.json({settings: {emojiFrecency: {emojis: serverNow}}});
			if (calls === 2) return heldPatch;
			if (calls === 3) return Response.json({settings: {emojiFrecency: {emojis: serverNow}}});
			return new Response(null, {status: 500});
		});
		const first = favorites.saveNetwork();
		await drain();
		const second = favorites.saveNetwork(); // a toggle landed mid-flight: queue, don't merge
		await drain();
		expect(calls).toBe(2); // still just the first merge GET + the held PATCH
		release();
		await Promise.all([first, second]);
		expect(calls).toBe(4); // then the queued run merges and PATCHes on its own
		// The retry carried the correct merged total (server 5 + local 2). An overlapping
		// merge would have re-counted the server's +4 (11).
		const patch2 = bodies[3] as {settings: {emojiFrecency: {emojis: {x: {totalUses: number}}}}};
		expect(patch2.settings.emojiFrecency.emojis.x.totalUses).toBe(7);
	});

	it("multiple saveNetwork calls queued behind an in-flight save coalesce into one trailing run (L010.1)", async () => {
		type freq = {totalUses: number; recentUses: string[]; score: number};
		const favorites = favoritesWithStore() as unknown as {
			old: {emojiFrecency: {emojis: Record<string, freq>}};
			emojiFrecency: Record<string, freq>;
			saveNetwork: () => Promise<void>;
		};
		favorites.old.emojiFrecency.emojis = {
			x: {totalUses: 1, recentUses: ["1760000000000"], score: 10},
		};
		favorites.emojiFrecency = {x: {totalUses: 2, recentUses: ["1760000000000"], score: 20}};
		let release!: () => void;
		const heldPatch = new Promise<Response>(
			(resolve) => (release = () => resolve(new Response(null, {status: 200}))),
		);
		let calls = 0;
		const bodies = captureRequests(SYNC_URL, () => {
			calls++;
			if (calls === 1) {
				return Response.json({
					settings: {
						emojiFrecency: {emojis: {x: {totalUses: 1, recentUses: ["1760000000000"], score: 10}}},
					},
				});
			}
			if (calls === 2) return heldPatch;
			if (calls === 3) {
				return Response.json({
					settings: {
						emojiFrecency: {emojis: {x: {totalUses: 2, recentUses: ["1760000000000"], score: 20}}},
					},
				});
			}
			return new Response(null, {status: 200});
		});

		const first = favorites.saveNetwork();
		await drain();
		expect(calls).toBe(2); // GET + held PATCH

		// Two toggles land while the first PATCH is in flight: both haven't started yet, so
		// the third call reuses the second's pending promise instead of chaining a duplicate run.
		favorites.emojiFrecency.x.totalUses = 3;
		const second = favorites.saveNetwork();
		favorites.emojiFrecency.x.totalUses = 4;
		const third = favorites.saveNetwork();
		expect(third).toBe(second);

		release();
		await Promise.all([first, second, third]);
		expect(calls).toBe(4); // first (GET+PATCH) + one coalesced trailing save (GET+PATCH)
		const trailingPatch = bodies[3] as {
			settings: {emojiFrecency: {emojis: {x: {totalUses: number}}}};
		};
		expect(trailingPatch.settings.emojiFrecency.emojis.x.totalUses).toBe(4);
	});

	it("boot setup() sync joins the same queue as saveNetwork (L012.1)", async () => {
		type freq = {totalUses: number; recentUses: string[]; score: number};
		const favorites = favoritesWithStore() as unknown as {
			old: {emojiFrecency: {emojis: Record<string, freq>}};
			emojiFrecency: Record<string, freq>;
			setup: () => Promise<void>;
			saveNetwork: () => Promise<void>;
		};
		const serverAtBoot = {x: {totalUses: 5, recentUses: ["1760000000000"], score: 50}};
		let releaseBoot!: () => void;
		const heldBootGet = new Promise<Response>(
			(resolve) =>
				(releaseBoot = () =>
					resolve(Response.json({settings: {emojiFrecency: {emojis: serverAtBoot}}}))),
		);
		let calls = 0;
		const bodies = captureRequests(SYNC_URL, () => {
			calls++;
			if (calls === 1) return heldBootGet;
			if (calls === 2) return Response.json({settings: {emojiFrecency: {emojis: serverAtBoot}}});
			return new Response(null, {status: 200});
		});

		const boot = favorites.setup();
		await drain();
		expect(calls).toBe(1); // boot GET is in flight

		const save = favorites.saveNetwork();
		await drain();
		expect(calls).toBe(1); // saveNetwork waits for boot GET before issuing its own GET

		releaseBoot();
		await Promise.all([boot, save]);
		expect(calls).toBe(3); // boot GET + saveNetwork GET + saveNetwork PATCH
		const patch = bodies[2] as {settings: {emojiFrecency: {emojis: {x: {totalUses: number}}}}};
		expect(patch.settings.emojiFrecency.emojis.x.totalUses).toBe(5);
	});

	it("a successful PATCH advances the baseline to the sent payload and clears the save flag", async () => {
		type freq = {totalUses: number; recentUses: string[]; score: number};
		const favorites = favoritesWithStore() as unknown as {
			old: {emojiFrecency: {emojis: Record<string, freq>}};
			emojiFrecency: Record<string, freq>;
			needsSave: number;
			saveNetwork: () => Promise<void>;
			owner: {perminfo: {favoriteStore: object}};
		};
		favorites.old.emojiFrecency.emojis = {
			x: {totalUses: 1, recentUses: ["1760000000000"], score: 10},
		};
		favorites.emojiFrecency = {x: {totalUses: 3, recentUses: ["1760000000000"], score: 30}};
		const serverNow = {x: {totalUses: 5, recentUses: ["1760000000000"], score: 50}};
		let calls = 0;
		captureRequests(SYNC_URL, () => {
			calls++;
			if (calls === 1) return Response.json({settings: {emojiFrecency: {emojis: serverNow}}});
			return new Response(null, {status: 200});
		});
		await favorites.saveNetwork();
		// old is what we sent, so the store is clean and nothing re-sends.
		expect(favorites.old.emojiFrecency.emojis.x?.totalUses).toBe(7);
		expect(favorites.needsSave).toBe(0);

		const favorites2 = favoritesWithStore() as unknown as {
			owner: {perminfo: {favoriteStore: object}};
			emojiFrecency: Record<string, freq>;
			loadFromLocal: () => void;
			startSync: () => Promise<boolean>;
		};
		favorites2.owner.perminfo.favoriteStore = structuredClone(
			(favorites as unknown as {owner: {perminfo: {favoriteStore: object}}}).owner.perminfo
				.favoriteStore,
		);
		favorites2.loadFromLocal();
		const serverAfter = {x: {totalUses: 7, recentUses: ["1760000000000"], score: 70}};
		captureRequests(SYNC_URL, () =>
			Response.json({settings: {emojiFrecency: {emojis: serverAfter}}}),
		);
		await favorites2.startSync();
		expect(favorites2.emojiFrecency.x?.totalUses).toBe(7);
	});

	it("a local gif addition survives a failed PATCH and the next merge", async () => {
		type gif = {src: string; width: number; height: number; format: string; order: number};
		const gifA: gif = {
			src: "https://gif.test/a",
			width: 10,
			height: 10,
			format: "GIF_TYPE_IMAGE",
			order: 1,
		};
		const gifB: gif = {...gifA, src: "https://gif.test/b", order: 2};
		const favorites = favoritesWithStore() as unknown as {
			old: {favoriteGifs: {gifs: Record<string, gif>}};
			gifs: Record<string, gif>;
			saveNetwork: () => Promise<void>;
		};
		favorites.old.favoriteGifs.gifs = {a: gifA};
		favorites.gifs = {a: gifA, b: gifB};
		let calls = 0;
		captureRequests(SYNC_URL, () => {
			calls++;
			if (calls === 1)
				return Response.json({settings: {favoriteGifs: {gifs: {a: gifA}, hideTooltip: false}}});
			return new Response(null, {status: 500});
		});
		await favorites.saveNetwork();

		const favorites2 = favoritesWithStore() as unknown as {
			owner: {perminfo: {favoriteStore: object}};
			gifs: Record<string, gif>;
			loadFromLocal: () => void;
			startSync: () => Promise<boolean>;
		};
		favorites2.owner.perminfo.favoriteStore = structuredClone(
			(favorites as unknown as {owner: {perminfo: {favoriteStore: object}}}).owner.perminfo
				.favoriteStore,
		);
		favorites2.loadFromLocal();
		captureRequests(SYNC_URL, () =>
			Response.json({settings: {favoriteGifs: {gifs: {a: gifA}, hideTooltip: false}}}),
		);
		await favorites2.startSync();
		expect(Object.keys(favorites2.gifs).sort()).toEqual(["a", "b"]);
	});
});
