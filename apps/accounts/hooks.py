"""T-06 registers its privileged nb_erase_learner implementation during AppConfig.ready.

Call register_erase_learner_hook(nb_erase_learner). The callable receives a learner
UUID and runs inside the caller's transaction. It removes the learning tables
listed in D14a, keeps Learner/ConsentRecord/Preference, and audits without personal
data or an account-to-learner mapping. Do not lock or write account-keyed rows
(including actor-bearing audits): their PostgreSQL tuple transaction IDs would
relink the tombstone. T-03 owns consent proof and the tombstone.
"""

from collections.abc import Callable
from uuid import UUID

from django.core.exceptions import ImproperlyConfigured

EraseLearnerHook = Callable[[UUID], None]
_erase_learner_hook: EraseLearnerHook | None = None


class EraseHookUnavailable(ImproperlyConfigured):
    """Erasure is unavailable until T-06 registers its privileged implementation."""


def register_erase_learner_hook(callback: EraseLearnerHook) -> None:
    global _erase_learner_hook
    if not callable(callback):
        raise TypeError("The erase_learner hook must be callable.")
    if _erase_learner_hook is not None and _erase_learner_hook is not callback:
        raise ImproperlyConfigured("An erase_learner hook is already registered.")
    _erase_learner_hook = callback


def get_erase_learner_hook() -> EraseLearnerHook:
    if _erase_learner_hook is None:
        raise EraseHookUnavailable(
            "The erase_learner hook is not registered. T-06 must register nb_erase_learner "
            "before using WITHDRAWAL_POLICY='delete' or DELETE /me/data."
        )
    return _erase_learner_hook
