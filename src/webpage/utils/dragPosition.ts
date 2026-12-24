/** How far the pointer is below the top of `row`. `offsetY` won't do: it counts from the top of
 * whichever child of the row the pointer is over. */
export function belowTop(event: MouseEvent, row: HTMLElement): number {
	return event.clientY - row.getBoundingClientRect().top;
}

export function inUpperHalf(event: MouseEvent, row: HTMLElement): boolean {
	return belowTop(event, row) < row.getBoundingClientRect().height / 2;
}
