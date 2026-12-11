from django.db import migrations, models


def existing_state(apps, schema_editor):
    """Sessions that already have a teacher segment are mid-explanation; the rest are still starting."""
    TeachingSession = apps.get_model("learning", "TeachingSession")
    for session in TeachingSession.objects.all().only("id", "turns"):
        if any(isinstance(turn, dict) and turn.get("role") == "teacher" for turn in session.turns or []):
            TeachingSession.objects.filter(pk=session.pk).update(state="explaining")


class Migration(migrations.Migration):
    dependencies = [("learning", "0020_teaching_session_continuity")]

    operations = [
        migrations.AddField(
            model_name="teachingsession",
            name="state",
            field=models.CharField(default="initializing", max_length=24),
        ),
        migrations.AddField(
            model_name="teachingsession",
            name="checkpoint",
            field=models.JSONField(blank=True, default=dict),
        ),
        migrations.RunPython(existing_state, migrations.RunPython.noop),
    ]
