import {afterEach, expect, it} from "vitest";
import {clearStorageOnce} from "./setup";

const STORAGE_CLEARED = Symbol.for("machloket.test.storageCleared");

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
	const scope: Record<PropertyKey, unknown> = {[STORAGE_CLEARED]: true};
	localStorage.setItem("userinfos", JSON.stringify({users: {seeded: {}}, currentuser: "seeded"}));
	sessionStorage.setItem("currentuser", "seeded");

	clearStorageOnce(scope);

	expect(JSON.parse(localStorage.getItem("userinfos")!).currentuser).toBe("seeded");
	expect(sessionStorage.getItem("currentuser")).toBe("seeded");
});

it("treats the active iframe's globalThis as already cleared after setupFile load", () => {
	localStorage.setItem("userinfos", JSON.stringify({users: {kept: {}}, currentuser: "kept"}));
	sessionStorage.setItem("currentuser", "kept");

	clearStorageOnce();

	expect(JSON.parse(localStorage.getItem("userinfos")!).currentuser).toBe("kept");
	expect(sessionStorage.getItem("currentuser")).toBe("kept");
});
