# Generated for student cold-start onboarding.
from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [("accounts", "0006_loginfailureguard_auditevent_policy_and_more")]

    operations = [
        migrations.AddField(
            model_name="preference",
            name="onboarding_draft",
            field=models.JSONField(blank=True, default=dict),
        ),
        migrations.AddField(
            model_name="preference",
            name="onboarding_completed_at",
            field=models.DateTimeField(blank=True, null=True),
        ),
    ]
