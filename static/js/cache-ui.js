import { setStatus } from "./dom.js";
import { combineClientGraphs } from "./graph-utils.js";
import { draw, updateFaultyToggle } from "./graph-view.js";
import { state } from "./state.js";

export function showResult(obj) {
	const element = document.querySelector("#result");
	element.classList.remove("hidden");
	element.innerHTML = "<b>Result</b><pre></pre>";
	element.querySelector("pre").textContent = JSON.stringify(obj, null, 2);
}

function okCacheEntries(data) {
	return (data?.entries || []).filter((entry) => entry.ok && entry.graph);
}

function appendGraph(graph) {
	if (!graph?.nodes?.length) return false;
	draw(
		state.currentGraph
			? combineClientGraphs([{ graph: state.currentGraph }, { graph }])
			: graph,
	);
	return true;
}

export function appendCachedEntry(entry, verb = "Loaded cached result") {
	if (!appendGraph(entry?.graph)) return null;
	if (entry.key) state.loadedCacheKeys.add(entry.key);
	setStatus(`${verb}: ${entry.label || entry.key}.`, "ok");
	return entry;
}

export function loadRandomCachedExample(data) {
	const entries = okCacheEntries(data);
	if (!entries.length) return null;
	let available = entries.filter((entry) => !state.loadedCacheKeys.has(entry.key));
	let verb = "Loaded random result";
	if (!available.length) {
		state.loadedCacheKeys.clear();
		available = entries;
		verb = "Restarted random result set with";
	}
	const entry = available[Math.floor(Math.random() * available.length)];
	return appendCachedEntry(entry, verb);
}


export function showFaults(faults, faultyGraph) {
	const element = document.querySelector("#faults");
	element.classList.remove("hidden");
	element.classList.add("warn");
	element.innerHTML =
		'<b class="bad">Extraction issues</b><pre>' +
		JSON.stringify(faults, null, 2) +
		'</pre><button id="showBad">Draw issue graph anyway</button>';
	document.querySelector("#showBad").onclick = () => {
		state.showFaulty = true;
		updateFaultyToggle();
		draw(faultyGraph);
	};
}
