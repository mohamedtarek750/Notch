"""D38 graph concept ids and question-bank objective ids. Pure, no Django imports.

Bank objective ids are `c:<concept_id>`; the engine is given concept ids only, and never a
catalog objective id (`objective:...`, or an id the catalog uses for an objective)."""

from hashlib import sha256

BANK_PREFIX = "c:"
CATALOG_PREFIX = "objective:"


def edge_id(from_concept: str, to_concept: str) -> str:
    """Stable proposal relationship id, independent of review status or type."""
    return sha256(f"{from_concept}|{to_concept}".encode()).hexdigest()[:16]


def concept_id(objective_id: str) -> str | None:
    """The concept id behind a bank objective id, or None if it is not one."""
    if not isinstance(objective_id, str) or not objective_id.startswith(BANK_PREFIX):
        return None
    value = objective_id[len(BANK_PREFIX):]
    return value if value and not value.startswith(CATALOG_PREFIX) else None


def bank_objective_id(concept: str) -> str:
    return BANK_PREFIX + concept


def is_catalog_objective(concept: str, catalog_ids: set[str]) -> bool:
    """True for a demo-graph concept that is really a catalog objective id (D38)."""
    return concept.startswith(CATALOG_PREFIX) or concept in catalog_ids


def catalog_objective_ids(objectives) -> set[str]:
    """Record ids and objectiveId values of the course's catalog objectives."""
    found = set()
    for row in objectives:
        found.add(row.id)
        objective = getattr(row.data, "objectiveId", None)
        if objective and not objective.startswith(BANK_PREFIX):
            found.add(objective)
    return found
