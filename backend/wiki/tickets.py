import hashlib
import secrets

from django.utils import timezone
from rest_framework.authentication import BaseAuthentication
from rest_framework.exceptions import AuthenticationFailed

from .models import LoginTicket


def digest(value):
    return hashlib.sha256(value.encode()).hexdigest()


class TicketAuthentication(BaseAuthentication):
    def authenticate(self, request):
        header = request.headers.get('Authorization', '')
        if not header:
            return None
        ticket = LoginTicket.objects.select_related('user').filter(
            pk=digest(header.removeprefix('Bearer ')), expires_at__gt=timezone.now(), user__is_active=True).first()
        if not header.startswith('Bearer ') or not ticket or not secrets.compare_digest(
                ticket.password_stamp, ticket.user.get_session_auth_hash()):
            raise AuthenticationFailed('登录已过期，请重新登录')
        return ticket.user, ticket

    def authenticate_header(self, request):
        return 'Bearer'
