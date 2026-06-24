import { popup } from "./dom.js";
import { visibleGraph } from "./graph-utils.js";
import { state } from "./state.js";

function exportLabel(node) {
	return node.labels?.id || node.label || node.id;
}

function exportRel(link) {
	return link.relLabels?.id || link.rel || "relatedTo";
}

function graphScope() {
	if (!state.currentGraph?.nodes.length) return null;
	const graph = visibleGraph(state.currentGraph);
	if (!state.selectedNodeId) return graph;
	if (!graph.nodes.some((node) => node.id === state.selectedNodeId))
		return graph;
	const ids = new Set([state.selectedNodeId]);
	const links = graph.links.filter((link) => {
		const source =
			typeof link.source === "string" ? link.source : link.source.id;
		const target =
			typeof link.target === "string" ? link.target : link.target.id;
		if (source === state.selectedNodeId || target === state.selectedNodeId) {
			ids.add(source);
			ids.add(target);
			return true;
		}
		return false;
	});
	return {
		nodes: graph.nodes
			.filter((node) => ids.has(node.id))
			.map((node) => ({ ...node })),
		links: links.map((link) => ({
			...link,
			source: typeof link.source === "string" ? link.source : link.source.id,
			target: typeof link.target === "string" ? link.target : link.target.id,
		})),
	};
}

function safeCypherName(value) {
	const text = String(value)
		.replace(/[^\p{L}\p{N}_]+/gu, "_")
		.replace(/^_+|_+$/g, "");
	return text && !/^\d/.test(text) ? text : `_${text || "Unnamed"}`;
}

function ttlLiteral(value) {
	return JSON.stringify(String(value));
}

function graphAsJson(graph) {
	return JSON.stringify(graph, null, 2);
}

function graphAsTtl(graph) {
	const lines = [
		"@prefix ex: <https://parksnoopy-undergraduate.github.io/ontology/static/data/schema.rdf#> .",
		"@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .",
		"",
	];
	graph.nodes.forEach((node) => {
		lines.push(
			`ex:${safeCypherName(node.id)} a ex:${safeCypherName(node.kind || "Resource")} ;`,
		);
		lines.push(`    rdfs:label ${ttlLiteral(exportLabel(node))} .`, "");
	});
	graph.links.forEach((link) => {
		lines.push(
			`ex:${safeCypherName(link.source)} ex:${safeCypherName(exportRel(link))} ex:${safeCypherName(link.target)} .`,
		);
	});
	return `${lines.join("\n")}\n`;
}

function graphAsCypher(graph) {
	const lines = [
		"CREATE CONSTRAINT graph_node_id IF NOT EXISTS FOR (n:GraphNode) REQUIRE n.id IS UNIQUE;",
		"",
	];
	graph.nodes.forEach((node) => {
		lines.push(
			`MERGE (n:GraphNode:${safeCypherName(node.kind || "Resource")} {id: ${JSON.stringify(node.id)}})`,
		);
		lines.push(`SET n.label = ${JSON.stringify(exportLabel(node))};`, "");
	});
	graph.links.forEach((link, index) => {
		const rel = safeCypherName(exportRel(link));
		lines.push(
			`MATCH (a:GraphNode {id: ${JSON.stringify(link.source)}}), (b:GraphNode {id: ${JSON.stringify(link.target)}})`,
		);
		lines.push(
			`MERGE (a)-[r:${rel} {id: ${JSON.stringify(`${link.source}|${link.target}|${link.rel}|${index}`)}}]->(b);`,
			"",
		);
	});
	return `${lines.join("\n")}\n`;
}

function downloadText(filename, text, type) {
	const blob = new Blob([text], { type });
	const url = URL.createObjectURL(blob);
	const anchor = document.createElement("a");
	anchor.href = url;
	anchor.download = filename;
	document.body.appendChild(anchor);
	anchor.click();
	anchor.remove();
	URL.revokeObjectURL(url);
}

export function exportCurrentGraph(kind) {
	const graph = graphScope();
	if (!graph?.nodes.length) {
		popup("nothing to export", "bad");
		return;
	}
	const scoped = state.selectedNodeId ? "selection" : "graph";
	const writers = {
		json: { ext: "json", type: "application/json", text: graphAsJson(graph) },
		ttl: { ext: "ttl", type: "text/turtle", text: graphAsTtl(graph) },
		cypher: { ext: "cypher", type: "text/plain", text: graphAsCypher(graph) },
	};
	const writer = writers[kind];
	downloadText(`ceramics-${scoped}.${writer.ext}`, writer.text, writer.type);
	popup(`exported ${graph.nodes.length} nodes / ${graph.links.length} links`);
}
