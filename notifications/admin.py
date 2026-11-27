from django.contrib import admin
from .models import ActivityLog, Feedback, Notification, PlatformSettings

admin.site.register(Notification)
admin.site.register(Feedback)
admin.site.register(ActivityLog)
admin.site.register(PlatformSettings)
