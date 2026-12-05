from django.core.validators import MaxValueValidator
from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [("staff", "0002_material_order")]

    operations = [
        migrations.AddField(
            model_name="coursesetting",
            name="auto_approval_threshold",
            field=models.PositiveSmallIntegerField(default=80, validators=[MaxValueValidator(100)]),
        ),
        migrations.AddConstraint(
            model_name="coursesetting",
            constraint=models.CheckConstraint(
                condition=models.Q(auto_approval_threshold__lte=100),
                name="nb_course_confidence_threshold_range",
            ),
        ),
    ]
