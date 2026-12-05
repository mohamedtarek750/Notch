from django.db import models

from apps.accounts.models import Learner


def erase_learner(learner_id):
    """Call the database erase function in the surrounding accounts transaction."""
    return Learner.objects.filter(pk=learner_id).annotate(
        erased=models.Func(models.Value(learner_id, output_field=models.UUIDField()), function="nb_erase_learner", output_field=models.BooleanField())
    ).values_list("erased", flat=True).get()
