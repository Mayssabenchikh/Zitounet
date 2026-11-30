from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [("accounts", "0001_initial")]
    operations = [migrations.AddField(
        model_name="user", name="preferred_language",
        field=models.CharField(choices=[("fr", "Français"), ("ar", "العربية"), ("en", "English")],
                               default="fr", max_length=2),
    )]
