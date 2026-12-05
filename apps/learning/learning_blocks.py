"""Developer-owned personalization block contracts. No renderer is wired to this registry yet."""

from collections.abc import Callable, Mapping
from dataclasses import dataclass
from enum import StrEnum
from fractions import Fraction
from re import fullmatch
from types import MappingProxyType


class BlockKind(StrEnum):
    EXPLANATION = "explanation"
    VISUAL_EXPLANATION = "visual_explanation"
    WORKED_EXAMPLE = "worked_example"
    SIMULATION = "simulation"
    GUIDED_EXERCISE = "guided_exercise"
    PRACTICE_CHECKPOINT = "practice_checkpoint"


class BlockCapability(StrEnum):
    PRESENTATION = "presentation"
    EXPLORATION = "exploration"
    INDEPENDENT_CHECKPOINT = "independent_checkpoint"


class Accessibility(StrEnum):
    KEYBOARD = "keyboard"
    TEXT_ALTERNATIVE = "text_alternative"
    REDUCED_MOTION = "reduced_motion"


@dataclass(frozen=True)
class BlockDefinition:
    kind: BlockKind
    version: int
    capability: BlockCapability
    configuration_schema: Mapping[str, Callable[[object], bool]]
    required_accessibility: frozenset[Accessibility]
    renderer_accessibility: frozenset[Accessibility] = frozenset()
    renderer_available: bool = False

    def accepts(self, configuration: object) -> bool:
        return (
            isinstance(configuration, dict)
            and configuration.keys() == self.configuration_schema.keys()
            and all(
                validate(configuration[key])
                for key, validate in self.configuration_schema.items()
            )
        )


def _reference(value: object) -> bool:
    return (
        isinstance(value, str)
        and fullmatch(r"[A-Za-z0-9][A-Za-z0-9._:-]{0,159}", value) is not None
    )


def _count(value: object) -> bool:
    return type(value) is int and 0 <= value <= 1000


def _definition(
    kind: BlockKind,
    capability: BlockCapability,
    schema: dict[str, Callable[[object], bool]],
    *accessibility: Accessibility,
) -> BlockDefinition:
    return BlockDefinition(
        kind, 1, capability, MappingProxyType(schema), frozenset(accessibility)
    )


_PRESENTATION = BlockCapability.PRESENTATION
_EXPLORE = BlockCapability.EXPLORATION
_KEYBOARD = Accessibility.KEYBOARD
_TEXT = Accessibility.TEXT_ALTERNATIVE
_MOTION = Accessibility.REDUCED_MOTION

BLOCK_REGISTRY = MappingProxyType(
    {
        (definition.kind, definition.version): definition
        for definition in (
            _definition(
                BlockKind.EXPLANATION, _PRESENTATION, {"explanation_ref": _reference}
            ),
            _definition(
                BlockKind.VISUAL_EXPLANATION,
                _PRESENTATION,
                {"visual_ref": _reference},
                _TEXT,
            ),
            _definition(
                BlockKind.WORKED_EXAMPLE, _PRESENTATION, {"example_ref": _reference}
            ),
            _definition(
                BlockKind.SIMULATION,
                _EXPLORE,
                {key: _count for key in ("tp", "fp", "fn", "tn")},
                _KEYBOARD,
                _TEXT,
                _MOTION,
            ),
            _definition(
                BlockKind.GUIDED_EXERCISE,
                _EXPLORE,
                {"exercise_ref": _reference},
                _KEYBOARD,
                _TEXT,
            ),
            _definition(
                BlockKind.PRACTICE_CHECKPOINT,
                BlockCapability.INDEPENDENT_CHECKPOINT,
                {},
                _KEYBOARD,
            ),
        )
    }
)


def block_definition(kind: str, version: int) -> BlockDefinition | None:
    if not isinstance(kind, str) or type(version) is not int:
        return None
    return BLOCK_REGISTRY.get((kind, version))


def calculate_recall(configuration: object) -> Fraction | None:
    """Return exact recall, or None when there are no actual positives."""
    definition = BLOCK_REGISTRY[BlockKind.SIMULATION, 1]
    if not isinstance(configuration, dict) or not definition.accepts(configuration):
        raise ValueError("Invalid confusion-matrix configuration")
    actual_positives = configuration["tp"] + configuration["fn"]
    return Fraction(configuration["tp"], actual_positives) if actual_positives else None
