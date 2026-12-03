import {expect, it} from "vitest";
import {
	clearRekeyTokensForUid,
	type EntryUrls,
	insertRekey,
	peekRekey,
	pruneRekeyOnIdMismatch,
	pruneRekeysFor,
	type RekeyEntry,
	readRekeys,
	rekeyAnchorMatches,
} from "./rekeyLedger";

/** Normalised instance URLs (idempotent under the app's normalisation) for `host`. */
const urls = (host: string): EntryUrls => ({
	api: `https://${host}/v9`,
	cdn: `https://${host}/cdn`,
	gateway: `wss://${host}/gateway`,
	wellknown: `https://${host}`,
});

it("chain compression carries the new entry's identity fields wholesale (M-a)", () => {
	let entries = insertRekey(
		{},
		"a@x",
		{
			to: "b@x",
			serverurls: urls("b.test"),
			id: "id-1",
			token: null,
			at: 1,
		},
		{},
	);
	entries = insertRekey(
		entries,
		"b@x",
		{
			to: "c@x",
			serverurls: urls("c.test"),
			id: "id-1",
			token: null,
			at: 2,
		},
		{},
	);
	// A's entry points straight at C with C's serverurls (not the dead hop B's), keeping A's at.
	expect(entries["a@x"]).toEqual({
		to: "c@x",
		serverurls: urls("c.test"),
		id: "id-1",
		token: null,
		at: 1,
	});
	expect(entries["b@x"].to).toBe("c@x");
});

it("a move back deletes the rewritten entry — no self-loop survives (M-b)", () => {
	let entries = insertRekey(
		{},
		"a@x",
		{
			to: "b@x",
			serverurls: urls("b.test"),
			id: "id-1",
			token: null,
			at: 1,
		},
		{},
	);
	entries = insertRekey(
		entries,
		"b@x",
		{
			to: "a@x",
			serverurls: urls("a.test"),
			id: "id-1",
			token: null,
			at: 2,
		},
		{},
	);
	expect(entries["a@x"]).toBeUndefined();
	expect(entries["b@x"].to).toBe("a@x");
	for (const [key, entry] of Object.entries(entries)) {
		expect(entry.to, key).not.toBe(key);
	}
});

it("an insertion whose from equals its to writes nothing", () => {
	const existing = {
		"keep@x": {to: "z@x", serverurls: urls("z.test"), token: null, at: 3},
	};
	const entries = insertRekey(
		existing,
		"a@x",
		{
			to: "a@x",
			serverurls: urls("a.test"),
			token: null,
			at: 9,
		},
		{},
	);
	expect(entries).toBe(existing);
	expect(entries["a@x"]).toBeUndefined();
	expect(entries["keep@x"].to).toBe("z@x");
});

it("over cap, the oldest entry whose from-key holds no record is evicted", () => {
	let entries: Record<string, RekeyEntry> = {};
	for (let i = 1; i <= 16; i++) {
		entries = insertRekey(
			entries,
			`k${i}@x`,
			{
				to: `t${i}@x`,
				serverurls: urls(`t${i}.test`),
				token: null,
				at: i,
			},
			{},
		);
	}
	expect(Object.keys(entries)).toHaveLength(16);
	entries = insertRekey(
		entries,
		"k17@x",
		{
			to: "t17@x",
			serverurls: urls("t17.test"),
			token: null,
			at: 17,
		},
		{},
	);
	expect(Object.keys(entries)).toHaveLength(16);
	expect(entries["k1@x"]).toBeUndefined();
	expect(entries["k17@x"]).toBeDefined();

	// The smallest-at entry is protected by its own record: the next-smallest goes instead.
	let protectedEntries: Record<string, RekeyEntry> = {};
	for (let i = 1; i <= 16; i++) {
		protectedEntries = insertRekey(
			protectedEntries,
			`k${i}@x`,
			{
				to: `t${i}@x`,
				serverurls: urls(`t${i}.test`),
				token: null,
				at: i,
			},
			i === 1 ? {"k1@x": {}} : {},
		);
	}
	protectedEntries = insertRekey(
		protectedEntries,
		"k17@x",
		{
			to: "t17@x",
			serverurls: urls("t17.test"),
			token: null,
			at: 17,
		},
		{"k1@x": {}},
	);
	expect(protectedEntries["k1@x"]).toBeDefined();
	expect(protectedEntries["k2@x"]).toBeUndefined();
	expect(Object.keys(protectedEntries)).toHaveLength(16);
});

it("over-cap entries survive when every from-key holds a record", () => {
	const users = Object.fromEntries(Array.from({length: 17}, (_, i) => [`k${i + 1}@x`, {}]));
	let entries: Record<string, RekeyEntry> = {};
	for (let i = 1; i <= 17; i++) {
		entries = insertRekey(
			entries,
			`k${i}@x`,
			{
				to: `t${i}@x`,
				serverurls: urls(`t${i}.test`),
				token: null,
				at: i,
			},
			users,
		);
	}
	expect(Object.keys(entries)).toHaveLength(17);
});

