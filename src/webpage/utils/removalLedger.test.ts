import {expect, it} from "vitest";
import {
	addTombstones,
	clearTombstones,
	endedElsewhere,
	readRemovals,
	REMOVAL_CAP,
} from "./removalLedger";

it("a foreign or corrupt removals field reads as empty and never throws", () => {
	for (const removals of [undefined, null, 7, "x", [], [{at: 1}]]) {
		expect(readRemovals({removals})).toEqual({});
	}
});

it("junk entries are skipped, valid ones kept", () => {
	expect(
		readRemovals({
			removals: {a: {at: 1}, b: null, c: {at: "1"}, d: {}, e: 5, f: {at: Number.NaN}},
		}),
	).toEqual({a: {at: 1}});
});

it("addTombstones writes one entry per removed key in the same info", () => {
	const info: {removals?: unknown} = {};
	addTombstones(info, ["a", "b"], 10);
	expect(info.removals).toEqual({a: {at: 10}, b: {at: 10}});
});

it("addTombstones drops junk it finds and keeps earlier valid tombstones", () => {
	const info: {removals?: unknown} = {removals: {old: {at: 1}, junk: "x"}};
	addTombstones(info, ["a"], 2);
	expect(info.removals).toEqual({old: {at: 1}, a: {at: 2}});
});

it("the ledger is capped, oldest tombstone evicted first", () => {
	const info: {removals?: unknown} = {};
	for (let i = 0; i < REMOVAL_CAP; i++) addTombstones(info, [`k${i}`], 100 + i);
	addTombstones(info, ["newest"], 1000);
	const kept = readRemovals(info);
	expect(Object.keys(kept)).toHaveLength(REMOVAL_CAP);
	expect(kept.k0).toBeUndefined();
	expect(kept.k1).toEqual({at: 101});
	expect(kept.newest).toEqual({at: 1000});
});

it("clearTombstones deletes only the named keys", () => {
	const info: {removals?: unknown} = {removals: {a: {at: 1}, b: {at: 2}}};
	clearTombstones(info, ["a", "absent"]);
	expect(info.removals).toEqual({b: {at: 2}});
});

it("clearTombstones never adds a removals field to a store that has none", () => {
	const info: {removals?: unknown} = {};
	clearTombstones(info, ["a"]);
	expect("removals" in info).toBe(false);
});

it("ended elsewhere: every own key absent and one tombstoned", () => {
	const info = {users: {}, removals: {a: {at: 1}}};
	expect(endedElsewhere(info, ["a"])).toBe(true);
	// The refused re-key window: the removal at storeKeyUid alone is the removal.
	expect(endedElsewhere(info, ["b", "a"])).toBe(true);
});

it("a present own key means live, whatever tombstone sits elsewhere", () => {
	const info = {users: {b: {email: "x"}}, removals: {a: {at: 1}, b: {at: 1}}};
	expect(endedElsewhere(info, ["a", "b"])).toBe(false);
	expect(endedElsewhere(info, ["b"])).toBe(false);
});

it("an absent key with no tombstone is not ended (today's re-add stands)", () => {
	expect(endedElsewhere({users: {}, removals: {}}, ["a"])).toBe(false);
	expect(endedElsewhere({users: {}}, ["a"])).toBe(false);
});

it("undefined own keys (no refused window) are ignored, never read as absent-and-tombstoned", () => {
	const info = {users: {}, removals: {a: {at: 1}}};
	expect(endedElsewhere(info, ["a", undefined])).toBe(true);
	expect(endedElsewhere(info, [undefined])).toBe(false);
	expect(endedElsewhere({users: {a: {}}, removals: {}}, ["a", undefined])).toBe(false);
});

it("a junk tombstone is not a tombstone", () => {
	expect(endedElsewhere({users: {}, removals: {a: "x"}}, ["a"])).toBe(false);
});

it("a corrupt users field reads every key as absent, so only a tombstone ends it", () => {
	expect(endedElsewhere({users: null, removals: {a: {at: 1}}}, ["a"])).toBe(true);
	expect(endedElsewhere({users: null, removals: {}}, ["a"])).toBe(false);
});

it("the keys being tombstoned are never the ones evicted, even when kept tombstones carry later times", () => {
	const info: {removals?: unknown} = {};
	for (let i = 0; i < REMOVAL_CAP; i++) addTombstones(info, [`future${i}`], 9_999_999_999_999);
	addTombstones(info, ["now"], 1000);
	const kept = readRemovals(info);
	expect(kept.now).toEqual({at: 1000});
	expect(Object.keys(kept)).toHaveLength(REMOVAL_CAP);
});

it("a __proto__, constructor, or prototype key is a junk entry, not a prototype write", () => {
	const kept = readRemovals(
		JSON.parse(
			'{"removals": {"__proto__": {"at": 1}, "constructor": {"at": 2}, "prototype": {"at": 3}, "a": {"at": 4}}}',
		),
	);
	expect(Object.getPrototypeOf(kept)).not.toEqual({at: 1});
	expect((kept as Record<string, unknown>).at).toBeUndefined();
	expect(Object.keys(kept)).toEqual(["a"]);
	expect(kept.a).toEqual({at: 4});
});

it("inherited properties are neither present users nor tombstones", () => {
	expect(endedElsewhere({users: Object.create(null), removals: {}}, ["toString"])).toBe(false);
	expect(endedElsewhere({users: [], removals: {a: {at: 1}}}, ["a"])).toBe(true);
});
