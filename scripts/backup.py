"""Interactive full backup and recovery using the existing wiki_data command."""
import os
import re
import shutil
import subprocess
import tempfile
import zipfile
import sys
from datetime import datetime
from pathlib import Path, PureWindowsPath

ROOT = Path(__file__).resolve().parents[1]
DATA = Path('..') / 'DollDocument-Data'


def ask_path(label, default=None):
    while True:
        hint = f' [{default}]' if default is not None else ''
        value = input(f'{label}{hint}：').strip()
        if not value and default is not None:
            return default
        if value and not Path(value).anchor and not PureWindowsPath(value).anchor and not value.startswith('~'):
            return Path(value)
        print('请输入相对于项目根目录的路径。')


def pack(folder, target):
    # Publish only a closed ZIP, without replacing an existing backup.
    archive = folder.with_suffix('.zip')
    with zipfile.ZipFile(archive, 'x', compression=zipfile.ZIP_DEFLATED) as output:
        for path in folder.rglob('*'):
            if path.is_file():
                output.write(path, path.relative_to(folder).as_posix())
    archive.chmod(0o600)
    if os.name == 'nt':
        archive.rename(target)  # Windows rename refuses an existing destination.
    else:
        os.link(archive, target)


def unpack(archive, folder):
    with zipfile.ZipFile(archive) as source:
        if not {'manifest.json', 'wiki.sqlite3'}.issubset(source.namelist()):
            raise ValueError('缺少完整备份清单或数据库。')
        for entry in source.infolist():
            name = entry.filename
            if name not in ('manifest.json', 'wiki.sqlite3') and not re.fullmatch(
                    r'objects/[0-9a-f]{2}/[0-9a-f]{2}/[0-9a-f]{64}', name):
                raise ValueError('备份中包含非预期路径。')
            path = folder / name
            path.parent.mkdir(parents=True, exist_ok=True)
            with source.open(entry) as data, path.open('xb') as output:
                shutil.copyfileobj(data, output)


def choose_backup(parent):
    folders = [p.parent for p in parent.glob('*/manifest.json')
               if (p.parent / 'wiki.sqlite3').is_file()]
    folders.extend(p for p in parent.glob('*.zip') if p.is_file())
    folders.sort(reverse=True)
    if not folders:
        return ask_path('未找到备份，请输入 ZIP 文件或旧版备份目录的相对路径')
    for index, folder in enumerate(folders, 1):
        print(f'{index}. {folder.name}')
    while True:
        choice = input('备份编号（0 手动输入路径）：').strip()
        if choice == '0':
            return ask_path('ZIP 文件或旧版备份目录')
        if choice in map(str, range(1, len(folders) + 1)):
            return folders[int(choice) - 1]
        print('请选择列表中的编号。')


def main():
    print('DollDocument 完整备份与恢复\n路径相对于项目根目录，回车使用方括号中的默认值。')
    while (choice := input('1 备份   2 恢复   0 退出：').strip()) not in ('0', '1', '2'):
        print('请输入 1、2 或 0。')
    if choice == '0':
        return 0

    configured = os.getenv('WIKI_STATE_DIR')
    try:
        state = Path(os.path.relpath(configured, ROOT)) if configured else DATA / 'dev'
    except ValueError:  # Windows cannot express a path across drives relatively.
        sys.exit('WIKI_STATE_DIR 与项目不在同一驱动器，请改用同盘相对路径。')
    os.chdir(ROOT)
    stamp = datetime.now().strftime('%Y%m%d-%H%M%S')
    parent = ask_path('备份存放目录', DATA / 'backups')
    if choice == '1':
        state = ask_path('源数据目录', state)
        if not (state / 'wiki.sqlite3').is_file():
            sys.exit(f'未找到数据库：{state / "wiki.sqlite3"}')
        source = state
        target = parent / f'wiki-{stamp}.zip'
        print('完整备份包含账号、个人数据和图片，请妥善保管。')
    else:
        source = choose_backup(parent)
        target = ask_path('恢复到新目录', DATA / 'recovery' / f'wiki-{stamp}')
        if not source.is_file() and not all((source / name).is_file() for name in ('manifest.json', 'wiki.sqlite3')):
            sys.exit('找不到完整备份，请检查备份目录。')
        print('只恢复可信备份，不会切换当前数据库。')
    if target.exists() or target.is_symlink():
        sys.exit(f'目标已存在，不会覆盖：{target}')
    if source.resolve() in target.resolve().parents:
        sys.exit('请将目标目录放在源目录之外。')
    print(f'来源：{source}\n目标：{target}')
    if input('确认执行？[y/N]：').strip().lower() not in ('y', 'yes'):
        print('已取消。')
        return 0
    env = dict(os.environ, WIKI_STATE_DIR=str(state))
    if not env.get('WIKI_SECRET_KEY'):
        env.setdefault('WIKI_DEBUG', '1')
    local_python = Path('.venv') / ('Scripts/python.exe' if os.name == 'nt' else 'bin/python')
    python = local_python if sys.prefix == sys.base_prefix and local_python.is_file() else sys.executable
    command = [python, 'backend/manage.py', 'wiki_data']
    target.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=target.parent) as temp:
        folder = Path(os.path.relpath(temp)) / 'snapshot'
        if choice == '1':
            subprocess.run([*command, 'backup', folder], env=env, check=True)
            print('正在压缩备份…')
            pack(folder, target)
        else:
            if source.is_file():
                print('正在解压备份…')
                unpack(source, folder)
            else:
                folder = source
            env['WIKI_STATE_DIR'] = str(folder)
            subprocess.run([*command, 'restore', folder, '--destination', target], env=env, check=True)
    print(f'已完成：{target}')
    if choice == '2':
        print('验证恢复结果后，如需启用，请停服并手动切换 WIKI_STATE_DIR。')
    return 0


if __name__ == '__main__':
    try:
        sys.exit(main())
    except (OSError, ValueError, RuntimeError, zipfile.BadZipFile, subprocess.CalledProcessError) as error:
        sys.exit(f'操作失败：{error}。请勿使用未完成的恢复目录。')
    except (EOFError, KeyboardInterrupt):
        sys.exit('\n操作中断。')
