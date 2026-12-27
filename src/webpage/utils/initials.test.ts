import {describe, expect, it} from "vitest";
import {appInitial, guildInitials} from "./initials";

describe("guildInitials", () => {
	it("takes the first letter of each whitespace-separated Latin word and strips possessive 's", () => {
		expect(guildInitials("Test Guild")).toBe("TG");
		expect(guildInitials("Alice's Cool Guild")).toBe("ACG");
		expect(guildInitials("Alice 's Guild")).toBe("AG");
		expect(guildInitials("Alice\u2019s Cool Guild")).toBe("ACG");
		expect(guildInitials("Alice \u2019s Guild")).toBe("AG");
		expect(guildInitials("Bob's")).toBe("B");
		expect(guildInitials("Bob\u2019s")).toBe("B");
		expect(guildInitials("Bob 's")).toBe("B");
		expect(guildInitials("Bob \u2019s")).toBe("B");
		expect(guildInitials("O'sullivan")).toBe("O");
		// Names that reduce to empty after possessive stripping fall back to the first grapheme
		// so a server icon in the rail is never rendered blank.
		expect(guildInitials("'s")).toBe("'");
		expect(guildInitials("\u2019s")).toBe("\u2019");
		expect(guildInitials("   Spaced   Out   ")).toBe("SO");
		// Punctuation stays attached to its whitespace-separated word (shared across guild rail,
		// emoji picker, sticker picker, and invite page).
		expect(guildInitials("C++ Club")).toBe("CC");
		expect(guildInitials("Foo-Bar")).toBe("F");
		expect(guildInitials("<img src=x onerror=alert(1)>")).toBe("<so");
		expect(guildInitials("")).toBe("");
		expect(guildInitials("   ")).toBe("");
		expect(guildInitials(null)).toBe("");
		expect(guildInitials(undefined)).toBe("");
	});

	it("shortens non-Latin scripts instead of leaving whole words behind", () => {
		expect(guildInitials("שלום עולם")).toBe("שע");
		expect(guildInitials("Привет Мир")).toBe("ПМ");
		expect(guildInitials("東京 サーバー")).toBe("東サ");
	});

	it("keeps surrogate pairs, ZWJ emoji, flags, and combining marks intact", () => {
		expect(guildInitials("🚀 Rocket")).toBe("🚀R");
		expect(guildInitials("👨‍👩‍👧‍👦 Family")).toBe("👨‍👩‍👧‍👦F");
		expect(guildInitials("🇮🇱 Guild")).toBe("🇮🇱G");
		expect(guildInitials("e\u0301cole franc\u0327aise")).toBe("e\u0301f");
	});
});

describe("appInitial", () => {
	it("returns the uppercased first grapheme and falls back when blank", () => {
		expect(appInitial("tzurot")).toBe("T");
		expect(appInitial("  helper")).toBe("H");
		expect(appInitial("🚀Rocket")).toBe("🚀");
		expect(appInitial("👨‍👩‍👧‍👦Family")).toBe("👨‍👩‍👧‍👦");
		expect(appInitial("e\u0301cole")).toBe("E\u0301");
		expect(appInitial("שלום")).toBe("ש");
		expect(appInitial("ßeta")).toBe("S");
		expect(appInitial("<script>")).toBe("<");
		expect(appInitial("")).toBe("?");
		expect(appInitial("   ")).toBe("?");
		expect(appInitial(null)).toBe("?");
		expect(appInitial(undefined)).toBe("?");
	});
});
