import secrets
from datetime import timedelta

from django.contrib.auth import authenticate, get_user_model, password_validation as passwords
from django.core.exceptions import ValidationError as Invalid
from django.db import IntegrityError, transaction
from django.utils import timezone
from rest_framework import serializers
from rest_framework.decorators import api_view, authentication_classes, permission_classes, throttle_classes
from rest_framework.exceptions import ValidationError
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.throttling import AnonRateThrottle

from .models import LoginTicket
from .tickets import TicketAuthentication, digest

User = get_user_model()


class LoginRate(AnonRateThrottle):
    rate = '20/min'


class Credentials(serializers.Serializer):
    email = serializers.CharField(max_length=150)
    password = serializers.CharField(max_length=256, trim_whitespace=False)


@api_view(['POST'])
@authentication_classes([])
@permission_classes([AllowAny])
@throttle_classes([LoginRate])
def account(request, action):
    form = Credentials(data=request.data)
    form.is_valid(raise_exception=True)
    email, password = (form.validated_data[k] for k in ('email', 'password'))
    if action == 'register':
        email = serializers.EmailField(max_length=150).run_validation(email.lower())
        user = User(username=email, email=email)
        try:
            user.full_clean(exclude=['password'], validate_unique=False)
            passwords.validate_password(password, user, [passwords.MinimumLengthValidator(),
                passwords.CommonPasswordValidator(), passwords.NumericPasswordValidator(),
                passwords.UserAttributeSimilarityValidator()])
        except Invalid as exc:
            raise ValidationError({'detail': '；'.join(exc.messages)})
        user.set_password(password)
        try:
            with transaction.atomic():
                if User.objects.filter(email__iexact=email).exists() or User.objects.filter(username__iexact=email).exists():
                    raise ValidationError({'detail': '邮箱已注册，请登录'})
                user.save()
        except IntegrityError:
            raise ValidationError({'detail': '邮箱已注册，请登录'})
    else:
        matches = list(User.objects.filter(email__iexact=email).values_list('username', flat=True)[:2])
        username = matches[0] if len(matches) == 1 else email
        user = authenticate(request, username=username, password=password)
        if not user:
            raise ValidationError({'detail': '账号或密码不正确'})
    token = secrets.token_urlsafe(32)
    LoginTicket.objects.filter(expires_at__lte=timezone.now()).delete()
    LoginTicket.objects.create(user=user, digest=digest(token), password_stamp=user.get_session_auth_hash(),
                               expires_at=timezone.now() + timedelta(days=7))
    return Response({'token': token, 'name': user.email or user.username, 'staff': user.is_staff, 'user_id': user.pk})


@api_view(['POST'])
@authentication_classes([TicketAuthentication])
def logout(request):
    request.auth.delete()
    return Response({'ok': True})
