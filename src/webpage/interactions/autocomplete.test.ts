import {describe, expect, it, vi} from "vitest";
import {captureRequests} from "../test/setup";
import {API, messageIn} from "../test/interactionFixture";
import type {commandJson as commandJsonT, commandOptionJson} from "../jsontypes.js";

// The fixture loads localuser (and I18n) first; commands.js comes after.
const {Command} = await import("./commands.js");

const commandJson = (options: commandOptionJson[]): commandJsonT => ({
	id: "900",
	type: 1,
	application_id: "300",
	name: "ask",
	description: "",
	dm_permission: true,
	nsfw: false,
	global_popularity_rank: 0,
	handler: 1,
	version: "1",
	options,
});

const AUTO_STRING: commandOptionJson = {
	type: 3,
	name: "query",
	description: "",
	required: true,
	autocomplete: true,
};

/** A popup host, the way the app's #searchOptions exists for MDSearchOptions. */
function popupHost() {
	const searchOptions = document.createElement("div");
	searchOptions.id = "searchOptions";
	document.body.append(searchOptions);
	return searchOptions;
}

function cleanup(chip: HTMLElement, popup?: HTMLElement) {
	chip.remove();
	popup?.remove();
}

/** A command whose option states are `states` (render seeds them in options order), with the
 * FIRST option's chip in the DOM — its input is the autocomplete field. The POST recorder is
 * armed before anything fires. */
function autoCommand(
	options: commandOptionJson[],
	states: Record<string, string> = {},
	guildId = "100",
) {
	const {localuser, channel} = messageIn(guildId);
	const command = new Command(commandJson(options), localuser);
	command.state.set(
		channel as never,
		command.options.map((option) => ({option, state: states[option.name] ?? ""})),
	);
	const chip = command.options[0].toHTML(states[command.options[0].name] ?? "", channel as never);
	document.body.append(chip);
	const input = chip.querySelector("input") as HTMLInputElement;
	const sent = captureRequests(API + "/interactions");
	return {
		sent,
		localuser,
		channel: channel as never,
		command,
		chip,
		input,
		searchOptions: undefined as HTMLElement | undefined,
	};
}

/** Types `text` into `input` the way a paste or a keystroke arrives: an input event, no key. */
function typeInto(input: HTMLInputElement, text: string) {
	input.value = text;
	input.dispatchEvent(new Event("input", {bubbles: true}));
}

/** Cancels a typed test's still-pending debounce send, so a leftover timer can't fire into
 * the NEXT test's request recorder (captureRequests is keyed by URL, test-independent). */
function cancelDebounce(
	command: {options: {autoDebounce: WeakMap<object, ReturnType<typeof setTimeout>>}[]},
	channel: object,
) {
	const timer = command.options[0].autoDebounce.get(channel);
	if (timer !== undefined) clearTimeout(timer);
}

/** The bot's answer, as the gateway relays it to the invoking session only. */
function respond(localuser: unknown, nonce: string, choices: unknown[]) {
	return (localuser as {handleEvent: (e: unknown) => Promise<void>}).handleEvent({
		op: 0,
		t: "APPLICATION_COMMAND_AUTOCOMPLETE_RESPONSE",
		d: {id: "9", nonce, choices},
		s: 1,
	});
}

/** Past the client-chosen ~250ms send debounce. */
const afterDebounce = () => new Promise((r) => setTimeout(r, 300));
/** A tick for the fetch stub to record its body. */
const tick = () => new Promise((r) => setTimeout(r, 0));

