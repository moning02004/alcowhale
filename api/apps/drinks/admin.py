from django.contrib import admin

from apps.drinks.models import Analysis, Drink, Photo, Recommendation, Record


@admin.register(Drink)
class DrinkAdmin(admin.ModelAdmin):
    list_display = ("name", "category", "subtype", "group", "market_price_low", "market_price_high")
    list_filter = ("category",)
    search_fields = ("name", "name_original", "producer")


@admin.register(Record)
class RecordAdmin(admin.ModelAdmin):
    list_display = ("drank_on", "drink", "user", "rating", "purchase_price", "group")
    list_filter = ("rating",)
    raw_id_fields = ("drink", "user")


@admin.register(Analysis)
class AnalysisAdmin(admin.ModelAdmin):
    list_display = ("id", "status", "provider", "model", "group", "created_at", "finished_at")
    list_filter = ("status", "provider")
    readonly_fields = ("result",)


admin.site.register(Photo)


@admin.register(Recommendation)
class RecommendationAdmin(admin.ModelAdmin):
    list_display = ("id", "group", "requested_by", "mode", "status", "model", "created_at")
    list_filter = ("status", "mode")