it("an identical re-insert is a no-op — the old `at` stands", () => {
	let entries = insertRekey(
		{},
		"a@x",
		{
			to: "b@x",
			serverurls: urls("b.test"),
			id: "id-1",
			token: null,
			at: 5,
		},
		{},
	);
	entries = insertRekey(
		entries,
		"a@x",
		{
			to: "b@x",
			serverurls: urls("b.test"),
			id: "id-1",
			token: "anything-the-module-nulls",
			at: 99,
		},
		{},
	);
	expect(entries["a@x"].at).toBe(5);
});

it("a differing re-insert overwrites with the new `at`", () => {
	let entries = insertRekey(
		{},
		"a@x",
		{
			to: "b@x",
			serverurls: urls("b.test"),
			id: "id-1",
			token: null,
			at: 5,
		},
		{},
	);
	entries = insertRekey(
		entries,
		"a@x",
		{
			to: "c@x",
			serverurls: urls("c.test"),
			id: "id-1",
			token: null,
			at: 99,
		},
		{},
	);
	expect(entries["a@x"]).toMatchObject({to: "c@x", serverurls: urls("c.test"), at: 99});
});

it("the just-recorded entry is never the cap eviction's victim (round 2)", () => {
	// Sixteen protected entries at cap, then a new move whose from-key holds no record: the
	// write that records the move must not evict it in the same breath.
	let entries: Record<string, RekeyEntry> = {};
	const users: Record<string, unknown> = {};
	for (let i = 1; i <= 16; i++) {
		users[`k${i}@x`] = {};
		entries = insertRekey(
			entries,
			`k${i}@x`,
			{
				to: `t${i}@x`,
				serverurls: urls(`t${i}.test`),
				token: null,
				at: i,
			},
			users,
		);
	}
	expect(Object.keys(entries)).toHaveLength(16);
	entries = insertRekey(
		entries,
		"k17@x",
		{
			to: "t17@x",
			serverurls: urls("t17.test"),
			token: null,
			at: 17,
		},
		users,
	);
	expect(entries["k17@x"]).toBeDefined();
	expect(Object.keys(entries)).toHaveLength(17);
});

it("removal pruning deletes from-naming and to-naming entries, compressed ones included (L-c)", () => {
	const entries = {
		"a@x": {to: "c@x", serverurls: urls("c.test"), token: null, at: 1},
		"b@x": {to: "y@x", serverurls: urls("y.test"), token: null, at: 2},
		"z@x": {to: "w@x", serverurls: urls("w.test"), token: null, at: 3},
	};
	const lostC = pruneRekeysFor(entries, ["c@x"]);
	expect(lostC["a@x"]).toBeUndefined(); // A→C names C as to: gone with C
	expect(lostC["b@x"]).toBeDefined();
	const lostB = pruneRekeysFor(entries, ["b@x"]);
	expect(lostB["b@x"]).toBeUndefined(); // from-naming
	expect(lostB["z@x"]).toBeDefined();
	// Nothing named: the same record comes back.
	expect(pruneRekeysFor(entries, ["nope@x"])).toBe(entries);
});

it("an id-bearing entry stores token null; an id-less one keeps its token", () => {
	const withId = insertRekey(
		{},
		"a@x",
		{
			to: "b@x",
			serverurls: urls("b.test"),
			id: "id-1",
			token: "secret-token",
			at: 1,
		},
		{},
	);
	expect(withId["a@x"].token).toBeNull();
	const preReady = insertRekey(
		{},
		"c@x",
		{
			to: "d@x",
			serverurls: urls("d.test"),
			token: "pre-ready-token",
			at: 1,
		},
		{},
	);
	expect(preReady["c@x"].token).toBe("pre-ready-token");
});

it("prunes on a positive stored-id mismatch; a token mismatch alone never prunes", () => {
	const entries = {
		"a@x": {to: "b@x", serverurls: urls("b.test"), id: "id-1", token: null, at: 1},
		"c@x": {to: "d@x", serverurls: urls("d.test"), token: "t1", at: 2},
	};
	expect(pruneRekeyOnIdMismatch(entries, "a@x", {id: "id-2"})).not.toHaveProperty("a@x");
	expect(pruneRekeyOnIdMismatch(entries, "a@x", {id: "id-1"})).toBe(entries);
	// No stored id to compare: not evidence of a different account.
	expect(pruneRekeyOnIdMismatch(entries, "a@x", {})).toBe(entries);
	// Token mismatch is the READY-divergence shape: valid move history.
	expect(pruneRekeyOnIdMismatch(entries, "c@x", {token: "t2"})).toBe(entries);
	// An id-less (pre-READY) entry has no id to mismatch: a record that has since gained
	// its id is not positive evidence of a different account (the fold's first production
	// caller reaches exactly this shape).
	expect(pruneRekeyOnIdMismatch(entries, "c@x", {id: "id-9"})).toBe(entries);
	expect(pruneRekeyOnIdMismatch(entries, "missing@x", {id: "id-9"})).toBe(entries);
});

