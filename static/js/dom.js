export function cssVar(name) {
	return getComputedStyle(document.body).getPropertyValue(name).trim();
}

export function setStatus(text, cls = "") {
	document.querySelector("#status").className = `card muted ${cls}`;
	document.querySelector("#status").textContent = text;
}

export function esc(value) {
	return String(value).replace(
		/[&<>"']/g,
		(char) =>
			({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
				char
			],
	);
}

export function popup(message, cls = "") {
	const el = document.querySelector("#toast");
	el.textContent = message;
	el.className = `toast ${cls}`.trim();
	clearTimeout(el._timer);
	el._timer = setTimeout(() => el.classList.add("hidden"), 2600);
}
