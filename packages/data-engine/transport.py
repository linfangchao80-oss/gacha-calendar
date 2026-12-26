"""Bounded public HTTPS transport. No credentials, no retries on denial."""
from time import monotonic, sleep
from urllib.parse import urlsplit
import json
import requests


class PublicHttp:
    def __init__(self, interval=1.0, get=requests.get, clock=monotonic, wait=sleep):
        self.interval, self.get, self.clock, self.wait = interval, get, clock, wait
        self.next_request = {}
        self.requests = 0

    def text(self, url):
        parsed = urlsplit(url)
        if parsed.scheme != "https" or not parsed.hostname or parsed.username:
            raise ValueError("expected a public HTTPS URL")
        host = parsed.hostname
        delay = self.next_request.get(host, 0) - self.clock()
        if delay > 0:
            self.wait(delay)
        self.next_request[host] = self.clock() + self.interval
        self.requests += 1
        deadline = self.clock() + 18
        with self.get(url, headers={"User-Agent": "GachaCalendar/1.0 (public game event calendar)"},
                      timeout=(4, 8), allow_redirects=False, stream=True) as response:
            if response.status_code != 200:
                raise RuntimeError(f"{host} HTTP {response.status_code}")
            data = bytearray()
            for chunk in response.iter_content(chunk_size=65536):
                data.extend(chunk)
                if len(data) > 5_000_000 or self.clock() > deadline:
                    raise RuntimeError(f"{host} response limit")
        return data.decode("utf-8-sig")

    def json(self, url, success=0):
        body = json.loads(self.text(url))
        if body.get("retcode") != success or not isinstance(body.get("data"), dict):
            raise ValueError("upstream returned an error or invalid data")
        return body["data"]
