#!/usr/bin/env python3
"""Local-only WiZ bridge. No dependencies; no cloud account required."""
import json, socket, threading, time, secrets, os, webbrowser
from pathlib import Path
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler

ROOT = Path(__file__).parent
PINNED = 'WIZ_IP' in os.environ  # explicit WIZ_IP disables auto-discovery
IP = os.environ.get('WIZ_IP', '192.168.1.33')  # last known; replaced by discover()
MAC = os.environ.get('WIZ_MAC', '9877d5af653e').lower().replace(':', '')
PORT = int(os.environ.get('LIGHT_PORT', '8765'))
TOKEN = secrets.token_urlsafe(32)
lock = threading.Lock()
timer = None
deadline = None

def local_prefix():
    """First three octets of this machine's LAN address (assumes a /24)."""
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
        s.connect(('192.0.2.1', 9))  # no packet sent; just picks the outbound interface
        return s.getsockname()[0].rsplit('.', 1)[0]

def discover():
    """Find the bulb by MAC. Routers often drop WiZ broadcasts, so unicast-sweep the /24 (~1.5 s)."""
    global IP
    probe = json.dumps({'method': 'getPilot', 'params': {}}).encode()
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
        s.settimeout(0.3)
        prefix = local_prefix()
        for host in range(1, 255):
            try: s.sendto(probe, (f'{prefix}.{host}', 38899))
            except OSError: pass  # one unreachable address must not abort the sweep
        end = time.time() + 1.5
        while time.time() < end:
            # OSError, not just timeout: Windows raises ConnectionResetError when a swept host answers ICMP port-unreachable
            try: data, (addr, _) = s.recvfrom(4096)
            except OSError: continue
            try: mac = json.loads(data).get('result', {}).get('mac', '').lower()
            except ValueError: continue
            if mac == MAC:
                if addr != IP: print(f'Light found at {addr} (was {IP})', flush=True)
                IP = addr
                return True
    return False

def send(method, params):
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
        s.settimeout(1)
        s.connect((IP, 38899))
        packet = json.dumps({'method': method, 'params': params or {}}).encode()
        for _ in range(3):
            try:
                s.send(packet)
                response = json.loads(s.recv(8192))
                if response.get('method') != method:
                    continue
                if 'error' in response:
                    raise ValueError(str(response['error']))
                result = response.get('result', {})
                if result.get('success') is False:
                    raise ValueError('The light rejected this setting')
                return result
            except OSError:  # timeout, or macOS 'Host is down' / 'No route' for a dead address
                time.sleep(0.2)
    raise TimeoutError('Light not responding. Check its power and Wi-Fi.')

def request(method, params=None):
    with lock:
        try: return send(method, params)
        except TimeoutError:
            # address probably changed (DHCP): look for the bulb again, retry once
            if PINNED or not discover(): raise
            return send(method, params)

def validate(params):
    limits = {'dimming': (10,100), 'temp': (2200,6500), 'r': (0,255), 'g': (0,255), 'b': (0,255), 'sceneId': (1,35), 'speed': (20,200)}
    if not isinstance(params, dict) or not params:
        raise ValueError('Supply light settings')
    for k,v in params.items():
        if k == 'state':
            if type(v) is not bool: raise ValueError('state must be boolean')
        elif k not in limits or type(v) is not int or not limits[k][0] <= v <= limits[k][1]:
            raise ValueError('Invalid setting: '+k)
    return params

def expire():
    global deadline
    try: request('setPilot', {'state':False})
    except Exception as e: print('Timer failed:', e, flush=True)
    deadline = None

class Handler(BaseHTTPRequestHandler):
    def reply(self, status, data, kind='application/json'):
        body = json.dumps(data).encode() if kind == 'application/json' else data
        self.send_response(status)
        self.send_header('Content-Type',kind)
        self.send_header('Content-Length',str(len(body)))
        self.send_header('Cache-Control','no-store')
        self.send_header('X-Content-Type-Options','nosniff')
        self.end_headers(); self.wfile.write(body)
    def allowed(self):
        return self.headers.get('Host') in (f'localhost:{PORT}', f'127.0.0.1:{PORT}')
    def do_GET(self):
        if not self.allowed(): return self.reply(403,{'error':'Invalid host'})
        if self.path == '/api/status':
            try: self.reply(200, {'pilot':request('getPilot'),'ip':IP,'deadline':deadline})
            except Exception as e: self.reply(503,{'error':str(e)})
            return
        files = {'/':('index.html','text/html; charset=utf-8'),'/app.js':('app.js','text/javascript'),'/movie.js':('movie.js','text/javascript'),'/style.css':('style.css','text/css')}
        if self.path not in files: return self.reply(404, {'error':'Not found'})
        name,kind=files[self.path]
        content=(ROOT/'static'/name).read_bytes().replace(b'__TOKEN__',TOKEN.encode())
        self.reply(200,content,kind)
    def do_POST(self):
        global timer, deadline
        if not self.allowed() or self.headers.get('X-Light-Token') != TOKEN:
            return self.reply(403,{'error':'Refresh this local app to reconnect'})
        try:
            size=int(self.headers.get('Content-Length','0'))
            if not 0 < size < 4096: raise ValueError('Invalid request size')
            data=json.loads(self.rfile.read(size))
            if self.path == '/api/pilot': result=request('setPilot',validate(data))
            elif self.path == '/api/timer':
                minutes=data.get('minutes')
                if type(minutes) is not int or not 0 <= minutes <= 180: raise ValueError('Choose 0–180 minutes')
                if timer: timer.cancel()
                deadline=time.time()+minutes*60 if minutes else None
                if minutes:
                    timer=threading.Timer(minutes*60,expire);timer.daemon=True;timer.start()
                result={'deadline':deadline}
            else: return self.reply(404,{'error':'Not found'})
            self.reply(200,result)
        except (ValueError,TypeError) as e: self.reply(400,{'error':str(e)})
        except Exception as e: self.reply(503,{'error':str(e)})

if __name__ == '__main__':
    if not PINNED and not discover(): print(f'Light not found on the network; will retry on first use (last known {IP})', flush=True)
    server=ThreadingHTTPServer(('127.0.0.1',PORT),Handler)
    print(f'Light Lab → http://localhost:{PORT} • WiZ {IP}',flush=True)
    if '--open' in __import__('sys').argv: webbrowser.open(f'http://localhost:{PORT}')
    try: server.serve_forever()
    except KeyboardInterrupt: server.server_close()
