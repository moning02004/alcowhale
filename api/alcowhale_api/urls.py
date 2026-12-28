"""모든 API 는 /api/ 아래. 웹과 같은 주소에서 /api 만 이 서버로 온다."""
from django.contrib import admin
from django.http import HttpResponse
from django.urls import include, path

from apps.accounts import views as accounts
from apps.drinks import views as drinks
from apps.files.views import serve_file
from apps.groups import views as groups
from apps.sso import oidc


def healthz(request):
    # 쿠버네티스 probe·docker healthcheck. DB 를 건드리지 않는다.
    return HttpResponse("ok", content_type="text/plain")


api = [
    path("healthz", healthz),
    path("check", accounts.CheckView.as_view()),

    path("auth/obtain-token", accounts.LoginView.as_view()),
    path("auth/signup", accounts.SignupView.as_view()),
    path("auth/refresh-token", accounts.RefreshView.as_view()),
    path("auth/token", accounts.LogoutView.as_view()),
    path("auth/oidc/config", oidc.oidc_config, name="oidc-config"),
    path("auth/oidc/start", oidc.oidc_start, name="oidc-start"),
    path("auth/oidc/callback", oidc.oidc_callback, name="oidc-callback"),
    path("users/me", accounts.MeView.as_view()),
    path("users/me/password", accounts.PasswordView.as_view()),

    path("groups", groups.GroupListView.as_view()),
    path("groups/join", groups.JoinView.as_view()),
    path("groups/<int:group_id>", groups.GroupDetailView.as_view()),
    path("groups/<int:group_id>/use", groups.GroupUseView.as_view()),
    path("groups/<int:group_id>/invite-code", groups.InviteCodeView.as_view()),
    path("groups/<int:group_id>/members", groups.MemberListView.as_view()),
    path("groups/<int:group_id>/members/<int:user_id>", groups.MemberDetailView.as_view()),

    path("groups/<int:group_id>/home", drinks.HomeView.as_view()),
    path("groups/<int:group_id>/photos", drinks.PhotoUploadView.as_view()),
    path("groups/<int:group_id>/analyses", drinks.AnalysisCreateView.as_view()),
    path("analyses/<int:analysis_id>", drinks.AnalysisDetailView.as_view()),
    path("groups/<int:group_id>/drinks", drinks.DrinkListView.as_view()),
    path("drinks/<int:drink_id>", drinks.DrinkDetailView.as_view()),
    path("drinks/<int:drink_id>/bottle", drinks.DrinkBottleView.as_view()),
    path("groups/<int:group_id>/records", drinks.RecordListView.as_view()),
    path("groups/<int:group_id>/quick-records", drinks.QuickRecordView.as_view()),
    path("groups/<int:group_id>/captures", drinks.CaptureView.as_view()),
    path("records/<int:record_id>", drinks.RecordDetailView.as_view()),
    path("records/<int:record_id>/notes", drinks.RecordNoteListView.as_view()),
    path("notes/<int:note_id>", drinks.RecordNoteDetailView.as_view()),
    path("groups/<int:group_id>/stats", drinks.StatsView.as_view()),
    path("groups/<int:group_id>/recommendations", drinks.RecommendationListView.as_view()),
    path("recommendations/<int:rec_id>", drinks.RecommendationDetailView.as_view()),

    path("files/<path:key>", serve_file),
    path("admin/", admin.site.urls),
]

urlpatterns = [path("api/", include(api))]
