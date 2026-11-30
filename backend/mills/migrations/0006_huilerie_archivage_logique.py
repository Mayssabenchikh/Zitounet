import django.db.models
from django.db import migrations, models
from django.utils.translation import gettext_lazy as _


class Migration(migrations.Migration):
    dependencies = [("mills", "0005_huilerie_origine_donnees")]

    operations = [
        migrations.AddField(
            model_name="huilerie",
            name="archivee_le",
            field=models.DateTimeField(blank=True, null=True),
        ),
        migrations.AlterField(
            model_name="huilerie",
            name="statut",
            field=models.CharField(
                choices=[("brouillon", _("Brouillon")), ("active", _("Active")),
                         ("suspendue", _("Suspendue")), ("archivee", _("Archivée"))],
                default="brouillon", max_length=20,
            ),
        ),
        migrations.AddConstraint(
            model_name="huilerie",
            constraint=models.CheckConstraint(
                condition=(django.db.models.Q(statut="archivee", archivee_le__isnull=False)
                           | (~django.db.models.Q(statut="archivee")
                              & django.db.models.Q(archivee_le__isnull=True))),
                name="mill_archive_timestamp_matches_status",
            ),
        ),
    ]
