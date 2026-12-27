"""술장에 이미 있는 술들의 병 모양을 웹 사진으로 찾아 채운다 (한 병씩, 사람이 고른 병은 두고).

    python manage.py find_bottles            # 웹·사람 병이 없는 술만
    python manage.py find_bottles --all      # 웹에서 찾은 것도 다시
"""
from django.core.management.base import BaseCommand

from apps.drinks import bottle_lookup
from apps.drinks.models import Drink


class Command(BaseCommand):
    help = "술장 술들의 병 모양을 웹 사진으로 찾아 채운다"

    def add_arguments(self, parser):
        parser.add_argument("--all", action="store_true", help="웹에서 찾은 병도 다시 찾는다")

    def handle(self, *args, **opts):
        qs = Drink.objects.filter(pending=False).exclude(bottle__src="user").order_by("id")
        if not opts["all"]:
            qs = qs.exclude(bottle__src="web")
        for d in qs:
            bottle_lookup.run(d.id, force=True)
            d.refresh_from_db()
            self.stdout.write(f"{d.id} {d.name}: {d.bottle.get('shape', '-') if d.bottle.get('src') == 'web' else '못 찾음'}")
