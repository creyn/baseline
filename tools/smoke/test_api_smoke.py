"""Offline tests of the API smoke step: a fake HTTP response, no network, no Azure."""
import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import api_smoke as smoke  # noqa: E402

# Written out, not read from the C# file: the test must disagree when the API's headers drift.
GOOD_HEADERS = {
    'Content-Security-Policy': "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:; "
                               "img-src 'self' blob: data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'",
    'Strict-Transport-Security': 'max-age=31536000',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
}


class Response:
    def __init__(self, status=200, body=b'{"status":"ok"}', headers=None):
        self.status, self.body = status, body
        self.headers = GOOD_HEADERS if headers is None else headers


class HeaderTest(unittest.TestCase):
    def test_the_headers_of_the_api_pass(self):
        self.assertEqual(smoke.header_problems(GOOD_HEADERS), [])

    def test_a_missing_content_security_policy_is_found(self):
        headers = {k: v for k, v in GOOD_HEADERS.items() if k != 'Content-Security-Policy'}
        self.assertEqual(smoke.header_problems(headers), ['Content-Security-Policy is missing'])

    def test_header_names_are_not_case_sensitive(self):
        self.assertEqual(smoke.header_problems({k.lower(): v for k, v in GOOD_HEADERS.items()}), [])

    def test_a_weak_content_security_policy_is_found(self):
        weak = dict(GOOD_HEADERS, **{'Content-Security-Policy': "default-src 'self'; script-src 'self' 'unsafe-inline'"})
        problems = smoke.header_problems(weak)
        self.assertIn("Content-Security-Policy allows 'unsafe-inline'", problems)
        self.assertIn("Content-Security-Policy lacks frame-ancestors 'none'", problems)

    def test_each_other_header_is_checked(self):
        for name in ('Strict-Transport-Security', 'X-Content-Type-Options', 'Referrer-Policy'):
            headers = {k: v for k, v in GOOD_HEADERS.items() if k != name}
            self.assertEqual(smoke.header_problems(headers), [f'{name} is missing'])
        self.assertEqual(smoke.header_problems(dict(GOOD_HEADERS, **{'X-Content-Type-Options': 'sniff'})),
                         ['X-Content-Type-Options is "sniff", expected "nosniff"'])


class HealthTest(unittest.TestCase):
    def test_ok(self):
        self.assertEqual(smoke.problems_of(Response()), [])

    def test_wrong_status_or_body(self):
        self.assertEqual(smoke.problems_of(Response(status=503)), ['GET /api/health answered 503'])
        self.assertIn('GET /api/health body is not {"status":"ok"}', smoke.problems_of(Response(body=b'{"status":"bad"}')))
        self.assertIn('GET /api/health body is not {"status":"ok"}', smoke.problems_of(Response(body=b'<html>')))

    def test_a_page_with_no_headers_fails_on_them_too(self):
        self.assertGreater(len(smoke.problems_of(Response(headers={}))), 1)


class WaitTest(unittest.TestCase):
    def run_wait(self, answers, wait=180):
        now, calls = [0], []

        def fetch():
            calls.append(1)
            answer = answers[min(len(calls), len(answers)) - 1]
            if isinstance(answer, Exception):
                raise answer
            return answer
        result = smoke.wait_for_health(fetch, wait, pause=10, clock=lambda: now[0],
                                       sleep=lambda s: now.__setitem__(0, now[0] + s))
        return result, len(calls)

    def test_a_cold_start_is_waited_for(self):
        result, calls = self.run_wait([OSError('refused'), Response(status=503), Response()])
        self.assertEqual(result, [])
        self.assertEqual(calls, 3)

    def test_it_gives_up_after_the_wait_with_the_last_problem(self):
        result, calls = self.run_wait([Response(status=503)], wait=30)
        self.assertEqual(result, ['GET /api/health answered 503'])
        self.assertGreater(calls, 1)

    def test_a_connection_error_to_the_end_is_a_problem(self):
        result, _ = self.run_wait([OSError('refused')], wait=20)
        self.assertEqual(result, ['no answer: OSError'])

    def test_missing_headers_are_not_retried_into_a_pass(self):
        result, _ = self.run_wait([Response(headers={})], wait=20)
        self.assertIn('Content-Security-Policy is missing', result)


if __name__ == '__main__':
    unittest.main()
