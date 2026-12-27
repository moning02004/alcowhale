"""바깥 DB·버킷·AI 설정 확인: python manage.py check_external"""
from django.conf import settings
from django.core.management.base import BaseCommand
from django.db import connection

from apps import ai
from apps.files import storage


class Command(BaseCommand):
    help = "바깥 PostgreSQL·S3 버킷에 닿는지, AI(Ollama 면 주소·모델까지)가 준비됐는지 확인한다"

    def handle(self, *args, **options):
        ok = True
        try:
            with connection.cursor() as c:
                c.execute("select 1")
            self.stdout.write(self.style.SUCCESS(f"DB      ✓ {connection.vendor} {connection.settings_dict.get('HOST', '')}"))
        except Exception as e:
            ok = False
            self.stdout.write(self.style.ERROR(f"DB      ✗ {e}"))
        try:
            self.stdout.write(self.style.SUCCESS(f"파일    ✓ {storage.check()}"))
        except Exception as e:
            ok = False
            self.stdout.write(self.style.ERROR(f"파일    ✗ {e}"))
        if settings.AI_PROVIDER == "openai_compat":
            try:
                self.stdout.write(self.style.SUCCESS(f"AI      ✓ {ai.openai_compat_check()}"))
            except ai.AIError as e:
                ok = False
                self.stdout.write(self.style.ERROR(f"AI      ✗ {e}"))
        elif ai.enabled():
            self.stdout.write(self.style.SUCCESS(f"AI      ✓ {settings.AI_PROVIDER} {settings.ANTHROPIC_MODEL}"))
        else:
            self.stdout.write(self.style.WARNING("AI      - 꺼짐 (AI_PROVIDER=none, 직접 입력만)"))
        if not ok:
            raise SystemExit(1)
