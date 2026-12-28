/** Returns true when `key` is safe to read/write on a plain JS object without touching
 * prototype properties (`__proto__`, `constructor`, `prototype`). */
export function isSafeKey(key: string): boolean {
	return key !== "__proto__" && key !== "constructor" && key !== "prototype";
}
