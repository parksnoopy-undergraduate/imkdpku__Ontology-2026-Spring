import { state } from "./state.js";

export function normalizedGraph(graph) {
	return {
		nodes: (graph.nodes || []).map((node) => ({ ...node })),
		links: (graph.links || []).map((link) => ({
			...link,
			source: typeof link.source === "string" ? link.source : link.source.id,
			target: typeof link.target === "string" ? link.target : link.target.id,
		})),
	};
}

export function visibleGraph(graph) {
	const clean = normalizedGraph(graph);
	if (state.showFaulty) return clean;
	const nodes = clean.nodes.filter((node) => !node.faulty);
	const ids = new Set(nodes.map((node) => node.id));
	return {
		nodes,
		links: clean.links.filter(
			(link) => !link.faulty && ids.has(link.source) && ids.has(link.target),
		),
	};
}

export function safeId(value) {
	const text = String(value)
		.trim()
		.replace(/\s+/g, "_")
		.replace(/[^\p{L}\p{N}_-]+/gu, "_");
	return text || "unknown";
}

export function schemaIndex(schema) {
	const relations = {};
	const relationLabels = {};
	const labels = {};
	(schema.object_properties || []).forEach((prop) => {
		relations[prop.name] = prop.range;
		relationLabels[prop.name] = {
			id: prop.name,
			zh: prop.zh || prop.name,
			en: prop.en || prop.name,
		};
	});
	(schema.datatype_properties || []).forEach((prop) => {
		relations[prop.name] = prop.range;
		relationLabels[prop.name] = {
			id: prop.name,
			zh: prop.zh || prop.name,
			en: prop.en || prop.name,
		};
	});
	(schema.structural_classes || []).forEach((item) => {
		labels[item.name] = {
			id: item.name,
			zh: item.zh || item.name,
			en: item.en || item.name,
		};
	});
	Object.entries(schema.faceted_taxonomies || {}).forEach(([name, facet]) => {
		labels[name] = { id: name, zh: facet.zh || name, en: facet.en || name };
		(facet.nodes || []).forEach((node) => {
			labels[node.name] = {
				id: node.name,
				zh: node.zh || node.name,
				en: node.en || node.name,
			};
		});
	});
	Object.values(schema.named_individuals || {}).forEach((items) => {
		(items || []).forEach((item) => {
			labels[item.name] = {
				id: item.name,
				zh: item.zh || item.name,
				en: item.en || item.name,
			};
		});
	});
	return { relations, relationLabels, labels };
}

export function nodeLabels(value) {
	return (
		state.schemaIdx?.labels?.[value] || { id: value, zh: value, en: value }
	);
}

const MERGE_EXCLUDED_KINDS = new Set(["Artifact", "Inscription", "xsd:string"]);

function labelParts(value) {
	return String(value || "")
		.split(/[/／、,，;；|()（）[\]【】]+/u)
		.map((part) => part.trim())
		.filter(Boolean);
}

function normalizedTerm(value) {
	return String(value || "")
		.trim()
		.toLowerCase()
		.replace(/\s+/g, "");
}

function nodeTerms(node) {
	const terms = new Set();
	[
		node.id,
		node.label,
		node.labels?.id,
		node.labels?.zh,
		node.labels?.en,
	].forEach((value) => {
		labelParts(value).forEach((part) => {
			const term = normalizedTerm(part);
			if (term) terms.add(term);
		});
	});
	return terms;
}

function termsOverlap(left, right) {
	for (const term of left) {
		if (right.has(term)) return true;
	}
	return false;
}

function endpointId(endpoint) {
	return typeof endpoint === "string" ? endpoint : endpoint.id;
}

export function similarNodeCandidates(node, existingGraph = null) {
	if (MERGE_EXCLUDED_KINDS.has(node.kind) || state.schemaIdx?.labels?.[node.id])
		return [];
	const sourceTerms = nodeTerms(node);
	if (!sourceTerms.size) return [];
	const seen = new Set([node.id]);
	const candidates = [];
	const addCandidate = (candidate) => {
		if (!candidate.id || seen.has(candidate.id)) return;
		if (candidate.kind && node.kind && candidate.kind !== node.kind) return;
		if (!termsOverlap(sourceTerms, nodeTerms(candidate))) return;
		seen.add(candidate.id);
		candidates.push(candidate);
	};
	normalizedGraph(existingGraph || {}).nodes.forEach((candidate) => {
		addCandidate({ ...candidate, source: "current graph" });
	});
	Object.values(state.schemaIdx?.labels || {}).forEach((labels) => {
		addCandidate({
			id: labels.id,
			label: labels.zh || labels.en || labels.id,
			labels,
			kind: node.kind,
			source: "ontology schema",
		});
	});
	return candidates;
}

