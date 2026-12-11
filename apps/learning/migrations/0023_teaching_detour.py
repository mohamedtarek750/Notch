from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('learning', '0022_teaching_reveal_step'),
    ]

    operations = [
        migrations.AddField(
            model_name='teachingsession',
            name='detour',
            field=models.JSONField(blank=True, default=dict),
        ),
    ]
