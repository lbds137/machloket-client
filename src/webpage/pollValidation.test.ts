import {beforeEach, describe, expect, it, vi} from "vitest";

// Fixture convention (CLAUDE.md): ./localuser loads before anything else that pulls the
// app graph. pollValidation is dependency-free today; keeping it dynamic preserves the
// documented order even if it grows an import later.
const {Localuser} = await import("./localuser");
const {I18n} = await import("./i18n");
await I18n.done;
const {ANSWER_MAX_CHARS, MAX_ANSWERS, MIN_ANSWERS, QUESTION_MAX_CHARS, validatePoll} =
	await import("./utils/pollValidation");

describe("validatePoll", () => {
	it("exports the documented poll limits", () => {
		expect(QUESTION_MAX_CHARS).toBe(300);
		expect(ANSWER_MAX_CHARS).toBe(55);
		expect(MIN_ANSWERS).toBe(2);
		expect(MAX_ANSWERS).toBe(10);
	});

	it("the refusal copy names the constants it enforces", () => {
		expect(I18n.poll.questionTooLong()).toContain(String(QUESTION_MAX_CHARS));
		expect(I18n.poll.answerTooLong()).toContain(String(ANSWER_MAX_CHARS));
		expect(I18n.poll.minAnswers()).toContain(String(MIN_ANSWERS));
		expect(I18n.poll.maxAnswers()).toContain(String(MAX_ANSWERS));
	});

	it("rejects an empty or whitespace-only question and accepts a non-empty question", () => {
		expect(validatePoll("Lunch?", ["Yes", "No"])).toEqual([]);
		expect(validatePoll("", ["Yes", "No"])).toEqual(["poll.emptyQuestion"]);
		expect(validatePoll("   ", ["Yes", "No"])).toEqual(["poll.emptyQuestion"]);
	});

	it("accepts a question at QUESTION_MAX_CHARS and rejects one char over", () => {
		expect(validatePoll("q".repeat(QUESTION_MAX_CHARS), ["Yes", "No"])).toEqual([]);
		expect(validatePoll("q".repeat(QUESTION_MAX_CHARS + 1), ["Yes", "No"])).toEqual([
			"poll.questionTooLong",
		]);
	});

	it("rejects when any answer is empty or whitespace-only", () => {
		expect(validatePoll("Lunch?", ["", "No"])).toEqual(["poll.emptyAnswer"]);
		expect(validatePoll("Lunch?", ["Yes", ""])).toEqual(["poll.emptyAnswer"]);
		expect(validatePoll("Lunch?", ["Yes", "   "])).toEqual(["poll.emptyAnswer"]);
	});

	it("accepts an answer at ANSWER_MAX_CHARS and rejects one char over", () => {
		expect(validatePoll("Lunch?", ["a".repeat(ANSWER_MAX_CHARS), "No"])).toEqual([]);
		expect(validatePoll("Lunch?", ["a".repeat(ANSWER_MAX_CHARS + 1), "No"])).toEqual([
			"poll.answerTooLong",
		]);
	});

	it("accepts MIN_ANSWERS answers and rejects fewer than MIN_ANSWERS", () => {
		const atMin = Array.from({length: MIN_ANSWERS}, (_, i) => `Option ${i + 1}`);
		const belowMin = Array.from({length: MIN_ANSWERS - 1}, (_, i) => `Option ${i + 1}`);
		expect(validatePoll("Lunch?", atMin)).toEqual([]);
		expect(validatePoll("Lunch?", belowMin)).toEqual(["poll.minAnswers"]);
		expect(validatePoll("Lunch?", [])).toEqual(["poll.minAnswers"]);
	});

	it("accepts MAX_ANSWERS answers and rejects more than MAX_ANSWERS", () => {
		const atMax = Array.from({length: MAX_ANSWERS}, (_, i) => `Option ${i + 1}`);
		const overMax = Array.from({length: MAX_ANSWERS + 1}, (_, i) => `Option ${i + 1}`);
		expect(validatePoll("Lunch?", atMax)).toEqual([]);
		expect(validatePoll("Lunch?", overMax)).toEqual(["poll.maxAnswers"]);
	});

	it("returns refusal keys for every violated rule at once", () => {
		expect(validatePoll("", ["", ""])).toEqual(["poll.emptyQuestion", "poll.emptyAnswer"]);
		const overMaxWithBadAnswer = [
			"a".repeat(ANSWER_MAX_CHARS + 1),
			...Array.from({length: MAX_ANSWERS}, (_, i) => `Option ${i + 1}`),
		];
		expect(validatePoll("q".repeat(QUESTION_MAX_CHARS + 1), overMaxWithBadAnswer)).toEqual([
			"poll.questionTooLong",
			"poll.answerTooLong",
			"poll.maxAnswers",
		]);
	});
});