export function mergeGraphNode(graph, sourceId, target) {
	if (!graph || !sourceId || !target?.id || sourceId === target.id)
		return graph;
	let sourceNode = null;
	let targetExists = false;
	graph.nodes = (graph.nodes || []).filter((node) => {
		if (node.id === sourceId) {
			sourceNode = node;
			return false;
		}
		if (node.id === target.id) targetExists = true;
		return true;
	});
	if (!targetExists) {
		graph.nodes.push({
			id: target.id,
			label: target.label || target.labels?.zh || target.id,
			labels: target.labels || nodeLabels(target.id),
			kind: target.kind || sourceNode?.kind || "Resource",
			faulty: false,
		});
	}
	const seen = new Set();
	graph.links = (graph.links || []).reduce((links, link) => {
		const source =
			endpointId(link.source) === sourceId
				? target.id
				: endpointId(link.source);
		const targetId =
			endpointId(link.target) === sourceId
				? target.id
				: endpointId(link.target);
		const key = `${source}|${targetId}|${link.rel}`;
		if (seen.has(key)) return links;
		seen.add(key);
		links.push({ ...link, source, target: targetId });
		return links;
	}, []);
	return graph;
}

export function parseJsonObject(text) {
	const start = text.indexOf("{");
	const end = text.lastIndexOf("}");
	if (start < 0 || end < start)
		throw new Error("model response did not contain JSON object");
	return JSON.parse(text.slice(start, end + 1));
}

export function graphFromResult(result, uploadId = "browser") {
	const artifactId = `artifact_${safeId(uploadId).slice(0, 16)}`;
	const label = result.artifact?.label || "Untitled artifact";
	const nodes = [
		{
			id: artifactId,
			label,
			labels: { id: artifactId, zh: label, en: label },
			kind: "Artifact",
		},
	];
	const links = [];
	const seen = new Set([artifactId]);
	(result.artifact?.triples || []).forEach(([relation, value]) => {
		if (relation === "hasInscription") return;
		const targetId = safeId(value);
		if (!seen.has(targetId)) {
			nodes.push({
				id: targetId,
				label: value,
				labels: nodeLabels(value),
				kind: state.schemaIdx?.relations?.[relation] || "Resource",
				faulty: !state.schemaIdx?.relations?.[relation],
			});
			seen.add(targetId);
		}
		links.push({
			source: artifactId,
			target: targetId,
			rel: relation,
			relLabels: state.schemaIdx?.relationLabels?.[relation] || {
				id: relation,
				zh: relation,
				en: relation,
			},
			faulty: !state.schemaIdx?.relations?.[relation],
		});
	});
	(result.inscriptions || []).forEach((inscription, index) => {
		const text =
			typeof inscription === "string"
				? inscription
				: inscription.inscriptionText || "";
		const label = `Inscription ${index + 1}`;
		const nodeId = `${artifactId}_inscr_${index + 1}`;
		nodes.push({
			id: nodeId,
			label,
			labels: { id: nodeId, zh: label, en: label },
			kind: "Inscription",
		});
		links.push({
			source: artifactId,
			target: nodeId,
			rel: "hasInscription",
			relLabels: state.schemaIdx?.relationLabels?.hasInscription || {
				id: "hasInscription",
				zh: "带款",
				en: "has inscription",
			},
		});
		if (!text) return;
		const textId = `${nodeId}_text`;
		nodes.push({
			id: textId,
			label: text,
			labels: { id: textId, zh: text, en: text },
			kind: "xsd:string",
		});
		links.push({
			source: nodeId,
			target: textId,
			rel: "inscriptionText",
			relLabels: state.schemaIdx?.relationLabels?.inscriptionText || {
				id: "inscriptionText",
				zh: "款识文字",
				en: "inscription text",
			},
		});
	});
	return { nodes, links };
}

export function combineClientGraphs(entries) {
	const nodes = {};
	const links = [];
	const seen = new Set();
	entries.forEach((entry) => {
		(entry.graph?.nodes || []).forEach((node) => {
			nodes[node.id] = nodes[node.id] || node;
		});
	});
	entries.forEach((entry) => {
		(entry.graph?.links || []).forEach((link) => {
			const source =
				typeof link.source === "string" ? link.source : link.source.id;
			const target =
				typeof link.target === "string" ? link.target : link.target.id;
			const key = `${source}|${target}|${link.rel}`;
			if (seen.has(key)) return;
			seen.add(key);
			links.push({ ...link, source, target });
		});
	});
	return { nodes: Object.values(nodes), links };
}
