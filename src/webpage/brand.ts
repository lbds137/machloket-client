/** The dev server calls itself Machlakot, so an install from it can't pass for the real app. */
export const APP_NAME = import.meta.env.DEV ? "Machlakot" : "Machloket";

const SVG_NS = "http://www.w3.org/2000/svg";
export const BRAND_MARK_VIEWBOX = "0 0 512 512";
export const BRAND_MARK_CURVE_PATH =
	"M208.6 103.4 A77 84 0 0 1 262 80H300A140 176 0 0 1 440 256A140 176 0 0 1 300 432H240Q226 432 227.9 418.1L235.1 365.9Q237 352 251 352H286A74 96 0 0 0 360 256A74 96 0 0 0 286 160A81 84 0 0 0 234.9 178.9 Q225.7 188.0 222.5 178.5 L203.8 122.8 Q200.6 113.3 208.6 103.4 Z";
export const BRAND_MARK_STROKE_PATH =
	"M87.3 86.0 L143.7 86.0 Q157.7 86.0 162.1 99.3 L201.5 216.5 Q204.7 226.0 202.9 235.8 L170.1 418.2 Q167.6 432.0 153.6 432.0 L100.4 432.0 Q86.4 432.0 88.8 418.2 L120.5 241.9 Q122.3 232.0 119.1 222.5 L77.8 99.3 Q73.3 86.0 87.3 86.0 Z";

/** Trusted-Types-safe inline split-mem logo that follows the primary/secondary accent variables. */
export function createBrandLogoSvg(options?: {size?: number; className?: string}): SVGSVGElement {
	const svg = document.createElementNS(SVG_NS, "svg");
	svg.setAttribute("viewBox", BRAND_MARK_VIEWBOX);
	svg.setAttribute("aria-hidden", "true");
	svg.setAttribute("focusable", "false");
	svg.classList.add("brandLogo");
	if (options?.className) {
		for (const cls of options.className.split(/\s+/)) {
			if (cls) svg.classList.add(cls);
		}
	}
	if (options?.size !== undefined) {
		const size = String(options.size);
		svg.setAttribute("width", size);
		svg.setAttribute("height", size);
	}
	const curve = document.createElementNS(SVG_NS, "path");
	curve.classList.add("brandLogoCurve");
	curve.setAttribute("d", BRAND_MARK_CURVE_PATH);
	const stroke = document.createElementNS(SVG_NS, "path");
	stroke.classList.add("brandLogoStroke");
	stroke.setAttribute("d", BRAND_MARK_STROKE_PATH);
	svg.append(curve, stroke);
	return svg;
}
