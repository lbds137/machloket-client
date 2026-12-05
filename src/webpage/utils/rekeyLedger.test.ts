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

it("an anchor-agreeing insert supersedes the entry anchored at its own to-key (TASK-200)", () => {
	// The insert witnesses the same account arriving at X by a real adoption, so the old
	// X→Y onward move is dead history: keeping it would re-key the live record onto a
	// possibly-dead hop and can form cycles.
	const entries = {
		"x@x": {to: "y@x", serverurls: urls("y.test"), id: "id-1", token: null, at: 1},
	};
	const result = insertRekey(
		entries,
		"w@x",
		{to: "x@x", serverurls: urls("x.test"), id: "id-1", token: null, at: 2},
		{},
	);
	expect(result["w@x"]).toMatchObject({to: "x@x", id: "id-1"});
	expect(result["x@x"]).toBeUndefined();
});

it("a disagreeing anchor at the to-key keeps the onward entry beside the insert (TASK-200)", () => {
	// A different account's onward move is not this insert's dead history: that is the
	// id-mismatch prune's shape, owned by the fold's prune-on-read with its warn.
	const entries = {
		"x@x": {to: "y@x", serverurls: urls("y.test"), id: "id-2", token: null, at: 1},
	};
	const result = insertRekey(
		entries,
		"w@x",
		{to: "x@x", serverurls: urls("x.test"), id: "id-1", token: null, at: 2},
		{},
	);
	expect(result["w@x"]).toBeDefined();
	expect(result["x@x"]).toMatchObject({to: "y@x", id: "id-2"});
});

it("the token fallback decides supersession for an id-less pair (TASK-200)", () => {
	// Pre-READY moves anchor by token: the same move-time token is the same account, a
	// different one is not.
	const sameToken = insertRekey(
		{"x@x": {to: "y@x", serverurls: urls("y.test"), token: "t", at: 1}},
		"w@x",
		{to: "x@x", serverurls: urls("x.test"), token: "t", at: 2},
		{},
	);
	expect(sameToken["x@x"]).toBeUndefined();
	const otherToken = insertRekey(
		{"x@x": {to: "y@x", serverurls: urls("y.test"), token: "t", at: 1}},
		"w@x",
		{to: "x@x", serverurls: urls("x.test"), token: "t-prime", at: 2},
		{},
	);
	expect(otherToken["x@x"]).toBeDefined();
});

it("an id-less insert does not supersede an id-bearing onward entry (TASK-200)", () => {
	// The token fallback compares against the onward entry's token — null on an id-bearing
	// entry — so an id-less insert never matches it: kept.
	const entries = {
		"x@x": {to: "y@x", serverurls: urls("y.test"), id: "id-1", token: null, at: 1},
	};
	const result = insertRekey(
		entries,
		"w@x",
		{to: "x@x", serverurls: urls("x.test"), token: "pre-ready-t", at: 2},
		{},
	);
	expect(result["w@x"]).toBeDefined();
	expect(result["x@x"]).toMatchObject({to: "y@x", id: "id-1"});
});

it("the witnessed cycle shape is broken at insert: no B→C survives an agreeing A→B (TASK-200)", () => {
	// The witnessed shape C→A, B→C beside an inserting A→B used to yield the real cycle
	// C→B, B→C, A→B; the supersession deletes B→C, and a trace over the result visits no
	// key twice.
	let entries: Record<string, RekeyEntry> = {
		"c@x": {to: "a@x", serverurls: urls("a.test"), id: "id-1", token: null, at: 1},
		"b@x": {to: "c@x", serverurls: urls("c.test"), id: "id-1", token: null, at: 2},
	};
	entries = insertRekey(
		entries,
		"a@x",
		{to: "b@x", serverurls: urls("b.test"), id: "id-1", token: null, at: 3},
		{},
	);
	expect(entries["a@x"]).toMatchObject({to: "b@x"});
	expect(entries["b@x"]).toBeUndefined();
	expect(entries["c@x"]).toMatchObject({to: "b@x"});
	const seen = new Set<string>();
	for (let cursor = "a@x"; entries[cursor] !== undefined; cursor = entries[cursor]!.to) {
		expect(seen.has(cursor), cursor).toBe(false);
		seen.add(cursor);
	}
});

it("a batch sibling (batchKeys) does not supersede the onward sibling entry (TASK-200 review 3)", () => {
	// The dev button's pass inserts SIMULTANEOUS moves over one snapshot: neither insert
	// is later evidence of the other, and each twin's stale tab converges through its own
	// entry (R3-2). Only adoption and the heal — a genuine arrive-at-to witnessing —
	// supersede. batchKeys carries the keys the batch itself has already inserted.
	const first = insertRekey(
		{},
		"x@x",
		{to: "y@x", serverurls: urls("y.test"), id: "id-1", token: null, at: 1},
		{},
	);
	const result = insertRekey(
		first,
		"w@x",
		{to: "x@x", serverurls: urls("x.test"), id: "id-1", token: null, at: 2},
		{},
		{batchKeys: new Set(["x@x"])},
	);
	expect(result["w@x"]).toMatchObject({to: "x@x"});
	expect(result["x@x"]).toMatchObject({to: "y@x"});
});

it("a batch sibling does not compress an earlier sibling entry (TASK-200 review 2, F4)", () => {
	// Compression rewrites back-pointers with the new insert's identity fields — also
	// "later evidence", so the sibling keys gate it too: whichever order the dev
	// button's simultaneous inserts run in, both entries come out intact (W→X beside
	// X→Y, the recovery pin's shape; the sibling pin above drives the other order).
	const first = insertRekey(
		{},
		"w@x",
		{to: "x@x", serverurls: urls("x.test"), id: "id-1", token: null, at: 1},
		{},
	);
	const result = insertRekey(
		first,
		"x@x",
		{to: "y@x", serverurls: urls("y.test"), id: "id-1", token: null, at: 2},
		{},
		{batchKeys: new Set(["w@x"])},
	);
	expect(result["w@x"]).toMatchObject({to: "x@x"});
	expect(result["x@x"]).toMatchObject({to: "y@x"});
});

