# Static server WITH HTTP Range support (needed so <video> is seekable in tests).
import http.server, os, re, sys


class H(http.server.SimpleHTTPRequestHandler):
    def send_head(self):
        r = self.headers.get('Range')
        path = self.translate_path(self.path)
        if not r or not os.path.isfile(path):
            return super().send_head()
        m = re.match(r'bytes=(\d*)-(\d*)', r)
        size = os.path.getsize(path)
        a = int(m.group(1)) if m.group(1) else 0
        b = int(m.group(2)) if m.group(2) else size - 1
        b = min(b, size - 1)
        f = open(path, 'rb')
        f.seek(a)
        self.send_response(206)
        self.send_header('Content-Type', self.guess_type(path))
        self.send_header('Accept-Ranges', 'bytes')
        self.send_header('Content-Range', f'bytes {a}-{b}/{size}')
        self.send_header('Content-Length', str(b - a + 1))
        self.end_headers()
        self._left = b - a + 1
        return f

    def copyfile(self, src, dst):
        n = getattr(self, '_left', None)
        if n is None:
            return super().copyfile(src, dst)
        while n > 0:
            d = src.read(min(65536, n))
            if not d:
                break
            dst.write(d)
            n -= len(d)
        self._left = None

    def end_headers(self):
        self.send_header('Accept-Ranges', 'bytes') if not self.headers.get('Range') else None
        super().end_headers()

    def log_message(self, *a):
        pass


http.server.ThreadingHTTPServer(('', int(sys.argv[1]) if len(sys.argv) > 1 else 8123), H).serve_forever()
