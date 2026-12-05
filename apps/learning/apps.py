from django.apps import AppConfig


class LearningConfig(AppConfig):
    name = "apps.learning"
    default_auto_field = "django.db.models.BigAutoField"

    def ready(self):
        from apps.accounts.hooks import register_erase_learner_hook

        from .erase import erase_learner

        register_erase_learner_hook(erase_learner)