it("a batch move-back insert deletes the pre-existing reverse hop (TASK-204 review 3, finding 1)", () => {
	// The ledger holds X→W from an earlier recovery; the dev button re-resolves the
	// record at W back to X and inserts W→X. The insert is genuinely later evidence
	// against the PRE-EXISTING entry, so the default rules apply to it: the compression
	// rewrite lands X→X (a net move back) and the self-loop delete removes it — leaving
	// no 2-cycle for the fold to decline and the next save to "converge" through (the
	// entry-before-present-key branch would re-key the account back onto W). The
	// round-2 boolean opt-out was too wide: it disabled exactly this and let the cycle
	// survive.
	const pre = {
		"x@x": {to: "w@x", serverurls: urls("w.test"), id: "id-1", token: null, at: 1},
	};
	const result = insertRekey(
		pre,
		"w@x",
		{to: "x@x", serverurls: urls("x.test"), id: "id-1", token: null, at: 2},
		{},
		{batchKeys: new Set()},
	);
	expect(result["x@x"]).toBeUndefined();
	expect(result["w@x"]).toMatchObject({to: "x@x"});
});

it("compression keeps a rewritten pre-existing entry's own account, in either sibling order (TASK-204 review 4, finding 2)", () => {
	// Pre-existing P→W (id-W, P's account sitting at W); the batch then moves W→X (id-W —
	// the same account on) AND X→Y (id-X — a different account's move off X). Walking P
	// through the X→Y hop must not adopt id-X: P's account never moved to Y. Round 3's
	// wholesale rewrite did, order-dependently — W-first left P naming Y with X's
	// identity, and P's stale tab then re-added a duplicate id-W record at dead key P. The
	// anchor-match guard makes both orders leave P→X with id-W intact (a non-matching
	// entry keeps pointing where it did; the fold's prune-on-read owns the mismatch).
	const p = {to: "w@x", serverurls: urls("w.test"), id: "id-W", token: null, at: 1};
	const wFirst = insertRekey(
		insertRekey(
			{"p@x": p},
			"w@x",
			{to: "x@x", serverurls: urls("x.test"), id: "id-W", token: null, at: 2},
			{},
			{batchKeys: new Set()},
		),
		"x@x",
		{to: "y@x", serverurls: urls("y.test"), id: "id-X", token: null, at: 3},
		{},
		{batchKeys: new Set(["w@x"])},
	);
	expect(wFirst["p@x"]).toMatchObject({to: "x@x", id: "id-W"});
	const xFirst = insertRekey(
		insertRekey(
			{"p@x": p},
			"x@x",
			{to: "y@x", serverurls: urls("y.test"), id: "id-X", token: null, at: 2},
			{},
			{batchKeys: new Set()},
		),
		"w@x",
		{to: "x@x", serverurls: urls("x.test"), id: "id-W", token: null, at: 3},
		{},
		{batchKeys: new Set(["x@x"])},
	);
	expect(xFirst["p@x"]).toMatchObject({to: "x@x", id: "id-W"});
	expect(xFirst["w@x"]).toMatchObject({to: "x@x"});
	expect(xFirst["x@x"]).toMatchObject({to: "y@x"});
});

it("a mixed-anchor move-back insert still collapses the reverse hop (TASK-204 review 5, finding 1)", () => {
	// Round 5 finding 1: round 4's anchor-match guard declined EVERY non-matching mix,
	// so an id-bearing move-back over an id-less (pre-READY) reverse hop left the 2-cycle
	// alive — and the mover's next ordinary save re-keyed the record back onto the dead
	// hop (D2's entry branch matches the id-less entry by token). Compression collapses
	// unless it can prove a DIFFERENT account — the fold-prune's own positive-id-mismatch
	// test — so both mixed orders collapse again, as round 3's wholesale rewrite did.
	const result = insertRekey(
		{"x@x": {to: "w@x", serverurls: urls("w.test"), id: undefined, token: "tok-T", at: 1}},
		"w@x",
		{to: "x@x", serverurls: urls("x.test"), id: "same-id", token: null, at: 2},
		{},
		{batchKeys: new Set()},
	);
	expect(result["x@x"]).toBeUndefined();
	expect(result["w@x"]).toMatchObject({to: "x@x", id: "same-id"});
});

it("the opposite mixed-anchor move-back (id-less insert over an id-bearing hop) collapses too (TASK-204 review 5, finding 1)", () => {
	const result = insertRekey(
		{"x@x": {to: "w@x", serverurls: urls("w.test"), id: "id-1", token: null, at: 1}},
		"w@x",
		{to: "x@x", serverurls: urls("x.test"), id: undefined, token: "tok-T", at: 2},
		{},
		{batchKeys: new Set()},
	);
	expect(result["x@x"]).toBeUndefined();
	expect(result["w@x"]).toMatchObject({to: "x@x", token: "tok-T"});
});

it("a mixed-anchor forward chain still compresses (TASK-204 review 5, finding 1)", () => {
	const result = insertRekey(
		{"x@x": {to: "w@x", serverurls: urls("w.test"), id: undefined, token: "tok-T", at: 1}},
		"w@x",
		{to: "v@x", serverurls: urls("v.test"), id: "id-1", token: null, at: 2},
		{},
		{batchKeys: new Set()},
	);
	expect(result["x@x"]).toMatchObject({to: "v@x", id: "id-1"});
});
