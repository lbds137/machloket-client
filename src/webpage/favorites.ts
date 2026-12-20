import {favandfreq, freq} from "./jsontypes.js";
import {Localuser} from "./localuser.js";
import {apiFetch} from "./utils/apiFetch.js";
import {assignableKey} from "./utils/assignableKey.js";

const HALF_LIFE_DAYS = 7;
const MS_PER_DAY = 86_400_000;
const MAX_AGE_DAYS = 90;
/** Max entries kept per frecency map (emoji, reaction, channel/guild, sticker) to bound storage. */
export const MAX_FRECENCY_ENTRIES = 100;

/** Keys that, assigned or deleted on a plain object, reach its prototype instead of one entry. */
const UNSAFE_JSON_KEYS = new Set(["__proto__", "prototype", "constructor"]);

/** The keys of a map from the server (or from storage) that name an entry, never the prototype. */
function safeKeys(obj: object): Set<string> {
	return new Set(Object.keys(obj).filter((key) => !UNSAFE_JSON_KEYS.has(key)));
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
	return value !== null && typeof value === "object" && !Array.isArray(value);
}

/** Narrowing helper for an existing frecency map entry; callers still sanitize every field
 * with `finiteNumber` / `Array.isArray` before trusting its contents. */
function isFreqObject(value: freq | undefined): value is freq {
	return isPlainObject(value);
}

