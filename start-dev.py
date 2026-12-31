"""Run the local Django and Vite development servers together."""
import argparse
import os
from pathlib import Path
import shutil
import signal
import socket
import subprocess
import sys
import time

ROOT = Path(__file__).resolve().parent
HOST = '127.0.0.1'
WINDOWS = os.name == 'nt'
PYTHON = ROOT / '.venv' / ('Scripts/python.exe' if WINDOWS else 'bin/python')
VITE = ROOT / 'client/node_modules/vite/bin/vite.js'


def free_port(label, default):
    for port in range(default, default + 100):
        with socket.socket() as sock:
            if WINDOWS:
                sock.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
            try:
                sock.bind((HOST, port))
            except OSError:
                continue
            if port != default:
                print(f'{label} 默认端口 {default} 不可用，改用 {port}。', flush=True)
            return port
    sys.exit(f'{label} 找不到可用端口：{default}–{default + 99}。')


def start(args, cwd, env):
    # Keep Django's autoreloader and Vite's helpers in separate process trees.
    options = {'creationflags': subprocess.CREATE_NEW_PROCESS_GROUP} if WINDOWS else {'start_new_session': True}
    return subprocess.Popen(args, cwd=cwd, env=env, **options)


def stop(process):
    if WINDOWS:
        if process.poll() is None:
            subprocess.run(['taskkill', '/PID', str(process.pid), '/T', '/F'], stdout=subprocess.DEVNULL)
    else:
        try:
            os.killpg(process.pid, signal.SIGTERM)
        except ProcessLookupError:
            return
    try:
        process.wait(timeout=5)
    except subprocess.TimeoutExpired:
        if WINDOWS:
            process.kill()
        else:
            os.killpg(process.pid, signal.SIGKILL)
        process.wait()


def wait_for_backend(process, port):
    deadline = time.monotonic() + 30
    while time.monotonic() < deadline:
        if process.poll() is not None:
            sys.exit('Django 启动失败，请检查上方日志。')
        try:
            with socket.create_connection((HOST, port), timeout=0.3):
                return
        except OSError:
            time.sleep(0.15)
    sys.exit('等待 Django 启动超时，请检查上方日志。')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--no-open', action='store_true', help='不自动打开浏览器')
    parser.add_argument('--data-dir', type=Path, default=Path('../DollDocument-Data/dev'), help='开发数据目录，相对于项目根目录')
    args = parser.parse_args()
    node = shutil.which('node')
    if not PYTHON.is_file():
        sys.exit('缺少 .venv，请按 README.md 安装后端依赖。')
    if not node or not VITE.is_file():
        sys.exit('请安装 Node.js 22.12+，并在 client 下运行 npm ci。')
    db = args.data_dir / 'wiki.sqlite3'
    if not (ROOT / db).is_file():
        sys.exit(f'找不到开发数据库：{db}。请检查 --data-dir 或参阅 README.md。')

    port = free_port('Django', 8000)
    api = f'http://{HOST}:{port}'
    env = dict(os.environ, WIKI_DEBUG='1', WIKI_STATE_DIR=str(args.data_dir), PYTHONUNBUFFERED='1')
    check = subprocess.run([PYTHON, 'backend/manage.py', 'migrate', '--check', '--plan'], cwd=ROOT, env=env)
    if check.returncode:
        sys.exit(
            f'开发数据库检查未通过：{(ROOT / db).resolve()}。\n'
            '可能存在未执行的迁移或数据库配置错误，请检查上方日志。\n'
            '如有待执行的迁移，请先备份，再对上述开发库执行迁移。启动脚本不会自动迁移。'
        )
    processes = []
    try:
        processes.append(start([PYTHON, 'backend/manage.py', 'runserver', f'{HOST}:{port}'], ROOT, env))
        wait_for_backend(processes[0], port)
        web = free_port('Vite', 5173)
        command = [node, VITE, '--host', HOST, '--port', str(web), '--strictPort']
        if not args.no_open:
            command.append('--open')
        processes.append(start(command, ROOT / 'client', dict(os.environ, WIKI_PROXY=api)))
        print(f'图鉴：http://{HOST}:{web}/\n管理后台：{api}/admin/\n按 Ctrl+C 停止两个服务。', flush=True)
        while all(process.poll() is None for process in processes):
            time.sleep(0.3)
        sys.exit('开发服务意外退出，请检查上方日志。')
    finally:
        for process in reversed(processes):
            stop(process)


if __name__ == '__main__':
    signal.signal(signal.SIGTERM, signal.default_int_handler)
    try:
        main()
    except KeyboardInterrupt:
        print('\n已停止。')
    except OSError as error:
        sys.exit(f'启动失败：{error}')