it("the accessor drops malformed and self-loop entries without throwing", () => {
	const info = {
		rekeys: {
			"not-an-object": "x",
			"bad-to@x": {serverurls: urls("b.test"), token: null, at: 1},
			"bad-urls@x": {
				to: "b@x",
				serverurls: {api: "nope", cdn: "x", gateway: "y", wellknown: "z"},
				at: 1,
			},
			"bad-at@x": {to: "b@x", serverurls: urls("b.test"), token: null, at: "1"},
			// An anchor-less entry (id absent AND token undefined) would make the token fallback
			// evaluate undefined === undefined — matching any token-less record (round 2).
			"no-anchor@x": {to: "b@x", serverurls: urls("b.test"), at: 1},
			"bad-id@x": {to: "b@x", serverurls: urls("b.test"), id: 42, token: null, at: 1},
			"bad-token@x": {to: "b@x", serverurls: urls("b.test"), token: 123, at: 1},
			"self@x": {to: "self@x", serverurls: urls("s.test"), token: null, at: 1},
			"ok@x": {to: "b@x", serverurls: urls("b.test"), id: "id-1", token: null, at: 1},
		},
	};
	expect(readRekeys(info)).toEqual({
		"ok@x": {to: "b@x", serverurls: urls("b.test"), id: "id-1", token: null, at: 1},
	});
	expect(readRekeys({rekeys: "garbage"})).toEqual({});
	expect(readRekeys({rekeys: ["array"]})).toEqual({});
	expect(readRekeys({})).toEqual({});
});

it("peekRekey validates exactly the one entry it is asked for", () => {
	const ok = {to: "b@x", serverurls: urls("b.test"), id: "id-1", token: null, at: 1};
	const info = {
		rekeys: {
			"ok@x": ok,
			"bad@x": {to: "b@x", serverurls: urls("b.test"), token: 123, at: 1},
			"self@x": {to: "self@x", serverurls: urls("s.test"), token: null, at: 1},
		},
	};
	expect(peekRekey(info, "ok@x")).toBe(ok);
	expect(peekRekey(info, "bad@x")).toBeUndefined();
	expect(peekRekey(info, "self@x")).toBeUndefined();
	expect(peekRekey(info, "missing@x")).toBeUndefined();
	expect(peekRekey({rekeys: "garbage"}, "ok@x")).toBeUndefined();
	expect(peekRekey({}, "ok@x")).toBeUndefined();
});

it("cookie conversion clears the token of entries naming the converted uid (L1)", () => {
	const entries = {
		"a@x": {to: "b@x", serverurls: urls("b.test"), token: "t-a", at: 1},
		"b@x": {to: "c@x", serverurls: urls("c.test"), token: "t-b", at: 2},
		"d@x": {to: "e@x", serverurls: urls("e.test"), token: null, at: 3},
		"f@x": {to: "g@x", serverurls: urls("g.test"), token: "t-f", at: 4},
	};
	const cleared = clearRekeyTokensForUid(entries, "b@x");
	expect(cleared["a@x"].token).toBeNull(); // names b as to
	expect(cleared["b@x"].token).toBeNull(); // names b as from
	expect(cleared["f@x"].token).toBe("t-f"); // unrelated
	expect(cleared["d@x"]).toBe(entries["d@x"]);
	// Nothing to clear: the same record comes back.
	expect(clearRekeyTokensForUid(cleared, "b@x")).toBe(cleared);
});

it("the anchor matches by id, falls back to token for id-less entries, and never on nothing", () => {
	const idEntry = {to: "b@x", serverurls: urls("b.test"), id: "id-1", token: null, at: 1};
	expect(rekeyAnchorMatches(idEntry, {id: "id-1", token: "rotated"})).toBe(true);
	expect(rekeyAnchorMatches(idEntry, {id: "id-2", token: null})).toBe(false);
	// Incomparable: the entry has an id, the instance predates READY and has none.
	expect(rekeyAnchorMatches(idEntry, {token: "t"})).toBe(false);
	const tokenEntry = {to: "b@x", serverurls: urls("b.test"), token: "t1", at: 1};
	expect(rekeyAnchorMatches(tokenEntry, {token: "t1"})).toBe(true);
	expect(rekeyAnchorMatches(tokenEntry, {token: "t2"})).toBe(false);
	expect(rekeyAnchorMatches(tokenEntry, {})).toBe(false);
	// A null-token entry (cookie conversion) has no anchor left.
	expect(rekeyAnchorMatches({...tokenEntry, token: null}, {token: "t1"})).toBe(false);
});
