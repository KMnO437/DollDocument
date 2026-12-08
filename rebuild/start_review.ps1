$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot

if (-not (Test-Path '.venv\Scripts\python.exe')) {
    python -m venv .venv
    .venv\Scripts\python.exe -m pip install -r requirements.txt
}

Get-NetTCPConnection -LocalPort 8003 -State Listen -ErrorAction SilentlyContinue |
    ForEach-Object { Stop-Process -Id $_.OwningProcess -Force }

$env:WIKI_DEBUG = '1'
$env:WIKI_STATE_DIR = Join-Path $PSScriptRoot '.local\review'
Remove-Item Env:WIKI_S3_BUCKET -ErrorAction SilentlyContinue

.venv\Scripts\python.exe manage.py migrate

$hasCases = .venv\Scripts\python.exe -c "import os,django; os.environ.setdefault('DJANGO_SETTINGS_MODULE','dollwiki.settings'); django.setup(); from wiki.models import ReviewCase; print(1 if ReviewCase.objects.exists() else 0)"
if ($hasCases -eq '0') {
    .venv\Scripts\python.exe manage.py bootstrap_review
}

$hasAdmin = .venv\Scripts\python.exe -c "import os,django; os.environ.setdefault('DJANGO_SETTINGS_MODULE','dollwiki.settings'); django.setup(); from django.contrib.auth import get_user_model; print(1 if get_user_model().objects.filter(is_superuser=True).exists() else 0)"
if ($hasAdmin -eq '0') {
    Write-Host '首次启动，请创建一个超级管理员账号：' -ForegroundColor Cyan
    .venv\Scripts\python.exe manage.py createsuperuser
}

Write-Host '启动校对台：http://127.0.0.1:8003/review/' -ForegroundColor Green
.venv\Scripts\python.exe manage.py runserver 127.0.0.1:8003
