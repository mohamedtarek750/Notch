ASKED_OFTEN = 3
BLOCKING_EXEMPT = ("secure", "unassessable", "inferred")


def learning_path(
    concepts: list[str],
    edges: list[tuple[str, str]],
    objective_of: dict[str, str],
    states: dict[str, dict],
    elsewhere: dict[str, dict],
    asked: dict[str, int],
) -> dict:
    """Route through a published prerequisite graph, prerequisites first.

    concepts: concept ids in the release; edges: (prerequisite, dependent) pairs;
    objective_of: concept -> objective id; states: objective id -> {status, probability};
    elsewhere: concept -> {status, course_id} from other courses; asked: concept -> tutor
    question count. `next` is the earliest open concept without a blocking prerequisite.
    """
    known = set(concepts)

    def own_state(concept):
        objective = objective_of.get(concept)
        return states.get(objective) if objective else None

    def direct(concept):
        own = (own_state(concept) or {}).get("status")
        if own and own != "unassessed":
            return own
        if concept in elsewhere:
            return elsewhere[concept]["status"]
        return "unassessed" if concept in objective_of else "unassessable"

    def asked_often(concept):
        return asked.get(concept, 0) >= ASKED_OFTEN

    # A secure concept implies its prerequisites are probably known: a guess, not evidence.
    inferred: set[str] = set()

    def mark(concept, depth):
        if depth > 3:
            return
        for src, dst in edges:
            if dst == concept and src not in inferred:
                inferred.add(src)
                mark(src, depth + 1)

    for concept in objective_of:
        if direct(concept) == "secure":
            mark(concept, 0)

    def status_of(concept):
        own = direct(concept)
        if own == "unassessed" and concept in inferred and not asked_often(concept):
            return "inferred"
        return own

    relevant = dict.fromkeys(objective_of)
    for src, dst in edges:
        if dst in objective_of:
            relevant[src] = None
    included = [c for c in relevant if c in known]
    indegree = dict.fromkeys(included, 0)
    for src, dst in edges:
        if src in indegree and dst in indegree:
            indegree[dst] += 1
    queue = [c for c in included if not indegree[c]]
    ordered = []
    while queue:
        concept = queue.pop(0)
        ordered.append(concept)
        for src, dst in edges:
            if src == concept and dst in indegree:
                indegree[dst] -= 1
                if not indegree[dst]:
                    queue.append(dst)

    def build(concept):
        state = own_state(concept)
        blocked_by = [
            {"concept_id": src, "status": status_of(src)}
            for src, dst in edges
            if dst == concept and src in known
        ]
        unassessed_here = (
            not state or not state.get("status") or state["status"] == "unassessed"
        )
        return {
            "concept_id": concept,
            "objective_id": objective_of.get(concept),
            "status": status_of(concept),
            "blocked_by": [b for b in blocked_by if b["status"] not in BLOCKING_EXEMPT],
            "mastery": state.get("probability") if state else None,
            "unlocks": [dst for src, dst in edges if src == concept and dst in known],
            "covered": [
                src
                for src, dst in edges
                if dst == concept and src in known and status_of(src) == "secure"
            ],
            "known_from": elsewhere[concept]["course_id"]
            if unassessed_here and concept in elsewhere
            else None,
            "asked_tutor": asked[concept] if asked_often(concept) else None,
        }

    nodes = [build(c) for c in ordered]
    open_nodes = [n for n in nodes if n["objective_id"] and n["status"] != "secure"]
    free = [n for n in open_nodes if not n["blocked_by"]]
    # Among what is ready to study, what the learner keeps asking about comes first.
    chosen = next((n for n in free if n["asked_tutor"]), None)
    if chosen is None:
        chosen = (free or open_nodes or [None])[0]
    return {"nodes": nodes, "next": chosen}
