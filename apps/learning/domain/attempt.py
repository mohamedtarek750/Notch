from datetime import datetime
from typing import NamedTuple


class Attempt(NamedTuple):
    """One answer, reduced to what the domain may see (D9, D22).

    `assisted` and `family_id` come from the server-side delivery, never from the client.
    """

    is_correct: bool | None
    objective_id: str
    occurred_at: datetime
    assisted: bool
    family_id: str
