import uuid

import django.db.models.deletion
from django.conf import settings
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("accounts", "0007_preference_onboarding"),
    ]

    operations = [
        migrations.AddField(
            model_name="preference",
            name="auto_personalization",
            field=models.BooleanField(default=True),
        ),
        migrations.AddField(
            model_name="preference",
            name="personalization_locks",
            field=models.JSONField(blank=True, default=list),
        ),
        migrations.CreateModel(
            name="PreferenceSignal",
            fields=[
                ("id", models.UUIDField(default=uuid.uuid4, editable=False, primary_key=True, serialize=False)),
                ("signal", models.CharField(max_length=16)),
                ("value", models.CharField(max_length=24)),
                ("count", models.PositiveIntegerField(default=0)),
                ("last_day", models.DateField()),
                ("account", models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name="preference_signals", to=settings.AUTH_USER_MODEL)),
            ],
            options={
                "db_table": "nb_preference_signal",
                "constraints": [models.UniqueConstraint(fields=("account", "signal", "value"), name="nb_preference_signal_one")],
            },
        ),
    ]
