"""Published-graph walks for the learning page (D43(5)). Pure.

edges are (from, to) pairs: for `prerequisite`, `from` is needed before `to`; for `part_of`,
`from` is a sub-concept of `to`.
"""

from .evidence import MAX_PREREQ_DEPTH


def prerequisite_walk(target: str, edges: list[tuple[str, str]], max_depth: int = MAX_PREREQ_DEPTH) -> list[dict]:
    """Prerequisites of `target` up to `max_depth`, breadth first in edge order.

    Each concept appears once at its shallowest depth; `via` is the depth-1 prerequisite a
    deeper one was reached through (None at depth 1).
    """
    seen = {target}
    found = []
    frontier = [(target, None)]
    for depth in range(1, max_depth + 1):
        following = []
        for concept, via in frontier:
            for src, dst in edges:
                if dst == concept and src not in seen:
                    seen.add(src)
                    found.append({"concept_id": src, "depth": depth, "via": via})
                    following.append((src, via or src))
        frontier = following
    return found


def _parents(concepts: list[str], part_of: list[tuple[str, str]]) -> dict[str, list[str]]:
    known = set(concepts)
    parents: dict[str, list[str]] = {concept: [] for concept in concepts}
    for child, parent in part_of:
        if child in known and parent in known and parent not in parents[child]:
            parents[child].append(parent)
    return parents


def _has_root(concept: str, parents: dict[str, list[str]]) -> bool:
    """True when some ancestor of `concept` has no parent (a concept only in a part_of cycle has none)."""
    seen = {concept}
    frontier = list(parents[concept])
    while frontier:
        current = frontier.pop()
        if current in seen:
            continue
        seen.add(current)
        if not parents[current]:
            return True
        frontier.extend(parents[current])
    return False


def hierarchy(concepts: list[str], part_of: list[tuple[str, str]]) -> dict[str, list[dict]]:
    """Top-level concept -> its sub-concepts at every depth, in graph order.

    The canonical hierarchy is a DAG: a sub-concept with several parents appears under every
    top-level concept it descends from (the same concept, never a copy), and once per top-level
    concept. Each entry is {concept_id, parent_id, depth, parent_ids}: `parent_id` is its direct
    parent on the shortest path from this top-level concept, `parent_ids` all its direct parents.
    A concept that has no parent, or only parents inside a part_of cycle, stays top level.
    """
    parents = _parents(concepts, part_of)
    children: dict[str, list[str]] = {concept: [] for concept in concepts}
    for child in concepts:
        for parent in parents[child]:
            children[parent].append(child)
    top = [concept for concept in concepts if not parents[concept] or not _has_root(concept, parents)]
    top_set = set(top)
    order = {concept: i for i, concept in enumerate(concepts)}
    nested: dict[str, list[dict]] = {}
    for root in top:
        found: dict[str, dict] = {}
        frontier, depth = [root], 0
        while frontier:
            depth += 1
            following = []
            for parent in frontier:
                for child in children[parent]:
                    if child in top_set or child in found:
                        continue
                    found[child] = {"concept_id": child, "parent_id": parent, "depth": depth, "parent_ids": parents[child]}
                    following.append(child)
            frontier = following
        nested[root] = sorted(found.values(), key=lambda entry: order[entry["concept_id"]])
    return nested


def sub_concepts(concepts: list[str], part_of: list[tuple[str, str]]) -> dict[str, list[str]]:
    """Top-level concept -> the ids of its sub-concepts (all depths), as in hierarchy()."""
    return {root: [entry["concept_id"] for entry in entries] for root, entries in hierarchy(concepts, part_of).items()}
