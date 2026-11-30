from django.db import migrations, models
from django.db.models import Count
from django.db.models.functions import Lower


def ensure_no_casefolded_duplicates(apps, schema_editor):
    User = apps.get_model("accounts", "User")
    duplicates = (
        User.objects.using(schema_editor.connection.alias)
        .exclude(email="")
        .annotate(email_folded=Lower("email"))
        .values("email_folded")
        .annotate(total=Count("pk"))
        .filter(total__gt=1)
    )
    if duplicates.exists():
        raise RuntimeError(
            "Cannot enforce case-insensitive account email uniqueness: existing duplicate addresses must be reviewed."
        )


class Migration(migrations.Migration):
    dependencies = [("accounts", "0002_user_preferred_language")]

    operations = [
        migrations.RunPython(ensure_no_casefolded_duplicates, migrations.RunPython.noop),
        migrations.AlterField(
            model_name="user",
            name="email",
            field=models.EmailField(max_length=254),
        ),
        migrations.AddConstraint(
            model_name="user",
            constraint=models.UniqueConstraint(Lower("email"), name="accounts_user_email_ci_unique"),
        ),
    ]