describe("makePoll modal wiring", () => {
	beforeEach(() => {
		document.querySelectorAll(".dialogModal").forEach((el) => el.closest(".background")?.remove());
	});

	it("clamps rows between MIN and MAX, caps field lengths live, and gates submit on validatePoll", () => {
		const sendMessage = vi.fn();
		Localuser.prototype.makePoll.call({channelfocus: {sendMessage}});

		const modal = document.querySelector<HTMLElement>(".dialogModal")!;
		expect(modal).not.toBeNull();

		const questionInput = modal.querySelector<HTMLInputElement>(
			".optionElement input[type='text']",
		)!;
		const ansInputs = () => [...modal.querySelectorAll<HTMLInputElement>(".pollAnsM input")];
		const delButtons = () => [...modal.querySelectorAll<HTMLElement>(".pollAnsM .svg-delete")];
		const buttons = [...modal.querySelectorAll<HTMLButtonElement>("button")];
		const newAnswerBtn = buttons.find((b) => b.textContent === I18n.poll.newAnswer())!;
		const submitBtn = buttons.find((b) => b.textContent === I18n.submit())!;
		const status = modal.querySelector<HTMLElement>(".pollStatus")!;
		const maxHint = modal.querySelector<HTMLElement>(".pollMaxHint")!;

		// Pristine state: submit disabled after d.show() re-generates buttonHtml, delete disabled at MIN.
		expect(submitBtn.disabled).toBe(true);
		expect(status.textContent).toBe(I18n.poll.emptyQuestion());
		expect(ansInputs()).toHaveLength(MIN_ANSWERS);
		expect(delButtons().every((d) => d.getAttribute("aria-disabled") === "true")).toBe(true);

		// Clicking delete at MIN does not splice below 2 rows; neither does Enter (the span
		// advertises button semantics, so the keyboard maps to the same guarded removal).
		delButtons()[0].click();
		expect(ansInputs()).toHaveLength(MIN_ANSWERS);
		delButtons()[1].dispatchEvent(new KeyboardEvent("keydown", {key: " ", bubbles: true}));
		expect(ansInputs()).toHaveLength(MIN_ANSWERS);

		// Filling question + 2 answers enables submit and clears status.
		questionInput.value = "Best snack?";
		questionInput.dispatchEvent(new Event("input"));
		expect(submitBtn.disabled).toBe(true);
		expect(status.textContent).toBe(I18n.poll.emptyAnswer());

		ansInputs()[0].value = "Pretzels";
		ansInputs()[0].dispatchEvent(new Event("input"));
		expect(submitBtn.disabled).toBe(true);

		ansInputs()[1].value = "Apples";
		ansInputs()[1].dispatchEvent(new Event("input"));
		expect(submitBtn.disabled).toBe(false);
		expect(status.textContent).toBe("");

		// The answer input truncates live (plain input + slice); an over-limit question is
		// REFUSED, not truncated — user typing is capped by maxLength at the DOM level, but
		// a programmatic write lands whole and validation gates the submit on it.
		questionInput.value = "q".repeat(QUESTION_MAX_CHARS + 25);
		questionInput.dispatchEvent(new Event("input"));
		expect(questionInput.value).toHaveLength(QUESTION_MAX_CHARS + 25);
		expect(submitBtn.disabled).toBe(true);
		expect(status.textContent).toBe(I18n.poll.questionTooLong());

		ansInputs()[0].value = "a".repeat(ANSWER_MAX_CHARS + 10);
		ansInputs()[0].dispatchEvent(new Event("input"));
		expect(ansInputs()[0].value).toHaveLength(ANSWER_MAX_CHARS);

		// Restore valid values before testing row bounds.
		questionInput.value = "Best snack?";
		questionInput.dispatchEvent(new Event("input"));
		expect(submitBtn.disabled).toBe(false);

		// At MAX_ANSWERS the New Answer button goes away, as on Discord, and leaves the maxAnswers hint.
		for (let i = MIN_ANSWERS; i < MAX_ANSWERS; i++) {
			expect(newAnswerBtn.hidden).toBe(false);
			newAnswerBtn.focus();
			newAnswerBtn.click();
		}
		expect(ansInputs()).toHaveLength(MAX_ANSWERS);
		expect(newAnswerBtn.hidden).toBe(true);
		// The button left from under the keyboard, so the new answer has it.
		expect(document.activeElement).toBe(ansInputs()[MAX_ANSWERS - 1]);
		expect(maxHint.textContent).toBe(I18n.poll.maxAnswers());
		expect(delButtons()[0].getAttribute("aria-disabled")).toBe("false");

		// Keyboard removal above MIN (Enter) behaves like the click.
		delButtons()[MAX_ANSWERS - 1].dispatchEvent(
			new KeyboardEvent("keydown", {key: "Enter", bubbles: true}),
		);
		expect(ansInputs()).toHaveLength(MAX_ANSWERS - 1);

		// Delete back down to MIN_ANSWERS and submit.
		for (let i = MAX_ANSWERS - 1; i > MIN_ANSWERS; i--) {
			delButtons()[i - 1].click();
		}
		expect(ansInputs()).toHaveLength(MIN_ANSWERS);
		expect(newAnswerBtn.hidden).toBe(false);
		expect(submitBtn.disabled).toBe(false);

		submitBtn.click();
		expect(sendMessage).toHaveBeenCalledTimes(1);
		expect(sendMessage).toHaveBeenCalledWith("", {
			poll: {
				question: {text: "Best snack?"},
				answers: [
					{poll_media: {text: "a".repeat(ANSWER_MAX_CHARS)}},
					{poll_media: {text: "Apples"}},
				],
				duration: 24,
				allow_multiselect: false,
			},
		});
	});

	it("Enter on the second answer's delete focuses the delete span now at that index", () => {
		Localuser.prototype.makePoll.call({channelfocus: {sendMessage: vi.fn()}});
		const modal = document.querySelector<HTMLElement>(".dialogModal")!;
		const delButtons = () => [...modal.querySelectorAll<HTMLElement>(".pollAnsM .svg-delete")];
		const newAnswerBtn = [...modal.querySelectorAll<HTMLButtonElement>("button")].find(
			(b) => b.textContent === I18n.poll.newAnswer(),
		)!;

		newAnswerBtn.click();
		newAnswerBtn.click();
		expect(delButtons()).toHaveLength(4);

		delButtons()[1].focus();
		delButtons()[1].dispatchEvent(new KeyboardEvent("keydown", {key: "Enter", bubbles: true}));

		expect(delButtons()).toHaveLength(3);
		expect(document.activeElement).toBe(delButtons()[1]);
	});

	it("after a keyboard delete, Escape from activeElement closes the dialog", async () => {
		Localuser.prototype.makePoll.call({channelfocus: {sendMessage: vi.fn()}});
		const modal = document.querySelector<HTMLElement>(".dialogModal")!;
		const background = modal.closest<HTMLElement>(".background")!;
		const delButtons = () => [...modal.querySelectorAll<HTMLElement>(".pollAnsM .svg-delete")];
		const newAnswerBtn = [...modal.querySelectorAll<HTMLButtonElement>("button")].find(
			(b) => b.textContent === I18n.poll.newAnswer(),
		)!;

		newAnswerBtn.click();
		newAnswerBtn.click();
		delButtons()[1].focus();
		delButtons()[1].dispatchEvent(new KeyboardEvent("keydown", {key: "Enter", bubbles: true}));

		document.activeElement!.dispatchEvent(
			new KeyboardEvent("keydown", {key: "Escape", bubbles: true}),
		);

		expect(background.classList.contains("removeElm")).toBe(true);
		await vi.waitFor(() => expect(document.querySelector(".dialogModal")).toBeNull());
	});

	it("deleting the last answer from the keyboard focuses the new last delete span", () => {
		Localuser.prototype.makePoll.call({channelfocus: {sendMessage: vi.fn()}});
		const modal = document.querySelector<HTMLElement>(".dialogModal")!;
		const delButtons = () => [...modal.querySelectorAll<HTMLElement>(".pollAnsM .svg-delete")];
		const newAnswerBtn = [...modal.querySelectorAll<HTMLButtonElement>("button")].find(
			(b) => b.textContent === I18n.poll.newAnswer(),
		)!;

		newAnswerBtn.click();
		newAnswerBtn.click();
		expect(delButtons()).toHaveLength(4);

		delButtons()[3].focus();
		delButtons()[3].dispatchEvent(new KeyboardEvent("keydown", {key: "Enter", bubbles: true}));

		expect(delButtons()).toHaveLength(3);
		expect(document.activeElement).toBe(delButtons()[2]);
	});

	it("when a keyboard delete reaches MIN_ANSWERS, focus moves to that index's input", () => {
		Localuser.prototype.makePoll.call({channelfocus: {sendMessage: vi.fn()}});
		const modal = document.querySelector<HTMLElement>(".dialogModal")!;
		const ansInputs = () => [...modal.querySelectorAll<HTMLInputElement>(".pollAnsM input")];
		const delButtons = () => [...modal.querySelectorAll<HTMLElement>(".pollAnsM .svg-delete")];
		const newAnswerBtn = [...modal.querySelectorAll<HTMLButtonElement>("button")].find(
			(b) => b.textContent === I18n.poll.newAnswer(),
		)!;

		newAnswerBtn.click();
		expect(ansInputs()).toHaveLength(3);

		delButtons()[1].focus();
		delButtons()[1].dispatchEvent(new KeyboardEvent("keydown", {key: " ", bubbles: true}));

		expect(ansInputs()).toHaveLength(MIN_ANSWERS);
		expect(document.activeElement).toBe(ansInputs()[1]);
	});

	it("a keyboard delete already at MIN_ANSWERS removes nothing and leaves focus alone", () => {
		Localuser.prototype.makePoll.call({channelfocus: {sendMessage: vi.fn()}});
		const modal = document.querySelector<HTMLElement>(".dialogModal")!;
		const del = modal.querySelectorAll<HTMLElement>(".pollAnsM .svg-delete")[1];
		expect(modal.querySelectorAll(".pollAnsM input")).toHaveLength(MIN_ANSWERS);

		del.focus();
		del.dispatchEvent(new KeyboardEvent("keydown", {key: "Enter", bubbles: true}));

		expect(modal.querySelectorAll(".pollAnsM input")).toHaveLength(MIN_ANSWERS);
		expect(document.activeElement).toBe(del);
	});
});
