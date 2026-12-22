abstract class SnowFlake {
	public readonly id: string;
	constructor(id: string) {
		this.id = id;
	}
	getUnixTime(): number {
		return SnowFlake.stringToUnixTime(this.id);
	}
	/** Whether `id` is a real id: a 64-bit number's digits, so `BigInt` takes it and its time is
	 * a date. Servers' answers aren't checked, and one bad id mustn't take a whole list down. */
	static isId(id: unknown): id is string {
		return typeof id === "string" && /^\d{1,20}$/.test(id);
	}
	/** Which of the CDN's default avatars (`/embed/avatars/N.png`) `id` has; the first for one
	 * that isn't a real id. */
	static defaultAvatarIndex(id: unknown): number {
		return SnowFlake.isId(id) ? Number((BigInt(id) >> 22n) % 6n) : 0;
	}
	static stringToUnixTime(str: string) {
		try {
			return Number((BigInt(str) >> 22n) + 1420070400000n);
		} catch {
			throw new Error(
				`The ID is corrupted, it's ${JSON.stringify(str)} when it should be some number.`,
			);
		}
	}
	static DateToID(date: Date) {
		return ((BigInt(+date) - 1420070400000n) << 22n).toString();
	}
	/** Orders ids oldest first, exactly (ids pass 2^53, so Number() rounds them). An id that
	 * isn't a number (a pending send's) is newer than any that is. */
	static compareIds(a: string, b: string): number {
		const real = /^\d+$/;
		if (!real.test(a) || !real.test(b)) return +!real.test(a) - +!real.test(b);
		const diff = BigInt(a) - BigInt(b);
		return diff > 0n ? 1 : diff < 0n ? -1 : 0;
	}
}
export {SnowFlake};
