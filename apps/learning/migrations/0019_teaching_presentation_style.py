from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [("learning", "0018_teaching_session")]

    operations = [
        migrations.AddField(
            model_name="teachingsession",
            name="presentation_style",
            field=models.CharField(default="default", max_length=32),
        ),
    ]
