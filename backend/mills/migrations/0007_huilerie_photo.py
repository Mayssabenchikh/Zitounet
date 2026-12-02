from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("mills", "0006_huilerie_archivage_logique"),
    ]

    operations = [
        migrations.AddField(
            model_name="huilerie",
            name="photo",
            field=models.ImageField(blank=True, null=True, upload_to="huileries/%Y/%m/"),
        ),
    ]
