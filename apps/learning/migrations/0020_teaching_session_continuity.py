from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [("learning", "0019_teaching_presentation_style")]

    operations = [
        migrations.AddField(
            model_name="teachingsession",
            name="presentation_locale",
            field=models.CharField(default="en", max_length=2),
        ),
        migrations.AddField(
            model_name="teachingsession",
            name="presentation_detail",
            field=models.CharField(default="standard", max_length=8),
        ),
        migrations.AddField(
            model_name="teachingsession",
            name="pending_question",
            field=models.CharField(blank=True, default="", max_length=500),
        ),
    ]
