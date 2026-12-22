"""Smoke test of a deployed API (ADR-0019, openspec change add-first-import): GET /api/health.

Expects 200 and {"status":"ok"}, and the security headers of ADR-0013, point 2. The first call after a
quiet period meets a cold container, so a failed answer is tried again until the wait is over.
Prints the problems only, never a body.

Usage: python tools/smoke/api_smoke.py --host <fqdn> [--wait 180]
"""
import argparse
import json
import sys
import time
import urllib.error
import urllib.request

# The Content Security Policy must keep these directives and must not allow inline code or eval.
# 'wasm-unsafe-eval' is allowed on purpose (Tesseract.js) and is a different token.
CSP_REQUIRED = ("default-src 'self'", "frame-ancestors 'none'", "base-uri 'none'")
CSP_FORBIDDEN = ("'unsafe-inline'", "'unsafe-eval'")
EXACT_HEADERS = {
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
}
HSTS = 'Strict-Transport-Security'


class Answer:
    def __init__(self, status, body, headers):
        self.status, self.body, self.headers = status, body, headers


def fetch(url, timeout=30):
    """One GET. An HTTP error status is an answer, not an exception."""
    try:
        with urllib.request.urlopen(urllib.request.Request(url), timeout=timeout) as r:
            return Answer(r.status, r.read(65536), dict(r.headers))
    except urllib.error.HTTPError as e:
        return Answer(e.code, e.read(65536), dict(e.headers))


def header_problems(headers):
    """What is wrong with the security headers of an answer (empty list when nothing)."""
    found = {k.lower(): v for k, v in headers.items()}
    problems = []
    csp = found.get('content-security-policy')
    if csp is None:
        problems.append('Content-Security-Policy is missing')
    else:
        directives = [d.strip() for d in csp.split(';')]
        tokens = csp.replace(';', ' ').split()
        problems += [f'Content-Security-Policy lacks {r}' for r in CSP_REQUIRED if r not in directives]
        problems += [f'Content-Security-Policy allows {f}' for f in CSP_FORBIDDEN if f in tokens]
    if HSTS.lower() not in found:
        problems.append(f'{HSTS} is missing')
    for name, expected in EXACT_HEADERS.items():
        value = found.get(name.lower())
        if value is None:
            problems.append(f'{name} is missing')
        elif value != expected:
            problems.append(f'{name} is "{value}", expected "{expected}"')
    return problems


def problems_of(answer):
    """What is wrong with the answer of GET /api/health."""
    if answer.status != 200:
        return [f'GET /api/health answered {answer.status}']
    problems = []
    try:
        ok = json.loads(answer.body) == {'status': 'ok'}
    except ValueError:
        ok = False
    if not ok:
        problems.append('GET /api/health body is not {"status":"ok"}')
    return problems + header_problems(answer.headers)


def wait_for_health(call, wait, pause=10, clock=time.monotonic, sleep=time.sleep):
    """Calls until the answer has no problem or the wait is over. Returns the last list of problems."""
    deadline = clock() + wait
    while True:
        try:
            problems = problems_of(call())
        except Exception as e:  # noqa: BLE001  a refused connection or a timeout while the container starts
            problems = [f'no answer: {type(e).__name__}']
        if not problems or clock() >= deadline:
            return problems
        print(f'not ready ({len(problems)} problem(s)); trying again', flush=True)
        sleep(pause)


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument('--host', required=True, help="the API's FQDN, no scheme")
    ap.add_argument('--wait', type=int, default=180, help='seconds for a cold start (a starting value)')
    args = ap.parse_args(argv)
    problems = wait_for_health(lambda: fetch(f'https://{args.host}/api/health'), args.wait)
    if problems:
        for p in problems:
            print(f'FAIL: {p}')
        sys.exit(1)
    print('ok: GET /api/health answered 200 with the security headers')


if __name__ == '__main__':
    main()