describe("slash-command autocomplete", () => {
	it("typing into an autocomplete STRING option POSTs a type-4 interaction with the focused option", async () => {
		const {sent, channel, command, chip, input} = autoCommand([AUTO_STRING]);
		const searchOptions = popupHost();
		try {
			// Focusing the revealed field sends its own (empty-value) request; this test types
			// past it and pins the body the typed text produces.
			input.dispatchEvent(new Event("focus"));
			await tick();
			typeInto(input, "he");
			await afterDebounce();
			await tick();

			const typed = sent.filter(
				(_) =>
					(_ as {type: number}).type === 4 &&
					(_ as {data: {options: {value: unknown}[]}}).data.options[0].value === "he",
			);
			expect(typed).toHaveLength(1);
			// The whole body is pinned: the server's strict schema rejects extra fields silently.
			expect(typed[0]).toEqual({
				type: 4,
				nonce: expect.any(String),
				guild_id: "100",
				channel_id: "200",
				application_id: "300",
				session_id: "session-1",
				data: {
					id: "900",
					name: "ask",
					type: 1,
					version: "1",
					options: [{name: "query", type: 3, value: "he", focused: true}],
				},
			});
		} finally {
			cancelDebounce(command, channel);
			cleanup(chip, searchOptions);
		}
	});

	it("focusing the empty field sends once with an empty value", async () => {
		const {sent, chip, input} = autoCommand([AUTO_STRING]);
		try {
			input.dispatchEvent(new Event("focus"));
			await tick();

			expect(sent).toHaveLength(1);
			expect(sent[0]).toMatchObject({
				type: 4,
				data: {options: [{name: "query", value: "", focused: true}]},
			});
		} finally {
			cleanup(chip);
		}
	});

	it("a plain STRING option (no autocomplete flag) sends nothing when typed into", async () => {
		const {sent, chip, input} = autoCommand([
			{type: 3, name: "query", description: "", required: true},
		]);
		try {
			input.dispatchEvent(new Event("focus"));
			typeInto(input, "he");
			await afterDebounce();
			await tick();

			expect(sent).toHaveLength(0);
		} finally {
			cleanup(chip);
		}
	});

	it("the bot's choices render in the popup; picking fills the input with the display name", async () => {
		const searchOptions = popupHost();
		const {sent, localuser, channel, command, chip, input} = autoCommand([AUTO_STRING]);
		try {
			// REAL focus: the answer renders only while the user is in the field.
			input.focus();
			await tick();
			const nonce = (sent[0] as {nonce: string}).nonce;
			await respond(localuser, nonce, [
				{name: "first", value: "one"},
				{name: "second", value: "two"},
			]);

			// The bot's FIRST choice lands on top: the host prepends each row, so the server's
			// order feeds in reversed — and the top row is what Enter/Tab commit (preselected).
			const rows = [...searchOptions.children].map((c) => c.textContent);
			expect(rows).toEqual(["first", "second"]);
			expect(searchOptions.querySelector("span.selected")?.textContent).toBe("first");

			const firstRow = [...searchOptions.children].find(
				(c) => c.textContent === "first",
			) as HTMLElement;
			firstRow.click();
			expect(input.value).toBe("first");
			expect(command.getState(command.options[0], channel)).toBe("first");
		} finally {
			cleanup(chip, searchOptions);
		}
	});

	it("an INTEGER pick wires the recorded number; free text over it wires the parse again", async () => {
		const searchOptions = popupHost();
		const {sent, localuser, channel, command, chip, input} = autoCommand([
			{type: 4, name: "count", description: "", required: true, autocomplete: true},
		]);
		try {
			// REAL focus: the answer renders only while the user is in the field.
			input.focus();
			await tick();
			await respond(localuser, (sent[0] as {nonce: string}).nonce, [{name: "ten", value: 10}]);
			(searchOptions.querySelector("span") as HTMLElement).click();
			expect(input.value).toBe("ten");

			const submit = () => command.submit(document.createElement("div"), channel);
			await submit();
			expect(sent[1]).toMatchObject({
				type: 2,
				data: {options: [{name: "count", type: 4, value: 10}]},
			});

			// A successful submit resets the composer (the state is dropped, as in production);
			// re-seed it for the next round, mirroring what the still-open field holds.
			const seed = (state: string) =>
				command.state.set(channel as never, [{option: command.options[0], state}]);
			seed("ten");
			typeInto(input, "7");
			await submit();
			expect(sent[2]).toMatchObject({
				type: 2,
				data: {options: [{name: "count", type: 4, value: 7}]},
			});

			// A non-numeric type-in keeps blocking the send, as it always did.
			seed("7");
			typeInto(input, "abc");
			await expect(submit()).resolves.toBe(false);
		} finally {
			cancelDebounce(command, channel);
			cleanup(chip, searchOptions);
		}
	});

	it("a response to a superseded send renders nothing; the latest send's answer does", async () => {
		const searchOptions = popupHost();
		const {sent, channel, command, localuser, chip, input} = autoCommand([AUTO_STRING]);
		try {
			typeInto(input, "a");
			await afterDebounce();
			await tick();
			typeInto(input, "b");
			await afterDebounce();
			await tick();
			expect(sent).toHaveLength(2);
			// REAL focus: the field is the one the user is in (non-empty, so no focus send).
			input.focus();
			const nonce1 = (sent[0] as {nonce: string}).nonce;
			const nonce2 = (sent[1] as {nonce: string}).nonce;

			await respond(localuser, nonce1, [{name: "stale", value: "s"}]);
			expect(searchOptions.childElementCount).toBe(0);

			await respond(localuser, nonce2, [{name: "fresh", value: "f"}]);
			expect(searchOptions.textContent).toContain("fresh");
		} finally {
			cancelDebounce(command, channel);
			cleanup(chip, searchOptions);
		}
	});

	it("a keystroke whose debounce fires mid-flight queues exactly one follow-up with the newer text", async () => {
		vi.useFakeTimers();
		const searchOptions = popupHost();
		const originalFetch = globalThis.fetch;
		let calls = 0;
		let release!: () => void;
		const gate = new Promise<void>((resolve) => {
			release = resolve;
		});
		// Every call still goes through the recorder; the FIRST POST's ANSWER is held back
		// until release, so it hangs in flight without hiding its body from `sent`.
		globalThis.fetch = ((...args: Parameters<typeof fetch>) => {
			const result = originalFetch(...args);
			if (++calls === 1) {
				return (async () => {
					await gate;
					return result;
				})() as ReturnType<typeof fetch>;
			}
			return result;
		}) as typeof fetch;
		// Built under fake timers, so the destructured chip is hoisted for the finally.
		let field: {chip: HTMLElement} | undefined;
		try {
			const built = autoCommand([AUTO_STRING]);
			field = built;
			const {sent, localuser, input} = built;
			typeInto(input, "a");
			await vi.advanceTimersByTimeAsync(300); // POST A, hung in flight
			expect(sent).toHaveLength(1);
			const nonceA = (sent[0] as {nonce: string}).nonce;
			typeInto(input, "b");
			await vi.advanceTimersByTimeAsync(300); // the debounce fires mid-flight
			// The ask is not lost: it is queued, not sent (still one POST in flight).
			expect(sent).toHaveLength(1);

			release();
			await vi.advanceTimersByTimeAsync(50); // A settles, the queued flush sends B
			expect(sent).toHaveLength(2);
			expect((sent[1] as {data: {options: {value: string}[]}}).data.options[0].value).toBe("b");

			// A's answer, arriving after B became the latest, drops via the stale guard.
			await respond(localuser, nonceA, [{name: "stale", value: "s"}]);
			expect(searchOptions.childElementCount).toBe(0);
		} finally {
			globalThis.fetch = originalFetch;
			vi.useRealTimers();
			if (field) cleanup(field.chip, searchOptions);
		}
	});

	it("an answer arriving after a successful submit renders nothing", async () => {
		const searchOptions = popupHost();
		const {sent, channel, command, localuser, chip, input} = autoCommand([AUTO_STRING]);
		try {
			input.dispatchEvent(new Event("focus"));
			await tick();
			const nonce = (sent[0] as {nonce: string}).nonce;
			// The command gets filled, sent, and torn down: the field is gone with the state.
			command.state.set(channel as never, [{option: command.options[0], state: "done"}]);
			await expect(command.submit(document.createElement("div"), channel)).resolves.toBe(true);

			await respond(localuser, nonce, [{name: "late", value: "l"}]);
			expect(searchOptions.childElementCount).toBe(0);
		} finally {
			cancelDebounce(command, channel);
			cleanup(chip, searchOptions);
		}
	});

	it("an answer arriving after an exitCommand teardown renders nothing", async () => {
		const searchOptions = popupHost();
		const {sent, channel, command, localuser, chip, input} = autoCommand([AUTO_STRING]);
		try {
			input.dispatchEvent(new Event("focus"));
			await tick();
			const nonce = (sent[0] as {nonce: string}).nonce;
			// exitCommand's path: the channel's whole command memory goes.
			command.forgetChannel(channel);
			await respond(localuser, nonce, [{name: "late", value: "l"}]);
			expect(searchOptions.childElementCount).toBe(0);
		} finally {
			cleanup(chip, searchOptions);
		}
	});

	it("a successful submit cancels a pending autocomplete debounce and queued flush even without exitCommand", async () => {
		vi.useFakeTimers();
		const searchOptions = popupHost();
		const originalFetch = globalThis.fetch;
		let autoCalls = 0;
		let release!: () => void;
		const gate = new Promise<void>((resolve) => {
			release = resolve;
		});
		// Hold the FIRST type-4 autocomplete POST in flight; let the type-2 invoke submit settle immediately.
		globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
			const result = originalFetch(input, init);
			const body = typeof init?.body === "string" ? (JSON.parse(init.body) as {type?: number}) : {};
			if (body.type === 4 && ++autoCalls === 1) {
				return (async () => {
					await gate;
					return result;
				})() as ReturnType<typeof fetch>;
			}
			return result;
		}) as typeof fetch;
		let chipRef: HTMLElement | undefined;
		try {
			const {sent, channel, command, chip, input} = autoCommand([AUTO_STRING]);
			chipRef = chip;
			typeInto(input, "a");
			await vi.advanceTimersByTimeAsync(300); // type-4 POST A hung in flight
			expect(sent.filter((b) => (b as {type: number}).type === 4)).toHaveLength(1);
			typeInto(input, "b");
			await vi.advanceTimersByTimeAsync(300); // queued flush for "b"
			typeInto(input, "bc"); // pending debounce for "bc"

			// Direct submit() without Channel.exitCommand / forgetChannel:
			await expect(command.submit(document.createElement("div"), channel)).resolves.toBe(true);
			release(); // A settles; neither queued flush nor pending debounce may fire
			await vi.advanceTimersByTimeAsync(400);
			expect(sent.filter((b) => (b as {type: number}).type === 4)).toHaveLength(1);
		} finally {
			release();
			globalThis.fetch = originalFetch;
			vi.useRealTimers();
			if (chipRef) cleanup(chipRef, searchOptions);
		}
	});

	it("forgetChannel cancels a pending debounce and a queued flush", async () => {
		vi.useFakeTimers();
		const searchOptions = popupHost();
		const originalFetch = globalThis.fetch;
		let calls = 0;
		let release!: () => void;
		const gate = new Promise<void>((resolve) => {
			release = resolve;
		});
		// The FIRST autocomplete POST hangs in flight; every other call goes through.
		globalThis.fetch = ((...args: Parameters<typeof fetch>) => {
			const result = originalFetch(...args);
			if (++calls === 1) {
				return (async () => {
					await gate;
					return result;
				})() as ReturnType<typeof fetch>;
			}
			return result;
		}) as typeof fetch;
		// Built under fake timers, so the chip is hoisted for the finally.
		let chipRef: HTMLElement | undefined;
		try {
			const {sent, channel, command, chip, input} = autoCommand([AUTO_STRING]);
			chipRef = chip;
			typeInto(input, "a");
			await vi.advanceTimersByTimeAsync(300); // POST A, hung in flight
			expect(sent).toHaveLength(1);
			typeInto(input, "b");
			await vi.advanceTimersByTimeAsync(300); // the ask queues, no body
			expect(sent).toHaveLength(1);

			command.forgetChannel(channel); // kills the debounce, the queue and the latest
			release(); // A settles
			await vi.advanceTimersByTimeAsync(100);
			// The queued flush died with the teardown: no POST ever.
			expect(sent).toHaveLength(1);
		} finally {
			release();
			globalThis.fetch = originalFetch;
			vi.useRealTimers();
			if (chipRef) cleanup(chipRef, searchOptions);
		}
	});

	it("picking a choice while a round is outstanding ends the asking, leaving the field alive", async () => {
		vi.useFakeTimers();
		const searchOptions = popupHost();
		const originalFetch = globalThis.fetch;
		let calls = 0;
		let release!: () => void;
		const gate = new Promise<void>((resolve) => {
			release = resolve;
		});
		// The SECOND autocomplete POST (the typed one) hangs in flight; every other call
		// still passes through the recorder, its answer only held back for that one.
		globalThis.fetch = ((...args: Parameters<typeof fetch>) => {
			const result = originalFetch(...args);
			if (++calls === 2) {
				return (async () => {
					await gate;
					return result;
				})() as ReturnType<typeof fetch>;
			}
			return result;
		}) as typeof fetch;
		let field: {chip: HTMLElement} | undefined;
		try {
			const built = autoCommand([AUTO_STRING]);
			field = built;
			const {sent, localuser, input} = built;
			// REAL focus: the answer renders only while the user is in the field.
			input.focus();
			await vi.advanceTimersByTimeAsync(50);
			await respond(localuser, (sent[0] as {nonce: string}).nonce, [
				{name: "one", value: "1"},
				{name: "two", value: "2"},
			]);
			expect(searchOptions.childElementCount).toBe(2);

			typeInto(input, "p");
			await vi.advanceTimersByTimeAsync(300); // POST 2, hung in flight
			const nonce2 = (sent[1] as {nonce: string}).nonce;

			// The user picks while that round is outstanding: the pick ends the asking.
			const row = searchOptions.querySelector("span") as HTMLElement;
			row.click();
			expect(searchOptions.childElementCount).toBe(0);

			release(); // the outstanding round settles…
			await vi.advanceTimersByTimeAsync(50);
			// …and its answer drops: no popup over the pick.
			await respond(localuser, nonce2, [{name: "stale", value: "s"}]);
			expect(searchOptions.childElementCount).toBe(0);

			// The field must not be dead: the pick freed it, so typing sends fresh.
			typeInto(input, "x");
			await vi.advanceTimersByTimeAsync(300);
			expect(sent).toHaveLength(3);
			expect((sent[2] as {data: {options: {value: string}[]}}).data.options[0].value).toBe("x");
		} finally {
			globalThis.fetch = originalFetch;
			vi.useRealTimers();
			if (field) cleanup(field.chip, searchOptions);
		}
	});

	it("an answer for a field the user has left renders nothing", async () => {
		const searchOptions = popupHost();
		const {sent, localuser, chip, input} = autoCommand([AUTO_STRING]);
		const other = document.createElement("input");
		document.body.append(other);
		try {
			// REAL focus sends the ask; the user then leaves the field before it answers.
			input.focus();
			await tick();
			const nonce = (sent[0] as {nonce: string}).nonce;
			other.focus();
			await respond(localuser, nonce, [{name: "one", value: "1"}]);
			// No popup over the field the user moved to.
			expect(searchOptions.childElementCount).toBe(0);
		} finally {
			other.remove();
			cleanup(chip, searchOptions);
		}
	});

	it("picking clears a pending debounce: no POST after the pick", async () => {
		const searchOptions = popupHost();
		const {sent, channel, command, localuser, chip, input} = autoCommand([AUTO_STRING]);
		try {
			input.focus();
			await tick();
			await respond(localuser, (sent[0] as {nonce: string}).nonce, [{name: "one", value: "1"}]);
			expect(searchOptions.childElementCount).toBe(1);

			typeInto(input, "p"); // a debounce is now pending…
			const row = searchOptions.querySelector("span") as HTMLElement;
			row.click(); // …and the pick ends the asking
			await afterDebounce();
			await tick();
			expect(sent).toHaveLength(1); // only the focus send; the debounce never fired
		} finally {
			cancelDebounce(command, channel);
			cleanup(chip, searchOptions);
		}
	});

	it("a superseded 429 ask is not retried; a live ask still is", async () => {
		// REAL timers: the 429 path reads its bodies as streams, which a fake-timer advance
		// starves — the window the 429 arms here is 0ms anyway (retry_after 0).
		const searchOptions = popupHost();
		const originalFetch = globalThis.fetch;
		let calls = 0;
		let release!: () => void;
		const gate = new Promise<void>((resolve) => {
			release = resolve;
		});
		// The FIRST autocomplete POST's ANSWER is held back; every call goes through.
		globalThis.fetch = ((...args: Parameters<typeof fetch>) => {
			const result = originalFetch(...args);
			if (++calls === 1) {
				return (async () => {
					await gate;
					return result;
				})() as ReturnType<typeof fetch>;
			}
			return result;
		}) as typeof fetch;
		const {channel, command, chip, input} = autoCommand([AUTO_STRING]);
		try {
			// Every /interactions answer is a 429 (retry_after 0).
			const sent = captureRequests(
				API + "/interactions",
				() =>
					new Response(JSON.stringify({message: "rate limited", retry_after: 0}), {
						status: 429,
						headers: {"Content-Type": "application/json"},
					}),
			);
			typeInto(input, "a");
			await afterDebounce(); // POST A; its 429 held behind the gate
			expect(sent).toHaveLength(1);
			typeInto(input, "b");
			await afterDebounce(); // queued, no body: the ask is superseded
			expect(sent).toHaveLength(1);

			release(); // A's 429 arrives; the staleness hook refuses its retry
			await afterDebounce();
			await tick();
			const valueOf = (body: unknown) =>
				(body as {data: {options: {value: string}[]}}).data.options[0].value;
			// The superseded ask was answered once and never retried…
			expect(sent.filter((body) => valueOf(body) === "a")).toHaveLength(1);
			// …and the field is alive: the queued flush went out (and retried under 429s).
			expect(sent.filter((body) => valueOf(body) === "b").length).toBeGreaterThanOrEqual(1);
		} finally {
			globalThis.fetch = originalFetch;
			cancelDebounce(command, channel);
			cleanup(chip, searchOptions);
		}
	});

	it("a filled valid sibling rides the POST; a sibling mid-edit is omitted without an error", async () => {
		const {sent, chip, input} = autoCommand(
			[
				AUTO_STRING,
				{type: 4, name: "count", description: ""},
				{type: 3, name: "tag", description: ""},
				{type: 4, name: "scale", description: ""},
			],
			{count: "4", tag: "", scale: "abc"},
		);
		try {
			input.dispatchEvent(new Event("focus"));
			await tick();

			expect(sent).toHaveLength(1);
			expect(sent[0]).toMatchObject({
				type: 4,
				data: {
					options: [
						{name: "query", type: 3, value: "", focused: true},
						{name: "count", type: 4, value: 4},
					],
				},
			});
			// The empty optional and the NaN integer are simply not there — no OptionError
			// surfaced, the send still went out.
			expect((sent[0] as {data: {options: unknown[]}}).data.options).toHaveLength(2);
		} finally {
			cleanup(chip);
		}
	});

	it("an autocomplete's nonce never enters the command-status machinery", async () => {
		const page = document.createElement("div");
		page.className = "testComposer";
		page.innerHTML = `<div id="typediv"><div id="realbox"></div><div id="typing"></div></div>`;
		document.body.append(page);
		const {sent, localuser, chip, input} = autoCommand([AUTO_STRING]);
		try {
			input.dispatchEvent(new Event("focus"));
			await tick();
			const nonce = (sent[0] as {nonce: string}).nonce;

			// Registered on its own map only — none of the command-status ones.
			expect(localuser.autocompleteNonces.has(nonce)).toBe(true);
			expect(localuser.interactionNonces.has(nonce)).toBe(false);
			expect(localuser.commandChannels.has(nonce)).toBe(false);
			expect(localuser.commandNonceLabels.has(nonce)).toBe(false);

			// And the invoke events find no command to light a line for.
			await (localuser as {handleEvent: (e: unknown) => Promise<void>}).handleEvent({
				op: 0,
				t: "INTERACTION_CREATE",
				d: {id: "9", nonce},
				s: 1,
			});
			expect(page.querySelector(".commandStatus")).toBeNull();
		} finally {
			page.remove();
			cleanup(chip);
		}
	});

	it("a relay whose choices is not an array renders nothing and does not throw", async () => {
		const searchOptions = popupHost();
		const {sent, localuser, input, chip} = autoCommand([AUTO_STRING]);
		try {
			input.focus();
			await tick();
			const nonce = (sent[0] as {nonce: string}).nonce;
			expect(localuser.autocompleteNonces.has(nonce)).toBe(true);

			// A broken instance relays junk: the popup just stays empty.
			await (localuser as {handleEvent: (e: unknown) => Promise<void>}).handleEvent({
				op: 0,
				t: "APPLICATION_COMMAND_AUTOCOMPLETE_RESPONSE",
				d: {id: "9", nonce, choices: "junk"},
				s: 1,
			});
			expect(searchOptions.childElementCount).toBe(0);
		} finally {
			cleanup(chip, searchOptions);
		}
	});

	it("a relay containing null or malformed choices drops them and does not throw", async () => {
		const searchOptions = popupHost();
		const {sent, localuser, input, chip} = autoCommand([AUTO_STRING]);
		try {
			input.focus();
			await tick();
			const nonce = (sent[0] as {nonce: string}).nonce;

			const choices = [
				null,
				{name: "valid", value: "v"},
				{name: "numValid", value: 42},
				{name: 123, value: "n"},
				{value: "missing"},
				{name: "missingVal"},
				{name: "nullVal", value: null},
				{name: "objVal", value: {nested: true}},
				{name: "boolVal", value: true},
				{name: "nanVal", value: Number.NaN},
				{name: "infVal", value: Number.POSITIVE_INFINITY},
			];
			await expect(respond(localuser, nonce, choices)).resolves.toBeUndefined();
			const rows = [...searchOptions.children].map((c) => c.textContent);
			expect(rows).toEqual(["valid", "numValid"]);
		} finally {
			cleanup(chip, searchOptions);
		}
	});

	it("a relay with a non-numeric nonce resolves nothing and consumes nothing", async () => {
		const {sent, localuser, input, chip} = autoCommand([AUTO_STRING]);
		try {
			input.focus();
			await tick();
			const nonce = (sent[0] as {nonce: string}).nonce;
			expect(localuser.autocompleteNonces.has(nonce)).toBe(true);

			await respond(localuser, "not-a-nonce", [{name: "x", value: "x"}]);
			expect(localuser.autocompleteNonces.has(nonce)).toBe(true);
		} finally {
			cleanup(chip);
		}
	});

	it("an unanswered send drops its pending entry; a later input re-sends", async () => {
		vi.useFakeTimers();
		const searchOptions = popupHost();
		// Built under fake timers, so the destructured chip is hoisted for the finally.
		let field: {sent: unknown[]; localuser: unknown; chip: HTMLElement} | undefined;
		try {
			const built = autoCommand([AUTO_STRING]);
			field = built;
			const {sent, localuser, input} = built;
			typeInto(input, "a");
			await vi.advanceTimersByTimeAsync(300);
			expect(sent).toHaveLength(1);
			const nonce1 = (sent[0] as {nonce: string}).nonce;
			expect(localuser.autocompleteNonces.has(nonce1)).toBe(true);

			// No response: the client's own timeout forgets the request…
			await vi.advanceTimersByTimeAsync(5000);
			expect(localuser.autocompleteNonces.has(nonce1)).toBe(false);

			// …and the field still works: a later input re-sends.
			typeInto(input, "b");
			await vi.advanceTimersByTimeAsync(300);
			expect(sent).toHaveLength(2);

			// The dropped nonce's answer, arriving anyway, renders nothing.
			await respond(localuser, nonce1, [{name: "late", value: "l"}]);
			expect(searchOptions.childElementCount).toBe(0);
		} finally {
			vi.useRealTimers();
			if (field) cleanup(field.chip, searchOptions);
		}
	});

	it("a focused leaf under a picked branch nests in the body's options", async () => {
		const {localuser, channel} = messageIn("100");
		const command = new Command(
			commandJson([
				{
					type: 1,
					name: "view",
					description: "",
					options: [{type: 3, name: "query", description: "", required: true, autocomplete: true}],
				},
			]),
			localuser,
		);
		const branch = command.options[0];
		const leaf = (branch as unknown as {children: unknown[]}).children[0] as {
			toHTML: (state: string, channel: unknown) => HTMLElement;
			name: string;
		};
		command.state.set(channel as never, [
			{option: branch, state: "view"},
			{option: leaf as never, state: ""},
		]);
		const chip = leaf.toHTML("", channel as never);
		document.body.append(chip);
		const input = chip.querySelector("input") as HTMLInputElement;
		const sent = captureRequests(API + "/interactions");
		try {
			input.dispatchEvent(new Event("focus"));
			await tick();

			expect(sent).toHaveLength(1);
			// The contract's nesting shape: the picked branch wraps the focused leaf entry.
			expect(sent[0]).toMatchObject({
				type: 4,
				data: {
					options: [
						{
							name: "view",
							type: 1,
							options: [{name: "query", type: 3, value: "", focused: true}],
						},
					],
				},
			});

			// Teardown reaches the branch's leaf too: a pending debounce fires no POST.
			typeInto(input, "z");
			command.forgetChannel(channel as never);
			await afterDebounce();
			await tick();
			expect(sent).toHaveLength(1);
		} finally {
			cleanup(chip);
		}
	});

	it("autocompleteOptions omits extra SubCommandOption states instead of emitting malformed leaves", async () => {
		const {localuser, channel} = messageIn("100");
		const command = new Command(
			commandJson([
				{
					type: 1,
					name: "view",
					description: "",
					options: [{type: 3, name: "query", description: "", required: true, autocomplete: true}],
				},
				{
					type: 1,
					name: "edit",
					description: "",
					options: [],
				},
			]),
			localuser,
		);
		const branch1 = command.options[0];
		const branch2 = command.options[1];
		const leaf = (branch1 as unknown as {children: unknown[]}).children[0] as {
			toHTML: (state: string, channel: unknown) => HTMLElement;
		};
		command.state.set(channel as never, [
			{option: branch1, state: "view"},
			{option: branch2, state: "edit"},
			{option: leaf as never, state: ""},
		]);
		const chip = leaf.toHTML("", channel as never);
		document.body.append(chip);
		const input = chip.querySelector("input") as HTMLInputElement;
		const sent = captureRequests(API + "/interactions");
		try {
			input.dispatchEvent(new Event("focus"));
			await tick();

			expect(sent).toHaveLength(1);
			expect((sent[0] as {data: {options: unknown[]}}).data.options).toEqual([
				{
					name: "view",
					type: 1,
					options: [{name: "query", type: 3, value: "", focused: true}],
				},
			]);
		} finally {
			cleanup(chip);
		}
	});

	it("a choice displays its localization; an empty-string or non-string one falls back to the name", async () => {
		const {I18n} = await import("../i18n");
		const searchOptions = popupHost();
		const {sent, localuser, chip, input} = autoCommand([AUTO_STRING]);
		try {
			// REAL focus: the answer renders only while the user is in the field.
			input.focus();
			await tick();
			await respond(localuser, (sent[0] as {nonce: string}).nonce, [
				{name: "english", value: "e", name_localizations: {[I18n.lang]: "localized"}},
				{name: "blank", value: "b", name_localizations: {[I18n.lang]: ""}},
				{
					name: "numLoc",
					value: "nl",
					name_localizations: {[I18n.lang]: 123 as unknown as string},
				},
				{
					name: "objLoc",
					value: "ol",
					name_localizations: {[I18n.lang]: {bad: true} as unknown as string},
				},
			]);
			const rows = [...searchOptions.children].map((c) => c.textContent);
			expect(rows).toEqual(["localized", "blank", "numLoc", "objLoc"]);
		} finally {
			cleanup(chip, searchOptions);
		}
	});

	it("an empty choices answer clears the popup", async () => {
		const searchOptions = popupHost();
		const {sent, channel, command, localuser, chip, input} = autoCommand([AUTO_STRING]);
		try {
			// REAL focus: the answer renders only while the user is in the field.
			input.focus();
			await tick();
			await respond(localuser, (sent[0] as {nonce: string}).nonce, [{name: "one", value: "1"}]);
			expect(searchOptions.childElementCount).toBe(1);

			// The next round answers with nothing: the popup just empties, no error.
			typeInto(input, "a");
			await afterDebounce();
			await tick();
			await respond(localuser, (sent[1] as {nonce: string}).nonce, []);
			expect(searchOptions.childElementCount).toBe(0);
		} finally {
			cancelDebounce(command, channel);
			cleanup(chip, searchOptions);
		}
	});

	it("focusing a field that already holds text sends nothing", async () => {
		const {sent, chip, input} = autoCommand([AUTO_STRING], {query: "seeded"});
		try {
			input.dispatchEvent(new Event("focus"));
			await afterDebounce();
			await tick();

			expect(sent).toHaveLength(0);
		} finally {
			cleanup(chip);
		}
	});

	it("an autocomplete body from a DM carries no guild_id", async () => {
		const {sent, chip, input} = autoCommand([AUTO_STRING], {}, "@me");
		try {
			input.dispatchEvent(new Event("focus"));
			await tick();

			expect(sent).toHaveLength(1);
			expect(sent[0]).not.toHaveProperty("guild_id");
			expect(sent[0]).toMatchObject({
				type: 4,
				channel_id: "200",
				application_id: "300",
			});
		} finally {
			cleanup(chip);
		}
	});

	// Mobile keyboards: inputMode picks a pad, but only where the pad cannot produce a
	// value getValue rejects — non-negative minimums (the pads have no minus key) and
	// non-autocomplete type=number fields (autocomplete fields are text inputs where users
	// type choice names and the browser does not normalise locale separators).
	it("an INTEGER option with autocomplete and min_value 0 keeps the default keyboard", () => {
		const {input} = autoCommand([
			{type: 4, name: "count", description: "", required: true, autocomplete: true, min_value: 0},
		]);
		expect(input.inputMode).toBe("");
	});

	it("an INTEGER option with autocomplete and no min_value keeps the default keyboard", () => {
		const {input} = autoCommand([
			{type: 4, name: "count", description: "", required: true, autocomplete: true},
		]);
		expect(input.inputMode).toBe("");
	});

	it("an INTEGER option without autocomplete and min_value 0 asks for a numeric pad", () => {
		const {input} = autoCommand([
			{type: 4, name: "count", description: "", required: true, autocomplete: false, min_value: 0},
		]);
		expect(input.inputMode).toBe("numeric");
	});

	it("a NUMBER option without autocomplete and min_value 0 asks for a decimal pad", () => {
		const {input} = autoCommand([
			{type: 10, name: "ratio", description: "", required: true, autocomplete: false, min_value: 0},
		]);
		expect(input.inputMode).toBe("decimal");
	});

	it("a NUMBER option with autocomplete keeps no pad (a decimal pad's comma reaches Number() as NaN)", () => {
		const {input} = autoCommand([
			{type: 10, name: "ratio", description: "", required: true, autocomplete: true, min_value: 0},
		]);
		expect(input.inputMode).toBe("");
	});

	it("a NUMBER option with autocomplete and a positive min_value keeps no pad", () => {
		const {input} = autoCommand([
			{type: 10, name: "ratio", description: "", required: true, autocomplete: true, min_value: 1},
		]);
		expect(input.inputMode).toBe("");
	});

	it("an option without min_value keeps no pad (the pads have no minus key)", () => {
		const {input} = autoCommand([
			{type: 4, name: "count", description: "", required: true, autocomplete: false},
		]);
		expect(input.inputMode).toBe("");
	});

	it("an option with a negative min_value keeps no pad", () => {
		const {input} = autoCommand([
			{
				type: 10,
				name: "offset",
				description: "",
				required: true,
				autocomplete: false,
				min_value: -10,
			},
		]);
		expect(input.inputMode).toBe("");
	});
});
