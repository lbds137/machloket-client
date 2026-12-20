import {describe, expect, it, onTestFinished, vi} from "vitest";

// The app's modules import each other in cycles that evaluate correctly only in the entry's
// order (index.ts imports localuser first).
await import("./localuser");
const {Channel} = await import("./channel");

describe("submitting a slash command", () => {
	it("a second Enter while the first is still sending runs the command once", async () => {
		const pending: ((ok: boolean) => void)[] = [];
		const submit = vi.fn(() => new Promise<boolean>((res) => pending.push(res)));
		const dropState = vi.fn();
		const restoreDom = vi.fn();
		const channel = Object.assign(Object.create(Channel.prototype), {
			curCommand: {submit},
			dropCommandState: dropState,
			restoreComposer: restoreDom,
		}) as InstanceType<typeof Channel>;
		// localuser is a getter-only accessor on the prototype, so shadowing it takes
		// defineProperty (an own-property definition); plain assignment would trip the
		// accessor's missing setter.
		Object.defineProperty(channel, "localuser", {
			value: {channelfocus: channel},
			configurable: true,
		});

		const first = channel.submitCommand();
		const second = channel.submitCommand();
		for (const answer of pending) answer(true);
		await Promise.all([first, second]);

		expect(submit).toHaveBeenCalledTimes(1);
		expect(dropState).toHaveBeenCalledTimes(1);
		expect(restoreDom).toHaveBeenCalledTimes(1);
	});

	it("after a refused submit (a validation error), Enter can send again", async () => {
		const submit = vi.fn(async () => false);
		const dropState = vi.fn();
		const restoreDom = vi.fn();
		const channel = Object.assign(Object.create(Channel.prototype), {
			curCommand: {submit},
			dropCommandState: dropState,
			restoreComposer: restoreDom,
		}) as InstanceType<typeof Channel>;
		Object.defineProperty(channel, "localuser", {
			value: {channelfocus: channel},
			configurable: true,
		});

		await channel.submitCommand();
		await channel.submitCommand();

		expect(submit).toHaveBeenCalledTimes(2);
		expect(dropState).not.toHaveBeenCalled();
		expect(restoreDom).not.toHaveBeenCalled();
	});

	it("a finished POST off-focus drops the command state, leaves the composer DOM alone", async () => {
		// The real dropCommandState removes its watch from the shared typebox: a bare one
		// will do (nothing here reads .markdown).
		const typebox = document.createElement("div");
		typebox.id = "typebox";
		document.body.append(typebox);
		onTestFinished(() => typebox.remove());

		const pending: ((ok: boolean) => void)[] = [];
		const submit = vi.fn(() => new Promise<boolean>((res) => pending.push(res)));
		const forgetChannel = vi.fn();
		const watch = vi.fn();
		const restoreDom = vi.fn();
		const channel = Object.assign(Object.create(Channel.prototype), {
			curCommand: {submit, forgetChannel},
			curWatch: watch,
			restoreComposer: restoreDom,
		}) as InstanceType<typeof Channel>;
		for (const type of ["keydown", "keyup", "input"]) {
			typebox.addEventListener(type, watch);
		}
		Object.defineProperty(channel, "localuser", {
			value: {channelfocus: undefined},
			configurable: true,
		});

		const sending = channel.submitCommand();
		// The user moved on (another channel or a non-channel view) while the POST was in flight.
		pending[0](true);
		await sending;

		// The command was consumed either way: its state goes even off-focus — a kept state
		// would re-render the submitted command on returning, one Enter from sending it a
		// second time. The composer DOM belongs to the focused channel and stays untouched.
		expect(forgetChannel).toHaveBeenCalledWith(channel);
		expect(channel.curCommand).toBeUndefined();
		expect(restoreDom).not.toHaveBeenCalled();
		typebox.dispatchEvent(new Event("input"));
		expect(watch).not.toHaveBeenCalled();
	});

	it("a finished POST still tears down when the user stayed on the channel", async () => {
		const submit = vi.fn(async () => true);
		const dropState = vi.fn();
		const restoreDom = vi.fn();
		const channel = Object.assign(Object.create(Channel.prototype), {
			curCommand: {submit},
			dropCommandState: dropState,
			restoreComposer: restoreDom,
		}) as InstanceType<typeof Channel>;
		Object.defineProperty(channel, "localuser", {
			value: {channelfocus: channel},
			configurable: true,
		});

		await channel.submitCommand();

		expect(dropState).toHaveBeenCalledTimes(1);
		expect(restoreDom).toHaveBeenCalledTimes(1);
	});
});
