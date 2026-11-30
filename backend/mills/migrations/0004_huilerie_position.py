from django.contrib.gis.db.models import PointField
from django.contrib.postgres.operations import CreateExtension
from django.db import migrations


class Migration(migrations.Migration):
    dependencies = [("mills", "0003_mill_management_and_incidents")]

    operations = [
        CreateExtension("postgis"),
        migrations.AddField(
            model_name="huilerie", name="position",
            field=PointField(srid=4326, geography=True, null=True, blank=True),
        ),
    ]
