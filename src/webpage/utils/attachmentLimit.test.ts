import {expect, it} from "vitest";

// The app's modules import each other in cycles that evaluate correctly only in the entry's
// order (index.ts imports localuser first).
await import("../localuser");
const {I18n} = await import("../i18n");
const {splitBySize} = await import("./attachmentLimit");
await I18n.done;

const MB = 1024 * 1024;
const file = (name: string, size: number) => ({name, size});

it("takes a file exactly at the limit and leaves out one a byte over it", () => {
	const at = file("at.bin", 10 * MB);
	const over = file("over.bin", 10 * MB + 1);
	const {fits, refused} = splitBySize([at, over], 10 * MB);
	expect(fits).toEqual([at]);
	expect(refused).toContain("over.bin");
	expect(refused).toContain("10 MB");
	expect(refused).not.toContain("at.bin");
});

it("names every file it left out", () => {
	const {fits, refused} = splitBySize([file("a.bin", 11), file("b.bin", 12)], 10);
	expect(fits).toEqual([]);
	expect(refused).toMatch(/a\.bin.*b\.bin/);
});

it("says nothing when everything fits", () => {
	expect(splitBySize([file("a.bin", 5)], 10).refused).toBeNull();
});

it("lets everything through while the limit is unknown", () => {
	const big = file("big.bin", 5000 * MB);
	expect(splitBySize([big], undefined)).toEqual({fits: [big], refused: null});
});
