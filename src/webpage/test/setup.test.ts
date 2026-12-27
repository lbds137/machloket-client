import {afterEach, expect, it} from "vitest";
import {STORAGE_CLEARED, clearStorageOnce} from "./setup";

afterEach(() => {
	localStorage.clear();
	sessionStorage.clear();
});

it("clears all localStorage and sessionStorage keys on first load for a scope and marks it via Symbol.for", () => {
	localStorage.setItem("userinfos", JSON.stringify({users: {stale: {}}, currentuser: null}));
	localStorage.setItem("userPreferences", JSON.stringify({theme: "dark"}));
	sessionStorage.setItem("currentuser", "stale");
	sessionStorage.setItem("machloket.sessionAccounts", JSON.stringify({users: {}}));
	const scope: Record<PropertyKey, unknown> = {};

	clearStorageOnce(scope);

	expect(localStorage.length).toBe(0);
	expect(sessionStorage.length).toBe(0);
	expect(Symbol.keyFor(STORAGE_CLEARED)).toBeTypeOf("string");
	expect(STORAGE_CLEARED in scope).toBe(true);
});

it("preserves storage seeded after the first load when re-evaluated in the same scope", () => {
	const scope: Record<PropertyKey, unknown> = {};
	clearStorageOnce(scope);

	localStorage.setItem("userinfos", JSON.stringify({users: {seeded: {}}, currentuser: "seeded"}));
	sessionStorage.setItem("currentuser", "seeded");

	clearStorageOnce(scope);

	expect(JSON.parse(localStorage.getItem("userinfos")!).currentuser).toBe("seeded");
	expect(sessionStorage.getItem("currentuser")).toBe("seeded");
});

it("honors a scope already marked via Symbol.for by a separate module evaluation", () => {
	// Simulates Vite loading setup.ts once as setupFiles and a second time under a different URL
	// via a test file's dynamic `import("./test/setup")` after top-level seeding or setDefaults().
	// Round-tripping through Symbol.keyFor/Symbol.for pins that the global symbol registry resolves
	// the same key across separate module evaluations.
	const registryKey = Symbol.keyFor(STORAGE_CLEARED);
	expect(registryKey).toBeTypeOf("string");
	const scope: Record<PropertyKey, unknown> = {[Symbol.for(registryKey!)]: true};
	localStorage.setItem("userinfos", JSON.stringify({users: {seeded: {}}, currentuser: "seeded"}));
	sessionStorage.setItem("currentuser", "seeded");

	clearStorageOnce(scope);

	expect(JSON.parse(localStorage.getItem("userinfos")!).currentuser).toBe("seeded");
	expect(sessionStorage.getItem("currentuser")).toBe("seeded");
});

it("marks globalThis on setupFile load and does not clear again on a repeat call", () => {
	// Confirms the setupFile evaluation marked the active iframe's globalThis (so another
	// module evaluation in the same iframe sees STORAGE_CLEARED) and that repeat calls preserve
	// storage seeded afterwards.
	expect(STORAGE_CLEARED in globalThis).toBe(true);
	localStorage.setItem("userinfos", JSON.stringify({users: {kept: {}}, currentuser: "kept"}));
	sessionStorage.setItem("currentuser", "kept");

	clearStorageOnce();

	expect(JSON.parse(localStorage.getItem("userinfos")!).currentuser).toBe("kept");
	expect(sessionStorage.getItem("currentuser")).toBe("kept");
});