function finiteNumber(value: unknown): number {
	return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

// Cap at 20 decimal digits (enough for epoch ms and 64-bit uint64/snowflake ids) to bound BigInt
// parse cost on hostile payloads; 1..20 ASCII digits cannot throw in BigInt().
const RECENT_USE_RE = /^\d{1,20}$/;

function isValidRecentUse(raw: unknown): raw is string {
	return typeof raw === "string" && RECENT_USE_RE.test(raw);
}

function parseRecentUse(raw: unknown): {raw: string; ts: bigint} | undefined {
	if (!isValidRecentUse(raw)) return undefined;
	return {raw, ts: BigInt(raw)};
}

function recentUseAgeDays(raw: unknown, now: number): number | undefined {
	if (!isValidRecentUse(raw)) return undefined;
	// Clamp future timestamps to age 0 (full weight) rather than dropping them: tolerates
	// minor client clock skew and preserves snowflake/uint64-scale ids from other clients.
	// Note: clamped future or snowflake-scale entries stay at age 0 and never age out on their own.
	const ageDays = Math.max(0, (now - Number(raw)) / MS_PER_DAY);
	return ageDays <= MAX_AGE_DAYS ? ageDays : undefined;
}

function isFreshTimestamp(raw: unknown, now: number): boolean {
	return recentUseAgeDays(raw, now) !== undefined;
}

function decayedWeight(recentUses: unknown, now: number): number {
	if (!Array.isArray(recentUses)) return 0;
	let weight = 0;
	for (const raw of recentUses) {
		const ageDays = recentUseAgeDays(raw, now);
		if (ageDays !== undefined) weight += 2 ** (-ageDays / HALF_LIFE_DAYS);
	}
	return weight;
}

// Newest 20 of two recent-use lists. Unparseable ids (or non-array lists; undefined is valid
// proto-JSON omission) are dropped instead of throwing inside the sort so one bad row degrades
// that entry only rather than blocking every sync (TASK-232). Duplicates are kept to match
// decayedWeight's per-use sum.
function mergeRecentUses(
	incoming: unknown,
	existing: unknown,
	opts?: {key?: string; quiet?: boolean},
): string[] {
	let malformed = 0;
	const lists: unknown[][] = [];
	for (const src of [incoming, existing]) {
		if (Array.isArray(src)) {
			lists.push(src);
		} else if (src !== undefined) {
			// null / non-array is malformed; undefined is proto-JSON's normal empty-repeated omission.
			malformed++;
		}
	}
	const parsed: {raw: string; ts: bigint}[] = [];
	for (const list of lists) {
		for (const item of list) {
			const entry = parseRecentUse(item);
			if (entry === undefined) {
				malformed++;
			} else {
				parsed.push(entry);
			}
		}
	}
	if (malformed > 0 && !opts?.quiet) {
		const where = opts?.key ? ` for "${opts.key}"` : "";
		console.warn(
			`favorites: dropped ${malformed} malformed recent-use entries${where} during merge`,
		);
	}
	return parsed
		.sort((a, b) => (b.ts > a.ts ? 1 : b.ts < a.ts ? -1 : 0))
		.slice(0, 20)
		.map((entry) => entry.raw);
}

function isStaleFrecency(entry: freq | undefined, now: number): boolean {
	if (!isPlainObject(entry)) return true;
	if (decayedWeight(entry.recentUses, now) > 0) return false;
	// Entries whose timestamps have all aged past MAX_AGE_DAYS weigh 0; score-only entries
	// (empty recentUses, e.g. legacy server data) survive until their score decays to 0.
	const hasTimestamps = Array.isArray(entry.recentUses) && entry.recentUses.length > 0;
	return hasTimestamps || !(finiteNumber(entry.score) > 0);
}

function evictFrecency(map: Record<string, freq>, now: number, protectedKey?: string): void {
	const keys = [...safeKeys(map)];
	if (keys.length <= MAX_FRECENCY_ENTRIES) return;
	const ranked: [string, number, number, number][] = [];
	for (const key of keys) {
		if (key === protectedKey) continue;
		const entry = map[key];
		if (isStaleFrecency(entry, now)) {
			delete map[key];
			continue;
		}
		ranked.push([
			key,
			decayedWeight(entry?.recentUses, now),
			finiteNumber(entry?.score),
			finiteNumber(entry?.totalUses),
		]);
	}
	const hasProtected =
		protectedKey !== undefined &&
		!UNSAFE_JSON_KEYS.has(protectedKey) &&
		Object.hasOwn(map, protectedKey);
	const limit = hasProtected ? MAX_FRECENCY_ENTRIES - 1 : MAX_FRECENCY_ENTRIES;
	if (ranked.length <= limit) return;
	// Decayed weight outranks raw score/totalUses so score-only legacy entries (weight 0) are
	// evicted first at the cap, matching picker ranking.
	ranked.sort((a, b) => b[1] - a[1] || b[2] - a[2] || b[3] - a[3]);
	for (let i = limit; i < ranked.length; i++) {
		delete map[ranked[i][0]];
	}
}

function recordFrecencyUse(
	map: Record<string, freq>,
	key: string,
	now: number,
	maxRecent: number,
): boolean {
	// Real frecency keys are numeric snowflake ids (custom emoji, sticker, channel/guild) or
	// Unicode emoji characters, so reserved prototype/constructor property names can never be valid keys.
	if (UNSAFE_JSON_KEYS.has(key) || !assignableKey(map, key)) return false;
	const existing = Object.hasOwn(map, key) ? map[key] : undefined;
	let obj: freq;
	if (isFreqObject(existing)) {
		obj = existing;
	} else {
		// Replace missing or corrupt non-object entries with a clean record.
		obj = {totalUses: 0, recentUses: [], frecency: -1, score: 0};
		map[key] = obj;
	}
	obj.totalUses = finiteNumber(obj.totalUses) + 1;
	const prior = Array.isArray(obj.recentUses) ? obj.recentUses : [];
	obj.recentUses = [String(Math.floor(now)), ...prior].slice(0, maxRecent);
	obj.score = finiteNumber(obj.score) + 100;
	evictFrecency(map, now, key);
	return true;
}

type ListDiff = {
	added?: string[];
	removed?: string[];
};

type FrecencyDiff = {
	added?: string[];
	removed?: string[];
	/** Pre-change [totalUses, score] baseline for entries modified locally since last sync. */
	changed?: Record<string, [number, number]>;
};

interface PendingDiff {
	gifs?: ListDiff;
	favorite_stickers?: ListDiff;
	favorite_emojis?: ListDiff;
	emojiFrecency?: FrecencyDiff;
	emojiReactionFrecency?: FrecencyDiff;
	guildAndChannelFrecency?: FrecencyDiff;
	sticker_frecency?: FrecencyDiff;
}

function buildSetDiff(current: Set<string>, old: Set<string>): ListDiff | undefined {
	const added = [...current.difference(old)];
	const removed = [...old.difference(current)];
	if (added.length === 0 && removed.length === 0) return undefined;
	const diff: ListDiff = {};
	if (added.length > 0) diff.added = added;
	if (removed.length > 0) diff.removed = removed;
	return diff;
}

function applyListDiff(current: readonly string[], diff: ListDiff | undefined): string[] {
	if (!isPlainObject(diff)) return [...current];
	const added = new Set(Array.isArray(diff.added) ? diff.added : []);
	const base = current.filter((k) => !added.has(k));
	if (Array.isArray(diff.removed)) {
		const seen = new Set(base);
		for (const k of diff.removed) {
			if (typeof k === "string" && !seen.has(k)) {
				seen.add(k);
				base.push(k);
			}
		}
	}
	return base;
}

function applyGifDiff(
	current: favandfreq["favoriteGifs"]["gifs"],
	diff: ListDiff | undefined,
): favandfreq["favoriteGifs"]["gifs"] {
	const res: favandfreq["favoriteGifs"]["gifs"] = {};
	const validDiff = isPlainObject(diff) ? diff : undefined;
	const added = new Set(validDiff && Array.isArray(validDiff.added) ? validDiff.added : []);
	for (const key of safeKeys(current)) {
		if (!added.has(key)) res[key] = structuredClone(current[key]);
	}
	if (validDiff && Array.isArray(validDiff.removed)) {
		for (const key of validDiff.removed) {
			if (typeof key === "string" && !UNSAFE_JSON_KEYS.has(key) && !Object.hasOwn(res, key)) {
				res[key] = {src: "", width: 0, height: 0, format: "GIF_TYPE_IMAGE", order: 0};
			}
		}
	}
	return res;
}

function buildFrecencyDiff(
	current: Record<string, freq>,
	old: Record<string, freq>,
): FrecencyDiff | undefined {
	const oldKeys = safeKeys(old);
	const curKeys = safeKeys(current);
	const added = [...curKeys.difference(oldKeys)];
	const removed = [...oldKeys.difference(curKeys)];
	const changed: Record<string, [number, number]> = {};
	for (const key of curKeys.intersection(oldKeys)) {
		const curTotal = finiteNumber(current[key]?.totalUses);
		const curScore = finiteNumber(current[key]?.score);
		const oldTotal = finiteNumber(old[key]?.totalUses);
		const oldScore = finiteNumber(old[key]?.score);
		if (curTotal !== oldTotal || curScore !== oldScore) {
			changed[key] = [oldTotal, oldScore];
		}
	}
	const hasChanged = Object.keys(changed).length > 0;
	if (added.length === 0 && removed.length === 0 && !hasChanged) return undefined;
	const diff: FrecencyDiff = {};
	if (added.length > 0) diff.added = added;
	if (removed.length > 0) diff.removed = removed;
	if (hasChanged) diff.changed = changed;
	return diff;
}

function applyFrecencyDiff(
	current: Record<string, freq>,
	diff: FrecencyDiff | undefined,
): Record<string, freq> {
	const res: Record<string, freq> = {};
	const validDiff = isPlainObject(diff) ? diff : undefined;
	const added = new Set(validDiff && Array.isArray(validDiff.added) ? validDiff.added : []);
	const changed =
		validDiff && isPlainObject(validDiff.changed)
			? (validDiff.changed as Record<string, unknown>)
			: undefined;
	for (const key of safeKeys(current)) {
		if (added.has(key)) continue;
		const cur = current[key];
		if (changed && Object.hasOwn(changed, key) && Array.isArray(changed[key])) {
			const [totalUses, score] = changed[key] as [unknown, unknown];
			res[key] = {
				totalUses: finiteNumber(totalUses),
				score: finiteNumber(score),
				recentUses: [],
				frecency: -1,
			};
		} else {
			res[key] = {
				totalUses: finiteNumber(cur?.totalUses),
				score: finiteNumber(cur?.score),
				recentUses: [],
				frecency: -1,
			};
		}
	}
	if (validDiff && Array.isArray(validDiff.removed)) {
		for (const key of validDiff.removed) {
			if (typeof key === "string" && !UNSAFE_JSON_KEYS.has(key) && !Object.hasOwn(res, key)) {
				res[key] = {totalUses: 0, score: 0, recentUses: [], frecency: -1};
			}
		}
	}
	return res;
}

const enum saveImportance {
	no = 0,
	verylow = 1,
	low = 2,
	medium = 3,
	high = 4,
}
interface permStore {
	current: {
		gifs: favandfreq["favoriteGifs"]["gifs"];
		emojiFrecency: favandfreq["emojiFrecency"]["emojis"];
		emojiReactionFrecency: favandfreq["emojiReactionFrecency"]["emojis"];
		guildAndChannelFrecency: favandfreq["guildAndChannelFrecency"]["guildAndChannels"];
		favorite_stickers: string[];
		sticker_frecency: favandfreq["sticker_frecency"]["stickers"];
		favorite_emojis: string[];
	};
	needsSave: saveImportance;
	lastSave: number;
	lastDecay: number;
	/** Compact delta from `current` back to the last-synced baseline; omitted when clean. */
	pending?: PendingDiff;
	/** Legacy full-snapshot field from older clients; read once on upgrade, never written. */
	old?: favandfreqimp;
}
type RecursivePartial<T> = {
	[P in keyof T]?: T[P] extends (infer U)[]
		? RecursivePartial<U>[]
		: T[P] extends object | undefined
			? RecursivePartial<T[P]>
			: T[P];
};

type favandfreqimp = Omit<
	favandfreq,
	| "application_command_frecency"
	| "favorite_soundboard_sounds"
	| "application_frecency"
	| "heard_sound_frecency"
	| "played_sound_frecency"
>;

export class Favorites {
	owner: Localuser;
	// ----- stuff that needs to store ----
	private gifs: favandfreq["favoriteGifs"]["gifs"] = {};
	private emojiFrecency: favandfreq["emojiFrecency"]["emojis"] = {};
	private emojiReactionFrecency: favandfreq["emojiReactionFrecency"]["emojis"] = {};
	private guildAndChannelFrecency: favandfreq["guildAndChannelFrecency"]["guildAndChannels"] = {};
	private favorite_stickers: string[] = [];
	private sticker_frecency: favandfreq["sticker_frecency"]["stickers"] = {};
	private favorite_emojis: string[] = [];
	needsSave: saveImportance = 0;
	lastSave = 0;
	lastDecay = 0;
	old!: favandfreqimp;
	/** Serialises favourites syncs: every saveNetwork (and the boot sync) chains on the
	 * previous run, so two merges never overlap a PATCH. The tail swallows rejections so
	 * one failed run can't poison the queue. */
	private syncChain?: Promise<void>;
	/** A queued saveNetwork() that has not started running yet: a duplicate saveNetwork()
	 * arriving before it begins returns this same promise instead of chaining an identical run. */
	private pendingSave?: Promise<void>;
	private enqueueSync<T>(fn: () => Promise<T>): Promise<T> {
		const prev = this.syncChain ?? Promise.resolve();
		const run = prev.then(fn);
		this.syncChain = run.then(
			() => undefined,
			() => undefined,
		);
		return run;
	}
	// ----- end of stuff that needs to store ----
	get info() {
		return this.owner.info;
	}
	get headers() {
		return this.owner.headers;
	}
	constructor(owner: Localuser) {
		this.owner = owner;
		this.setup();
	}
	get store() {
		return (this.owner.perminfo.favoriteStore ||= {}) as permStore;
	}
	hasGif(gif: string) {
		return Object.hasOwn(this.gifs, gif) && !!this.gifs[gif];
	}
	loadFromLocal() {
		const store: RecursivePartial<permStore> = isPlainObject(this.store)
			? (this.store as RecursivePartial<permStore>)
			: {};
		function deapClone<T>(clone: T): T {
			return JSON.parse(JSON.stringify(clone));
		}
		const current = isPlainObject(store.current) ? store.current : {};
		this.favorite_emojis = deapClone(
			Array.isArray(current.favorite_emojis) ? (current.favorite_emojis as string[]) : [],
		);
		this.sticker_frecency = deapClone(
			(isPlainObject(current.sticker_frecency)
				? current.sticker_frecency
				: {}) as favandfreq["sticker_frecency"]["stickers"],
		);
		this.favorite_stickers = deapClone(
			Array.isArray(current.favorite_stickers) ? (current.favorite_stickers as string[]) : [],
		);
		this.gifs = deapClone(
			(isPlainObject(current.gifs) ? current.gifs : {}) as favandfreq["favoriteGifs"]["gifs"],
		);
		this.emojiFrecency = deapClone(
			(isPlainObject(current.emojiFrecency)
				? current.emojiFrecency
				: {}) as favandfreq["emojiFrecency"]["emojis"],
		);
		this.emojiReactionFrecency = deapClone(
			(isPlainObject(current.emojiReactionFrecency)
				? current.emojiReactionFrecency
				: {}) as favandfreq["emojiReactionFrecency"]["emojis"],
		);
		this.guildAndChannelFrecency = deapClone(
			(isPlainObject(current.guildAndChannelFrecency)
				? current.guildAndChannelFrecency
				: {}) as favandfreq["guildAndChannelFrecency"]["guildAndChannels"],
		);

		this.needsSave = store.needsSave || 0;
		this.lastSave = store.lastSave || Date.now();
		this.lastDecay = store.lastDecay || Date.now();

		const hadLegacyOld = store.old !== undefined;
		if (store.pending === undefined && isPlainObject(store.old)) {
			const rawOld = deapClone(store.old) as Record<string, unknown>;
			const favGifs = isPlainObject(rawOld.favoriteGifs) ? rawOld.favoriteGifs : {};
			const emjFreq = isPlainObject(rawOld.emojiFrecency) ? rawOld.emojiFrecency : {};
			const reactFreq = isPlainObject(rawOld.emojiReactionFrecency)
				? rawOld.emojiReactionFrecency
				: {};
			const chanFreq = isPlainObject(rawOld.guildAndChannelFrecency)
				? rawOld.guildAndChannelFrecency
				: {};
			const favEmj = isPlainObject(rawOld.favorite_emojis) ? rawOld.favorite_emojis : {};
			const favStik = isPlainObject(rawOld.favorite_stickers) ? rawOld.favorite_stickers : {};
			const stikFreq = isPlainObject(rawOld.sticker_frecency) ? rawOld.sticker_frecency : {};
			this.old = {
				favoriteGifs: {
					gifs: (isPlainObject(favGifs.gifs)
						? favGifs.gifs
						: {}) as favandfreq["favoriteGifs"]["gifs"],
					hideTooltip: false,
				},
				emojiFrecency: {
					emojis: (isPlainObject(emjFreq.emojis)
						? emjFreq.emojis
						: {}) as favandfreq["emojiFrecency"]["emojis"],
				},
				emojiReactionFrecency: {
					emojis: (isPlainObject(reactFreq.emojis)
						? reactFreq.emojis
						: {}) as favandfreq["emojiReactionFrecency"]["emojis"],
				},
				guildAndChannelFrecency: {
					guildAndChannels: (isPlainObject(chanFreq.guildAndChannels)
						? chanFreq.guildAndChannels
						: {}) as favandfreq["guildAndChannelFrecency"]["guildAndChannels"],
				},
				favorite_emojis: {
					emojis: Array.isArray(favEmj.emojis)
						? favEmj.emojis.filter((k): k is string => typeof k === "string")
						: [],
				},
				favorite_stickers: {
					sticker_ids: Array.isArray(favStik.sticker_ids)
						? favStik.sticker_ids.filter((k): k is string => typeof k === "string")
						: [],
				},
				sticker_frecency: {
					stickers: (isPlainObject(stikFreq.stickers)
						? stikFreq.stickers
						: {}) as favandfreq["sticker_frecency"]["stickers"],
				},
			};
		} else {
			const pending = isPlainObject(store.pending)
				? (deapClone(store.pending) as PendingDiff)
				: undefined;
			this.old = {
				favoriteGifs: {
					gifs: applyGifDiff(this.gifs, pending?.gifs),
					hideTooltip: false,
				},
				emojiFrecency: {
					emojis: applyFrecencyDiff(this.emojiFrecency, pending?.emojiFrecency),
				},
				emojiReactionFrecency: {
					emojis: applyFrecencyDiff(this.emojiReactionFrecency, pending?.emojiReactionFrecency),
				},
				guildAndChannelFrecency: {
					guildAndChannels: applyFrecencyDiff(
						this.guildAndChannelFrecency,
						pending?.guildAndChannelFrecency,
					),
				},
				favorite_emojis: {
					emojis: applyListDiff(this.favorite_emojis, pending?.favorite_emojis),
				},
				favorite_stickers: {
					sticker_ids: applyListDiff(this.favorite_stickers, pending?.favorite_stickers),
				},
				sticker_frecency: {
					stickers: applyFrecencyDiff(this.sticker_frecency, pending?.sticker_frecency),
				},
			};
		}

		// Reclaim the legacy full-duplicate `old` blob immediately on upgrade.
		if (hadLegacyOld) {
			this.saveLocal();
		}
	}
	private buildPending(): PendingDiff | undefined {
		if (!this.old) return undefined;
		const pending: PendingDiff = {};
		const gifs = buildSetDiff(safeKeys(this.gifs), safeKeys(this.old.favoriteGifs?.gifs ?? {}));
		if (gifs) pending.gifs = gifs;
		const stickers = buildSetDiff(
			new Set(this.favorite_stickers),
			new Set(this.old.favorite_stickers?.sticker_ids ?? []),
		);
		if (stickers) pending.favorite_stickers = stickers;
		const emojis = buildSetDiff(
			new Set(this.favorite_emojis),
			new Set(this.old.favorite_emojis?.emojis ?? []),
		);
		if (emojis) pending.favorite_emojis = emojis;
		const emojiFrecency = buildFrecencyDiff(
			this.emojiFrecency,
			this.old.emojiFrecency?.emojis ?? {},
		);
		if (emojiFrecency) pending.emojiFrecency = emojiFrecency;
		const emojiReactionFrecency = buildFrecencyDiff(
			this.emojiReactionFrecency,
			this.old.emojiReactionFrecency?.emojis ?? {},
		);
		if (emojiReactionFrecency) pending.emojiReactionFrecency = emojiReactionFrecency;
		const guildAndChannelFrecency = buildFrecencyDiff(
			this.guildAndChannelFrecency,
			this.old.guildAndChannelFrecency?.guildAndChannels ?? {},
		);
		if (guildAndChannelFrecency) pending.guildAndChannelFrecency = guildAndChannelFrecency;
		const stickerFrecency = buildFrecencyDiff(
			this.sticker_frecency,
			this.old.sticker_frecency?.stickers ?? {},
		);
		if (stickerFrecency) pending.sticker_frecency = stickerFrecency;
		return Object.keys(pending).length > 0 ? pending : undefined;
	}
	saveLocal() {
		const save: permStore = {
			current: {
				emojiFrecency: this.emojiFrecency,
				gifs: this.gifs,
				emojiReactionFrecency: this.emojiReactionFrecency,
				guildAndChannelFrecency: this.guildAndChannelFrecency,
				favorite_stickers: this.favorite_stickers,
				sticker_frecency: this.sticker_frecency,
				favorite_emojis: this.favorite_emojis,
			},
			lastDecay: this.lastDecay,
			lastSave: this.lastSave,
			needsSave: this.needsSave,
		};
		const pending = this.buildPending();
		if (pending) save.pending = pending;
		this.owner.perminfo.favoriteStore = save;
	}
	saveNetwork(): Promise<void> {
		// Two quick favourite toggles can start two saves, and the boot sync can overlap one:
		// chain them, so the next merge starts only after the previous PATCH settled and the
		// baseline it left behind. An overlapping merge would GET a server copy the first
		// PATCH had already changed and re-add its delta. If a save is already queued and has
		// not started yet, return its promise instead of chaining a duplicate run.
		if (this.pendingSave) return this.pendingSave;
		const run = this.enqueueSync(() => {
			this.pendingSave = undefined;
			return this.runSaveNetwork();
		});
		this.pendingSave = run;
		return run;
	}
	private async runSaveNetwork() {
		// Merge the server's copy first: writing without it would undo another device's
		// changes. Can't read it (offline, an error page): keep the save pending for next
		// time. startSync leaves the baseline at the server copy it merged, so while the
		// PATCH below is in flight the stored delta is the local delta alone: a saveLocal in
		// that window, or a tab close before it resolves, persists nothing the next merge
		// would double-count.
		let synced = true;
		try {
			synced = await this.startSync(false, false);
		} catch (e) {
			console.error("Couldn't sync favourites before saving:", e);
			synced = false;
		}
		if (!synced) {
			// No server copy (the GET failed, or the merge threw): nothing was merged and
			// there is nothing to send — keep the save pending for next time. Persist anyway,
			// so the store carries the untouched current + the local delta instead of going
			// stale: a reload here must not resurrect entries the baseline has already seen.
			this.saveLocal();
			return;
		}
		const body: {settings: favandfreqimp} = {
			settings: {
				favoriteGifs: {
					gifs: this.gifs,
					hideTooltip: false,
				},
				emojiFrecency: {
					emojis: this.emojiFrecency,
				},
				emojiReactionFrecency: {
					emojis: this.emojiReactionFrecency,
				},
				guildAndChannelFrecency: {
					guildAndChannels: this.guildAndChannelFrecency,
				},
				favorite_stickers: {sticker_ids: this.favorite_stickers},
				sticker_frecency: {
					stickers: this.sticker_frecency,
				},
				favorite_emojis: {emojis: this.favorite_emojis},
			},
		};
		const sentPayload = JSON.stringify(body);
		const res = await apiFetch(this.info.api + "/users/@me/settings-proto/2/json", {
			method: "PATCH",
			headers: this.headers,
			body: sentPayload,
		}).catch(() => undefined);
		if (res?.ok) {
			this.lastSave = Date.now();
			this.old = (JSON.parse(sentPayload) as {settings: favandfreqimp}).settings;
			if (!this.buildPending()) this.needsSave = saveImportance.no;
		} else {
			console.error("Couldn't save favourites:", res ? "HTTP " + res.status : "offline");
			// No rewind: the baseline already sits at the server copy this merge started
			// from (startSync advanced it), so the stored delta is the local delta alone and
			// the next sync retries it against the unchanged server copy.
		}
		this.saveLocal();
	}
	/** Merges the server's favourites in. False when the server didn't answer with them. */
	async startSync(save = true, commitOld = true): Promise<boolean> {
		const sat = await apiFetch(this.info.api + "/users/@me/settings-proto/2/json", {
			headers: this.headers,
		});
		if (!sat.ok) return false;
		const res: {settings?: Partial<favandfreq>} | null = await sat.json();
		const settings = isPlainObject(res?.settings) ? (res.settings as Partial<favandfreq>) : {};
		//TODO remove this eventually
		delete this.emojiReactionFrecency["undefined"];
		delete this.store.current?.emojiReactionFrecency?.["undefined"];
		// The fork's proto-JSON emits an empty map as {} with no nested `emojis` object, so the
		// legacy-key migration must tolerate absent/null nested maps (every empty-map account
		// was throwing "Cannot convert undefined or null to object" here).
		if (isPlainObject(settings.emojiReactionFrecency?.emojis)) {
			delete settings.emojiReactionFrecency.emojis["undefined"];
		}
		// Capture the server copy pristine: the merge below re-points `settings`' sub-objects
		// at merged state and mutates its freq entries in place, so the capture deep-clones
		// first and guards each leaf (a malformed legacy store must not crash the sync). A
		// section the GET leaves out is not merged either — keep the baseline's section for
		// it, so a rewound baseline doesn't turn every local entry into an "added" one.
		const pristine = structuredClone(settings) as Partial<favandfreq>;
		const serverCopy: favandfreqimp = {
			favoriteGifs: isPlainObject(pristine.favoriteGifs?.gifs)
				? {
						gifs: pristine.favoriteGifs.gifs,
						hideTooltip: pristine.favoriteGifs?.hideTooltip ?? false,
					}
				: structuredClone(this.old.favoriteGifs),
			emojiFrecency: isPlainObject(pristine.emojiFrecency?.emojis)
				? {emojis: pristine.emojiFrecency.emojis}
				: structuredClone(this.old.emojiFrecency),
			emojiReactionFrecency: isPlainObject(pristine.emojiReactionFrecency?.emojis)
				? {emojis: pristine.emojiReactionFrecency.emojis}
				: structuredClone(this.old.emojiReactionFrecency),
			guildAndChannelFrecency: isPlainObject(pristine.guildAndChannelFrecency?.guildAndChannels)
				? {guildAndChannels: pristine.guildAndChannelFrecency.guildAndChannels}
				: structuredClone(this.old.guildAndChannelFrecency),
			favorite_stickers: Array.isArray(pristine.favorite_stickers?.sticker_ids)
				? {sticker_ids: pristine.favorite_stickers.sticker_ids}
				: structuredClone(this.old.favorite_stickers),
			sticker_frecency: isPlainObject(pristine.sticker_frecency?.stickers)
				? {stickers: pristine.sticker_frecency.stickers}
				: structuredClone(this.old.sticker_frecency),
			favorite_emojis: Array.isArray(pristine.favorite_emojis?.emojis)
				? {emojis: pristine.favorite_emojis.emojis}
				: structuredClone(this.old.favorite_emojis),
		};
		this.saveDifs(settings, save, commitOld);
		// A sync that will PATCH (commitOld=false, the saveNetwork path) leaves the baseline
		// at the server copy the merge started from instead of the pre-merge baseline:
		// while its PATCH is in flight the stored delta is the local delta alone, a failed
		// PATCH needs no rewind, and success advances the baseline to the sent payload. With
		// commitOld=true (the boot sync) saveDifs already committed the merged clone.
		if (!commitOld) this.setOld(serverCopy);
		return true;
	}
	async setup() {
		try {
			this.loadFromLocal();
			// The boot sync joins saveNetwork's chain: a save firing mid-boot must not merge
			// against a half-synced baseline.
			await this.enqueueSync(() => this.startSync());
		} catch (e) {
			console.error(e);
		}
	}
	getOld(): favandfreqimp {
		return this.old;
	}
	setOld(newold: favandfreqimp) {
		this.old = structuredClone(newold);
		this.saveLocal();
		return;
	}
	mixNewOldNetwork(
		newf: {[key: string]: freq},
		old: {[key: string]: freq},
		net: {[key: string]: freq},
	) {
		const oldKeys = safeKeys(old);
		const newKeys = safeKeys(newf);
		const removedKeys = oldKeys.difference(newKeys);
		const addedKeys = newKeys.difference(oldKeys);
		for (const key of removedKeys) {
			delete net[key];
		}
		// Drop non-object server rows and sanitize unmerged server rows before merging so one
		// malformed server entry degrades that row only instead of blocking every sync.
		const mergedKeys = new Set([...newKeys].filter((k) => isPlainObject(newf[k])));
		for (const key of safeKeys(net)) {
			const netEmj = net[key];
			if (!isPlainObject(netEmj)) {
				console.warn(`favorites: dropped malformed frecency entry "${key}" from server copy`);
				delete net[key];
			} else if (!mergedKeys.has(key)) {
				// Always normalize unmerged server rows: proto-JSON omits empty recentUses
				// (undefined -> [] quietly), while non-arrays/bad ids sanitize with a warning.
				netEmj.recentUses = mergeRecentUses(undefined, netEmj.recentUses, {key});
			}
		}
		// Own entries only: `net[key]` is truthy for inherited names (toString), whose built-in
		// function the merge would then write onto.
		for (const key of addedKeys) {
			const newEmj = newf[key];
			if (!isPlainObject(newEmj)) continue;
			if (Object.hasOwn(net, key)) {
				const netEmj = net[key];
				netEmj.totalUses = finiteNumber(netEmj.totalUses) + finiteNumber(newEmj.totalUses);
				netEmj.score = finiteNumber(netEmj.score) + finiteNumber(newEmj.score);
				netEmj.recentUses = mergeRecentUses(newEmj.recentUses, netEmj.recentUses, {key});
			} else {
				net[key] = newEmj;
			}
		}
		const sharedKeys = newKeys.intersection(oldKeys);
		for (const key of sharedKeys) {
			const oldEmj = old[key];
			const newEmj = newf[key];
			if (!isPlainObject(newEmj)) continue;
			if (Object.hasOwn(net, key)) {
				const netEmj = net[key];
				netEmj.totalUses =
					finiteNumber(netEmj.totalUses) +
					finiteNumber(newEmj.totalUses) -
					finiteNumber(oldEmj?.totalUses);
				netEmj.score =
					finiteNumber(netEmj.score) + finiteNumber(newEmj.score) - finiteNumber(oldEmj?.score);

				netEmj.recentUses = mergeRecentUses(newEmj.recentUses, netEmj.recentUses, {key});
			} else {
				net[key] = newEmj;
			}
		}
	}
	saveDifs(diffs: Partial<favandfreq>, save = true, commitOld = true) {
		// Work on a clone of the baseline, and defer every this.* assignment to the end: a
		// section that throws mid-merge (a malformed server entry) must leave current and
		// baseline consistent, or the next saveLocal would persist other devices' changes
		// as local delta. The sections are disjoint, so deferring changes no merge input.
		const old = structuredClone(this.getOld());
		const assign: (() => void)[] = [];
		if (isPlainObject(diffs.favoriteGifs?.gifs)) {
			const oldKeys = safeKeys(old.favoriteGifs.gifs);
			const newKeys = safeKeys(this.gifs);
			const removedKeys = oldKeys.difference(newKeys);
			const addedKeys = newKeys.difference(oldKeys);
			for (const key of removedKeys) {
				delete diffs.favoriteGifs.gifs[key];
			}
			for (const key of addedKeys) {
				diffs.favoriteGifs.gifs[key] = this.gifs[key];
			}
			const merged = diffs.favoriteGifs.gifs;
			assign.push(() => {
				old.favoriteGifs.gifs = this.gifs = merged;
			});
		}

		if (Array.isArray(diffs.favorite_stickers?.sticker_ids)) {
			const oldKeys = new Set(old.favorite_stickers.sticker_ids);
			const newKeys = new Set(this.favorite_stickers);
			const removedKeys = oldKeys.difference(newKeys);
			const addedKeys = newKeys.difference(oldKeys);

			diffs.favorite_stickers.sticker_ids = diffs.favorite_stickers.sticker_ids.filter(
				(_) => !removedKeys.has(_),
			);

			diffs.favorite_stickers.sticker_ids = [
				...new Set([...diffs.favorite_stickers.sticker_ids, ...addedKeys]),
			];

			const merged = diffs.favorite_stickers.sticker_ids;
			assign.push(() => {
				old.favorite_stickers.sticker_ids = this.favorite_stickers = merged;
			});
		}

		if (Array.isArray(diffs.favorite_emojis?.emojis)) {
			const oldKeys = new Set(old.favorite_emojis.emojis);
			const newKeys = new Set(this.favorite_emojis);
			const removedKeys = oldKeys.difference(newKeys);
			const addedKeys = newKeys.difference(oldKeys);

			diffs.favorite_emojis.emojis = diffs.favorite_emojis.emojis.filter(
				(_) => !removedKeys.has(_),
			);

			diffs.favorite_emojis.emojis = [...new Set([...diffs.favorite_emojis.emojis, ...addedKeys])];

			const merged = diffs.favorite_emojis.emojis;
			assign.push(() => {
				old.favorite_emojis.emojis = this.favorite_emojis = merged;
			});
		}

		const now = Date.now();
		if (isPlainObject(diffs.emojiFrecency?.emojis)) {
			this.mixNewOldNetwork(
				this.emojiFrecency,
				old.emojiFrecency.emojis,
				diffs.emojiFrecency.emojis,
			);
			evictFrecency(diffs.emojiFrecency.emojis, now);
			const merged = diffs.emojiFrecency.emojis;
			assign.push(() => {
				old.emojiFrecency.emojis = this.emojiFrecency = merged;
			});
		}
		if (isPlainObject(diffs.emojiReactionFrecency?.emojis)) {
			this.mixNewOldNetwork(
				this.emojiReactionFrecency,
				old.emojiReactionFrecency.emojis,
				diffs.emojiReactionFrecency.emojis,
			);
			evictFrecency(diffs.emojiReactionFrecency.emojis, now);
			const merged = diffs.emojiReactionFrecency.emojis;
			assign.push(() => {
				old.emojiReactionFrecency.emojis = this.emojiReactionFrecency = merged;
			});
		}
		if (isPlainObject(diffs.guildAndChannelFrecency?.guildAndChannels)) {
			this.mixNewOldNetwork(
				this.guildAndChannelFrecency,
				old.guildAndChannelFrecency.guildAndChannels,
				diffs.guildAndChannelFrecency.guildAndChannels,
			);
			evictFrecency(diffs.guildAndChannelFrecency.guildAndChannels, now);
			const merged = diffs.guildAndChannelFrecency.guildAndChannels;
			assign.push(() => {
				old.guildAndChannelFrecency.guildAndChannels = this.guildAndChannelFrecency = merged;
			});
		}

		if (isPlainObject(diffs.sticker_frecency?.stickers)) {
			this.mixNewOldNetwork(
				this.sticker_frecency,
				old.sticker_frecency.stickers,
				diffs.sticker_frecency.stickers,
			);
			evictFrecency(diffs.sticker_frecency.stickers, now);
			const merged = diffs.sticker_frecency.stickers;
			assign.push(() => {
				old.sticker_frecency.stickers = this.sticker_frecency = merged;
			});
		}

		for (const write of assign) write();
		if (commitOld) this.setOld(old);

		this.decayScore(save);
	}
	favoriteGifs() {
		return structuredClone(Object.values(this.gifs).sort((a, b) => a.order - b.order));
	}
	favoriteStickers() {
		return structuredClone(this.favorite_stickers);
	}
	stickersFreq() {
		return Object.entries(this.sticker_frecency).sort((a, b) => b[1].score - a[1].score);
	}
	favoriteEmojis() {
		return structuredClone(this.favorite_emojis);
	}
	emojiReactFreq() {
		const now = Date.now();
		return Object.entries(this.emojiReactionFrecency)
			.map(
				(entry) =>
					[entry, decayedWeight(entry[1]?.recentUses, now), entry[1]?.totalUses ?? 0] as const,
			)
			.sort((a, b) => b[1] - a[1] || b[2] - a[2])
			.map(([entry]) => entry);
	}
	emojiRecentsMerged(): [string, freq & {weight: number}][] {
		const now = Date.now();
		const keys = new Set([
			...Object.keys(this.emojiFrecency),
			...Object.keys(this.emojiReactionFrecency),
		]);
		const merged: [string, freq & {weight: number}][] = [];
		for (const key of keys) {
			const comp = this.emojiFrecency[key];
			const react = this.emojiReactionFrecency[key];
			const weight = decayedWeight(comp?.recentUses, now) + decayedWeight(react?.recentUses, now);
			const totalUses = (comp?.totalUses ?? 0) + (react?.totalUses ?? 0);
			const score = (comp?.score ?? 0) + (react?.score ?? 0);
			// Newest-first, capped at 20: the synthetic entry must keep the same
			// recentUses invariant the real maps write (quiet: render-path getter).
			const recentUses = mergeRecentUses(comp?.recentUses, react?.recentUses, {quiet: true});
			merged.push([
				key,
				{
					totalUses,
					recentUses,
					frecency: -1,
					score,
					weight,
				},
			]);
		}
		// Entries whose uses have all decayed past 90 days weigh 0 and only clog
		// the rail; drop them here where recents are ranked.
		return merged
			.filter(([, e]) => e.weight > 0)
			.sort((a, b) => b[1].weight - a[1].weight || b[1].totalUses - a[1].totalUses);
	}
	async addEmoji(nameOrID: string) {
		if (!recordFrecencyUse(this.emojiFrecency, nameOrID, Date.now(), 20)) return;
		await this.save(saveImportance.low);
	}
	async addStickerFreq(id: string) {
		if (!recordFrecencyUse(this.sticker_frecency, id, Date.now(), 20)) return;
		await this.save(saveImportance.low);
	}
	async addReactEmoji(nameOrID: string) {
		if (nameOrID === "undefined" || nameOrID === undefined) return;
		if (!recordFrecencyUse(this.emojiReactionFrecency, nameOrID, Date.now(), 20)) return;
		await this.save(saveImportance.low);
	}
	async addChannelGuild(ID: string) {
		if (!recordFrecencyUse(this.guildAndChannelFrecency, ID, Date.now(), 5)) return;
		await this.save(saveImportance.verylow);
	}
	async unfavoriteGif(name: string) {
		delete this.gifs[name];
		await this.save(saveImportance.high);
	}

	async favoriteSticker(id: string) {
		if (this.favorite_stickers.includes(id)) return;
		this.favorite_stickers.push(id);
		await this.save(saveImportance.high);
	}
	async unfavoriteSticker(id: string) {
		this.favorite_stickers = this.favorite_stickers.filter((_) => _ !== id);
		await this.save(saveImportance.high);
	}

	async favoriteEmoji(idorname: string) {
		if (this.favorite_emojis.includes(idorname)) return;
		this.favorite_emojis.push(idorname);
		await this.save(saveImportance.high);
	}
	async unfavoriteEmoji(idorname: string) {
		this.favorite_emojis = this.favorite_emojis.filter((_) => _ !== idorname);
		await this.save(saveImportance.high);
	}

	async favoriteGif(
		name: string,
		gif: Omit<favandfreq["favoriteGifs"]["gifs"][""], "order" | "format">,
	) {
		if (!assignableKey(this.gifs, name)) return;
		this.gifs[name] = {
			...gif,
			width: Math.round(gif.width),
			height: Math.round(gif.height),
			format: "GIF_TYPE_IMAGE",
			// After the last one (a count would reuse a removed gif's place).
			order: Math.max(0, ...Object.values(this.gifs).map((g) => g.order || 0)) + 1,
		};
		await this.save(saveImportance.high);
	}
	async removeFavoriteGif(name: string) {
		delete this.gifs[name];
		await this.save(saveImportance.high);
	}

	async decayScore(save = true) {
		const now = Date.now();
		const delta = (now - this.lastDecay) / 1000 / 60 / 60 / 12;
		if (delta < 1) {
			//Don't decay scores if less than 12 hours since last decay
			return;
		}
		// Did some math and I found I liked these values for g and n
		// f\left(x\right)=\left(\frac{x}{g}+1\right)^{-n}
		const decay = (delta / 20 + 1) ** -0.35;
		for (const kind of [
			this.emojiFrecency,
			this.emojiReactionFrecency,
			this.guildAndChannelFrecency,
			this.sticker_frecency,
		]) {
			for (const key of safeKeys(kind)) {
				const thing = kind[key];
				if (!isPlainObject(thing)) {
					delete kind[key];
					continue;
				}
				// Whole numbers (Math.trunc: `^= 0` wrapped scores past 2^31 negative).
				thing.score = Math.trunc(thing.score * decay) || 0;
				if (isStaleFrecency(thing, now)) {
					delete kind[key];
					continue;
				}
				if (Array.isArray(thing.recentUses) && thing.recentUses.length > 0) {
					thing.recentUses = thing.recentUses.filter((raw) => isFreshTimestamp(raw, now));
				}
			}
			evictFrecency(kind, now);
		}
		this.lastDecay = now;
		if (save) await this.save(saveImportance.low);
	}

	async save(importance: saveImportance) {
		this.needsSave = Math.max(this.needsSave, importance);
		this.saveLocal();
		let time = 0;
		switch (this.needsSave) {
			case saveImportance.no:
			case saveImportance.verylow:
				return;
			case saveImportance.low:
				time = 24 * 60 * 60 * 1000;
				break;
			case saveImportance.medium:
				time = 30 * 60 * 1000;
				break;
			case saveImportance.high:
				await this.saveNetwork();
				return;
		}
		if (this.lastSave + time < Date.now()) {
			await this.saveNetwork();
			return;
		}
	}
}
