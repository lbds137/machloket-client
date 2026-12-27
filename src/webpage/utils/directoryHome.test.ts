import {afterAll, expect, it, vi} from "vitest";

const getDirectory = vi
	.spyOn(navigator.storage, "getDirectory")
	.mockResolvedValue({} as FileSystemDirectoryHandle);
const persist = vi.spyOn(navigator.storage, "persist").mockResolvedValue(true);

await import("../localuser");
const {Directory} = await import("./utils");

const getDirectoryCallsAtImport = getDirectory.mock.calls.length;
const persistCallsAtImport = persist.mock.calls.length;

afterAll(() => {
	getDirectory.mockRestore();
	persist.mockRestore();
});

it("does not probe OPFS eagerly at module load", () => {
	expect(getDirectoryCallsAtImport).toBe(0);
	expect(persistCallsAtImport).toBe(0);
});

it("lazily opens OPFS, clears cache on rejection, and caches success", async () => {
	persist.mockRejectedValueOnce(new DOMException("blocked", "SecurityError"));
	getDirectory.mockRejectedValueOnce(new DOMException("ephemeral", "UnknownError"));

	await expect(Directory.home).rejects.toThrow("ephemeral");
	expect(getDirectory).toHaveBeenCalledTimes(1);

	const handle = {} as FileSystemDirectoryHandle;
	persist.mockResolvedValueOnce(true);
	getDirectory.mockResolvedValueOnce(handle);

	const first = await Directory.home;
	const second = await Directory.home;
	expect(second).toBe(first);
	expect(first.handle).toBe(handle);
	expect(getDirectory).toHaveBeenCalledTimes(2);
});
