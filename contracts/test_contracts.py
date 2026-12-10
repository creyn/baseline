"""Tests of the contracts: schemas, examples and the text blob checks.

Needs jsonschema (contracts/requirements.txt). Run: python3 -m unittest discover -s contracts
"""
import copy
import json
import os
import re
import sys
import unittest

from jsonschema import Draft202012Validator

HERE = os.path.dirname(os.path.abspath(__file__))
EXAMPLES = os.path.join(HERE, 'examples')
sys.path.insert(0, HERE)
import manifest_checks  # noqa: E402
import text_checks  # noqa: E402


def load(path):
    with open(path, encoding='utf-8') as f:
        return json.load(f)


SCHEMAS = {name[:-len('.schema.json')]: load(os.path.join(HERE, name))
           for name in sorted(os.listdir(HERE)) if name.endswith('.schema.json')}
API_FILE = os.path.join(HERE, 'api.v1.openapi.json')
# The examples of the HTTP contract are checked in ApiContract, against the OpenAPI file.
EXAMPLE_FILES = sorted(n for n in os.listdir(EXAMPLES) if n.endswith('.json') and not n.startswith('api.'))
API_EXAMPLE_FILES = sorted(n for n in os.listdir(EXAMPLES) if n.startswith('api.') and n.endswith('.json'))


def validator(schema_name, definition=None):
    schema = SCHEMAS[schema_name]
    if definition:
        schema = {**schema, '$ref': f'#/$defs/{definition}'}
        schema.pop('oneOf', None)
    return Draft202012Validator(schema)


def errors(schema_name, doc, definition=None):
    return [e.message for e in validator(schema_name, definition).iter_errors(doc)]


def schema_of(example_name):
    """messages.v1.extracted.json belongs to messages.v1.schema.json."""
    return '.'.join(example_name.split('.')[:2])


def example(name):
    return load(os.path.join(EXAMPLES, name))


class SchemasAndExamples(unittest.TestCase):
    def test_schemas_are_valid(self):
        for name, schema in SCHEMAS.items():
            with self.subTest(schema=name):
                Draft202012Validator.check_schema(schema)

    def test_every_schema_has_an_example(self):
        named = {schema_of(n) for n in EXAMPLE_FILES}
        self.assertEqual(set(SCHEMAS), named)

    def test_examples_are_valid(self):
        for name in EXAMPLE_FILES:
            with self.subTest(example=name):
                schema = schema_of(name)
                self.assertIn(schema, SCHEMAS, 'an example must start with its schema name')
                self.assertEqual(errors(schema, example(name)), [])

    def test_message_examples_match_their_own_type(self):
        for name in EXAMPLE_FILES:
            if name.startswith('messages.v1.'):
                with self.subTest(example=name):
                    doc = example(name)
                    self.assertEqual(errors('messages.v1', doc, doc['type']), [])


class Messages(unittest.TestCase):
    def setUp(self):
        self.extracted = example('messages.v1.extracted.json')
        self.failed = example('messages.v1.failed.json')

    def test_timeout_is_never_sent(self):
        self.failed['reason'] = 'timeout'
        self.assertTrue(errors('messages.v1', self.failed))

    def test_failed_needs_a_reason(self):
        del self.failed['reason']
        self.assertTrue(errors('messages.v1', self.failed))

    def test_no_content_in_a_message(self):
        self.extracted['value'] = '18'
        self.assertTrue(errors('messages.v1', self.extracted))

    def test_a_reason_only_on_failed(self):
        self.extracted['reason'] = 'no_results'
        self.assertTrue(errors('messages.v1', self.extracted))

    def test_a_newer_minor_version_is_accepted(self):
        self.extracted['schemaVersion'] = '1.1'
        self.assertEqual(errors('messages.v1', self.extracted), [])

    def test_another_major_version_is_not_v1(self):
        for version in ('2.0', '1', 1, '1.01'):
            with self.subTest(version=version):
                self.extracted['schemaVersion'] = version
                self.assertTrue(errors('messages.v1', self.extracted))

    def test_user_id_is_ours_not_the_oid(self):
        self.extracted['userId'] = '3f2b8c1e-5a4d-4e6f-9b7a-1c2d3e4f5a6b'
        self.assertTrue(errors('messages.v1', self.extracted))

    def test_ids_must_be_uuidv7(self):
        self.extracted['verId'] = '3f2b8c1e-5a4d-4e6f-9b7a-1c2d3e4f5a6b'
        self.assertTrue(errors('messages.v1', self.extracted))

    def test_unknown_type(self):
        self.extracted['type'] = 'Checked'
        self.assertTrue(errors('messages.v1', self.extracted))


class CheckAndBlocked(unittest.TestCase):
    def setUp(self):
        self.check = example('messages.v1.check-requested.json')
        self.blocked = example('messages.v1.blocked.json')

    def test_blocked_needs_regions(self):
        del self.blocked['regions']
        self.assertTrue(errors('messages.v1', self.blocked))
        self.blocked['regions'] = []
        self.assertTrue(errors('messages.v1', self.blocked))

    def test_a_region_needs_every_field(self):
        for field in ('page', 'x', 'y', 'w', 'h', 'rule'):
            with self.subTest(field=field):
                broken = copy.deepcopy(self.blocked)
                del broken['regions'][0][field]
                self.assertTrue(errors('messages.v1', broken))

    def test_no_text_in_a_region(self):
        for field, value in (('text', 'read text'), ('value', '18')):
            with self.subTest(field=field):
                broken = copy.deepcopy(self.blocked)
                broken['regions'][0][field] = value
                self.assertTrue(errors('messages.v1', broken))

    def test_the_rule_is_a_code_not_text(self):
        self.blocked['regions'][0]['rule'] = 'Jan Testowy 12'
        self.assertTrue(errors('messages.v1', self.blocked))

    def test_pages_count_from_one_and_boxes_are_fractions(self):
        for field, value in (('page', 0), ('page', 1.5), ('x', 1.2), ('y', -0.1), ('w', 12), ('h', '0.1')):
            with self.subTest(field=field, value=value):
                broken = copy.deepcopy(self.blocked)
                broken['regions'][0][field] = value
                self.assertTrue(errors('messages.v1', broken))

    def test_regions_only_on_blocked(self):
        self.check['regions'] = self.blocked['regions']
        self.assertTrue(errors('messages.v1', self.check))
        self.check['regions'] = []
        self.assertTrue(errors('messages.v1', self.check))

    def test_at_most_100_regions(self):
        region = self.blocked['regions'][0]
        self.blocked['regions'] = [region] * 100
        self.assertEqual(errors('messages.v1', self.blocked), [])
        self.blocked['regions'] = [region] * 101
        self.assertTrue(errors('messages.v1', self.blocked))


class Manifest(unittest.TestCase):
    def setUp(self):
        self.manifest = example('manifest.v1.one-page.json')

    def test_example_passes_the_checks(self):
        self.assertEqual(manifest_checks.problems(self.manifest), [])

    def test_the_new_fields_are_required(self):
        for field in ('keptRegions', 'originalSha256'):
            with self.subTest(field=field):
                broken = copy.deepcopy(self.manifest)
                del broken[field]
                self.assertTrue(errors('manifest.v1', broken))

    def test_the_original_hash_is_64_lowercase_hex(self):
        for value in ('A' * 64, 'a' * 63, 'g' * 64, None):
            with self.subTest(value=value):
                self.manifest['originalSha256'] = value
                self.assertTrue(errors('manifest.v1', self.manifest))

    def test_a_region_has_a_kind_and_fractions_and_no_text(self):
        for field, value in (('kind', 'header'), ('x', 1.5), ('w', -1), ('text', 'read text')):
            with self.subTest(field=field):
                broken = copy.deepcopy(self.manifest)
                broken['keptRegions'][0][0][field] = value
                self.assertTrue(errors('manifest.v1', broken))

    def test_a_page_may_keep_no_region(self):
        self.manifest['keptRegions'] = [[]]
        self.assertEqual(errors('manifest.v1', self.manifest), [])
        self.assertEqual(manifest_checks.problems(self.manifest), [])

    def test_one_list_per_page(self):
        self.manifest['order'].append('b' * 64)
        self.assertEqual(errors('manifest.v1', self.manifest), [])
        self.assertEqual(manifest_checks.problems(self.manifest), ['manifestInvalid'])
        self.manifest['keptRegions'] = [[], [], []]
        self.assertEqual(manifest_checks.problems(self.manifest), ['manifestInvalid'])

    def test_a_region_stays_on_the_page(self):
        for field, value in (('x', 0.9), ('y', 0.9)):
            with self.subTest(field=field):
                broken = copy.deepcopy(self.manifest)
                broken['keptRegions'][0][1][field] = value
                self.assertEqual(manifest_checks.problems(broken), ['manifestInvalid'])

    def test_a_problem_is_an_upload_rule_code_and_nothing_else(self):
        codes = self.api_rules()
        self.manifest['keptRegions'][0][0]['x'] = 0.9
        self.manifest['order'].append('b' * 64)
        found = manifest_checks.problems(self.manifest)
        self.assertEqual(found, ['manifestInvalid'])
        self.assertTrue(set(found) <= set(codes))

    @staticmethod
    def api_rules():
        return load(API_FILE)['components']['schemas']['UploadRule']['enum']

    def test_the_cases_of_the_manifest(self):
        """The same cases are run by the API's tests (.NET, task 7.4 of add-first-import)."""
        with open(os.path.join(HERE, 'manifest_cases.json'), encoding='utf-8') as f:
            cases = json.load(f)['cases']
        names = [c['name'] for c in cases]
        self.assertEqual(len(names), len(set(names)))
        self.assertIn(None, [c['expected'] for c in cases])
        for case in cases:
            with self.subTest(case=case['name']):
                manifest = case['manifest']
                major = str(manifest.get('schemaVersion', '')).split('.')[0]
                if major != '1':
                    got = 'manifestVersionUnknown'
                elif errors('manifest.v1', manifest):
                    got = 'manifestInvalid'
                else:
                    got = (manifest_checks.problems(manifest) or [None])[0]
                self.assertEqual(got, case['expected'])
                self.assertIn(got, self.api_rules() + [None])


class TextBlob(unittest.TestCase):
    def setUp(self):
        self.doc = example('text.v1.iron-one-page.json')

    def words(self):
        return {w['id']: w for p in self.doc['pages'] for w in p['words']}

    def test_example_passes_the_checks(self):
        self.assertEqual(text_checks.problems(self.doc), [])

    def test_no_results_is_not_a_blob(self):
        self.doc['results'] = []
        self.assertTrue(errors('text.v1', self.doc))

    def test_a_date_needs_an_offset(self):
        self.doc['documentDates'][0]['at'] = '2026-04-10T07:25:00'
        self.assertTrue(errors('text.v1', self.doc))

    def test_a_date_needs_a_kind(self):
        del self.doc['documentDates'][0]['kind']
        self.assertTrue(errors('text.v1', self.doc))

    def test_a_result_needs_collected_at_or_null(self):
        self.doc['results'][0]['collectedAt'] = None
        self.assertEqual(errors('text.v1', self.doc), [])
        del self.doc['results'][0]['collectedAt']
        self.assertTrue(errors('text.v1', self.doc))

    def date(self, kind, at, has_time=True):
        return {'label': kind, 'text': at, 'at': at, 'timeZone': 'Europe/Warsaw', 'hasTime': has_time, 'kind': kind}

    def test_collected_at_rule(self):
        pick = text_checks.collected_at
        own = [self.date('performed', '2026-04-11T00:00:00+02:00', False)]
        document = [self.date('printed', '2026-04-12T10:00:00+02:00'),
                    self.date('registered', '2026-04-10T07:00:00+02:00'),
                    self.date('collected', '2026-04-10T07:25:00+02:00'),
                    self.date('collected', '2026-04-10T05:20:00Z')]
        self.assertEqual(pick(own, document), ('2026-04-10T05:20:00Z', True))
        self.assertEqual(pick(own, document[:2]), ('2026-04-10T07:00:00+02:00', True))
        self.assertEqual(pick(own, document[:1]), ('2026-04-11T00:00:00+02:00', False))
        self.assertEqual(pick([], document[:1]), (None, None))
        result_collected = [self.date('collected', '2026-04-09T08:00:00+02:00')]
        self.assertEqual(pick(result_collected, document), ('2026-04-09T08:00:00+02:00', True))

    def test_collected_at_must_follow_the_rule(self):
        self.doc['results'][0]['collectedAt'] = '2026-04-12T10:00:00+02:00'
        self.assertEqual(text_checks.problems(self.doc), ['result 1: collectedAt: is not the date the rule picks'])

    def test_a_box_is_a_fraction_of_the_page(self):
        self.doc['pages'][0]['words'][0]['box']['x'] = 120
        self.assertTrue(errors('text.v1', self.doc))

    def test_a_value_the_model_did_not_read(self):
        self.doc['results'][0]['value'] = '16'
        self.assertEqual(text_checks.problems(self.doc), ['result 1: value: does not equal its words'])

    def test_a_word_that_does_not_exist(self):
        self.doc['results'][0]['source']['value'] = ['p1w99']
        self.assertEqual(text_checks.problems(self.doc), ['result 1: value: word p1w99 does not exist'])

    def test_a_word_on_another_page(self):
        page2 = {'index': 2, 'sha256': '0' * 64, 'words': [
            {'id': 'p2w1', 'text': '18', 'box': {'x': 0.4, 'y': 0.1, 'w': 0.03, 'h': 0.01}, 'confidence': 0.9}]}
        self.doc['pages'].append(page2)
        self.doc['results'][0]['source']['value'] = ['p2w1']
        self.assertEqual(text_checks.problems(self.doc), ['result 1: value: word p2w1 is not on page 1'])

    def test_a_footnote_marker_on_the_unit(self):
        self.assertEqual(self.words()['p1w3']['text'], 'ng/ml*')
        self.assertEqual(self.doc['results'][0]['unit'], 'ng/ml')
        self.assertEqual(text_checks.problems(self.doc), [])

    def test_a_range_with_spaces(self):
        self.doc['results'][0]['range']['text'] = '30 – 400'
        self.assertEqual(text_checks.problems(self.doc), ['result 1: range: does not equal its words'])
        self.doc['results'][0]['range']['text'] = '30  -  400'
        self.assertEqual(text_checks.problems(self.doc), [])

    def test_value_and_unit_in_one_word(self):
        self.doc['pages'][0]['words'][1]['text'] = '18ng/ml'
        self.doc['results'][0]['source']['unit'] = ['p1w2']
        self.assertEqual(text_checks.problems(self.doc), [])
        self.doc['results'][0]['value'] = '1'
        self.assertEqual(text_checks.problems(self.doc), ['result 1: value and unit: do not equal their shared words'])

    def test_value_and_unit_split_inside_the_number(self):
        self.doc['pages'][0]['words'][1]['text'] = '18ng/ml'
        r = self.doc['results'][0]
        r['source']['unit'] = ['p1w2']
        r['value'], r['unit'] = '1', '8ng/ml'
        self.assertEqual(text_checks.problems(self.doc), ['result 1: value and unit: do not equal their shared words'])

    def test_a_unit_misread_by_ocr_is_the_known_unit(self):
        k = text_checks.known_unit
        self.assertEqual([k(u) for u in ('tys/ul', 'min/ul', 'U/I', 'ulU/ml', 'μIU/ml', 'mlU/l', 'ug/dl', 'fI')],
                         ['tys/µl', 'mln/µl', 'U/l', 'µIU/ml', 'µIU/ml', 'mIU/l', 'µg/dl', 'fl'])
        self.assertEqual([k(u) for u in ('IU/ml', 'ng/ml', 'xyz', 'HbAlc', None)], [None] * 5)  # right, or unknown
        self.pages_word('p1w3', 'ug/dl*')
        r = self.doc['results'][0]
        r['unit'] = 'µg/dl'
        self.assertEqual(text_checks.problems(self.doc), [])
        r['unit'] = 'mg/dl'  # not what the words can stand for
        self.assertEqual(text_checks.problems(self.doc), ['result 1: unit: does not equal its words'])

    def test_a_decimal_comma_read_as_a_point_is_the_known_unit(self):
        k = text_checks.known_unit
        self.assertEqual(k('ml/min/1.73m2'), 'ml/min/1,73m2')
        self.assertEqual(k('mI/min/1.73m2*'), 'ml/min/1,73m2')  # with another misreading and a footnote marker
        self.assertEqual(k('mL/min/1.73m2'), 'mL/min/1,73m2')
        self.assertIsNone(k('ml/min/1,73m2'))  # read right
        self.assertEqual([k(u) for u in ('mg/dl', 'ng/ml', 'tys/µl', 's', '%', 'mm/h')], [None] * 6)  # no comma, unchanged
        self.pages_word('p1w3', 'ml/min/1.73m2')
        r = self.doc['results'][0]
        r['unit'] = 'ml/min/1,73m2'
        self.assertEqual(text_checks.problems(self.doc), [])
        self.assertTrue(text_checks.unit_matches('ml/min/1,73m2', 'ml/min/1.73m2'))
        self.assertFalse(text_checks.unit_matches('ml/min/1,73m2', 'ml/min/1.74m2'))

    def test_the_decimal_point_does_not_make_two_units_one(self):
        reads = {}
        for unit in text_checks.KNOWN_UNITS:
            for read in text_checks._misreadings(unit):
                reads.setdefault(read, set()).add(unit)
        self.assertEqual([r for r, units in reads.items() if len(units) > 1], [])
        self.assertNotIn('ml/min/1.73m2', text_checks.KNOWN_UNITS)

    def test_a_misread_unit_in_one_word_with_the_value(self):
        self.pages_word('p1w2', '18ug/dl')
        r = self.doc['results'][0]
        r['source']['unit'], r['unit'] = ['p1w2'], 'µg/dl'
        self.assertEqual(text_checks.problems(self.doc), [])

    def test_capital_l_units_and_no_clashes(self):
        self.assertEqual(text_checks.known_unit('tys/uL'), 'tys/µL')
        self.assertIsNone(text_checks.known_unit('mg/dL'))
        for read, unit in text_checks._UNIT_TABLE.items():  # a reading stands for one unit and is never a unit itself
            self.assertNotIn(read, text_checks.KNOWN_UNITS)
            self.assertEqual(sum(read in text_checks._misreadings(u) for u in text_checks.KNOWN_UNITS), 1, read)

    def test_a_range_of_several_bands_has_no_bounds(self):
        cases = {'30 - 400': 1, '<190': 1, 'ujemny': 0, 'na czczo: <150 nie na czczo: <175': 2, '12,0-14,0': 1,
                 '0,5 – 4,5': 1, 'M: 13–17 K: 12–16': 2, 'wg ESC 2019-2021: <115': 1, '8:00-10:00 <20': 1,
                 '2019-08-31': 0, '01-02-2026': 0, '0-20 ng/ml Deficyt >20-30 ng/ml': 2,
                 'K: 12.0-16.0 M: 13.5-17.5': 2, '0.5-10': 1}
        self.assertEqual({t: text_checks.bands(t) for t in cases}, cases)
        r = self.doc['results'][0]
        r['range'] = {'text': '30 - 400', 'low': '30', 'high': '400', 'kind': 'interval'}
        self.assertEqual(text_checks.problems(self.doc), [])
        self.pages_word('p1w4', '<30')
        self.pages_word('p1w6', '<400')
        r['range'] = {'text': '<30 - <400', 'low': '30', 'high': '400', 'kind': 'interval'}
        self.assertEqual(text_checks.problems(self.doc),
                         ['result 1: range: a range with several bands must have kind text and no bounds'])
        r['range'] = {'text': '<30 - <400', 'low': None, 'high': None, 'kind': 'text'}
        self.assertEqual(text_checks.problems(self.doc), [])

    def test_a_range_without_the_method_line(self):
        r = self.doc['results'][0]
        self.pages_word('p1w4', '30-400 metoda')
        r['range'] = {'text': '30-400 metoda', 'low': None, 'high': None, 'kind': 'text'}
        r['source']['range'] = ['p1w4']
        self.assertEqual(text_checks.problems(self.doc),
                         ['result 1: range: holds the method or analyser line; return that line in method and analyser'])
        for text in ('Wartość oczekiwana: <190', 'ujemny', 'Wartości oczekiwane: kategorie ryzyka <115'):
            self.assertIsNone(text_checks._METHOD_LINE.search(text), text)
        for text in ('>40 Analizator Cobas pro', '<5 (metoda ECLIA)', '<5 oznaczono metodą CLIA',
                     '4-10 na analizatorze Sysmex', 'metoda Westergrena: K <12 mm/h'):
            self.assertIsNotNone(text_checks._METHOD_LINE.search(text), text)

    def test_the_word_check_says_which_way_it_differs(self):
        src = self.doc['results'][0]['source']
        src['range'] = src['range'] + ['p1w3']
        self.assertEqual(text_checks.problems(self.doc), ['result 1: range: its word ids hold more words than its text; '
                                                          'list only the ids of the words in the text, '
                                                          'or copy the whole text'])
        src['range'] = src['range'][:1]
        self.assertEqual(text_checks.problems(self.doc), ['result 1: range: its text has words whose ids are missing; '
                                                          'list the id of every word in the text'])

    def test_low_confidence_is_set_by_the_words(self):
        word = next(w for p in self.doc['pages'] for w in p['words'] if w['id'] == 'p1w3')
        word['confidence'] = 0.43
        self.assertEqual(text_checks.problems(self.doc), ['result 1: lowConfidence: is not what the word confidences say'])
        self.doc['results'][0]['lowConfidence'] = True
        self.assertEqual(text_checks.problems(self.doc), [])

    def test_unread_results(self):
        self.doc['unread'] = [{'page': 1, 'box': {'x': 0.1, 'y': 0.2, 'w': 0.3, 'h': 0.02}, 'fields': ['range']},
                              {'page': 1, 'box': None, 'fields': ['name', 'other']}]
        self.assertEqual(errors('text.v1', self.doc), [])
        self.assertEqual(text_checks.problems(self.doc), [])
        self.doc['unread'][0]['page'] = 2
        self.assertEqual(text_checks.problems(self.doc), ['unread 1: page 2 does not exist'])
        self.doc['unread'][0]['fields'] = []
        self.assertTrue(errors('text.v1', self.doc))

    def pages_word(self, word_id, text):
        next(w for p in self.doc['pages'] for w in p['words'] if w['id'] == word_id)['text'] = text

    def test_flags_are_mapped_by_code(self):
        self.assertEqual([text_checks.map_flag(m) for m in ('H', '↑', 'L', '↓', '*', '+', None)],
                         ['H', 'H', 'L', 'L', None, None, None])
        r = self.doc['results'][0]
        r['flagPrinted'], r['flag'] = '*', 'H'
        self.assertEqual(text_checks.problems(self.doc), ['result 1: flag: does not match the printed marker'])
        r['flag'] = None
        self.assertEqual(text_checks.problems(self.doc), [])

    def test_text_that_does_not_fit_its_column(self):
        self.doc['results'][0]['value'] = '1' * 101
        self.assertTrue(errors('text.v1', self.doc))

    def test_a_unit_without_words(self):
        self.doc['results'][0]['source']['unit'] = []
        self.assertEqual(text_checks.problems(self.doc),
                         ['result 1: unit: text and word ids must be both present or both empty'])

    def test_no_unit(self):
        r = self.doc['results'][0]
        r['unit'], r['source']['unit'] = None, []
        self.assertEqual(text_checks.problems(self.doc), [])

    def test_pages_in_order(self):
        doc = copy.deepcopy(self.doc)
        doc['pages'][0]['index'] = 2
        self.assertIn('pages must be numbered 1..n in order', text_checks.problems(doc))

    def test_problems_never_quote_the_page(self):
        self.doc['results'][0]['value'] = '16'
        self.doc['results'][1]['name'] = 'Transferyna'
        found = text_checks.problems(self.doc)
        self.assertEqual(len(found), 2)
        for p in found:
            for text in ('16', '18', 'Transferyna', 'Żelazo', 'Ferrytyna'):
                self.assertNotIn(text, p)


# Which schema in components of api.v1.openapi.json each API example must satisfy.
API_EXAMPLES = {
    'api.v1.review-response.json': 'ReviewResponse',
    'api.v1.approve-request.json': 'ApproveRequest',
    'api.v1.approve-response.json': 'ApproveResponse',
    'api.v1.problem-version-changed.json': 'VersionChangedProblem',
    'api.v1.problem-invalid-approval.json': 'InvalidApprovalProblem',
    'api.v1.problem-invalid-request.json': 'InvalidRequestProblem',
    'api.v1.problem-antiforgery.json': 'AntiforgeryProblem',
    'api.v1.me-signed-in.json': 'MeResponse',
    'api.v1.me-consent-needed.json': 'MeResponse',
    'api.v1.me-anonymous.json': 'MeResponse',
    'api.v1.consent-request.json': 'ConsentRequest',
    'api.v1.consent-response.json': 'ConsentResponse',
    'api.v1.documents-response.json': 'DocumentList',
    'api.v1.upload-accepted.json': 'AcceptedVersion',
    'api.v1.upload-existing.json': 'ImportedVersion',
    'api.v1.lookup-request.json': 'LookupRequest',
    'api.v1.lookup-response.json': 'LookupResponse',
    'api.v1.lookup-response-empty.json': 'LookupResponse',
    'api.v1.results-response.json': 'ResultsResponse',
    'api.v1.health-response.json': 'HealthResponse',
    'api.v1.problem-consent-required.json': 'ConsentRequiredProblem',
    'api.v1.problem-version-in-progress.json': 'VersionInProgressProblem',
    'api.v1.problem-payload-too-large.json': 'PayloadTooLargeProblem',
    'api.v1.problem-invalid-upload.json': 'InvalidUploadProblem',
    'api.v1.problem-invalid-lookup.json': 'InvalidLookupProblem',
    'api.v1.problem-invalid-consent.json': 'InvalidConsentProblem',
    'api.v1.problem-daily-limit.json': 'DailyLimitProblem',
    'api.v1.problem-unavailable.json': 'Problem',
}


def inline(node, root):
    """The schema with every $ref replaced by its target and the descriptions dropped, to compare two files."""
    if isinstance(node, dict):
        if '$ref' in node:
            return inline(resolve(root, node['$ref']), root)
        return {k: inline(v, root) for k, v in node.items() if k != 'description'}
    if isinstance(node, list):
        return [inline(v, root) for v in node]
    return node


def refs(node):
    """Every $ref in a document."""
    if isinstance(node, dict):
        for key, value in node.items():
            if key == '$ref':
                yield value
            else:
                yield from refs(value)
    elif isinstance(node, list):
        for item in node:
            yield from refs(item)


def resolve(doc, ref):
    node = doc
    for part in ref[2:].split('/'):
        node = node[part]
    return node


def api_errors(api, name, instance):
    """Validate against one schema of the OpenAPI file; OpenAPI 3.1 schemas are JSON Schema 2020-12."""
    schema = {'$ref': f'#/components/schemas/{name}', 'components': api['components']}
    return [e.message for e in Draft202012Validator(schema).iter_errors(instance)]


class ApiContract(unittest.TestCase):
    """The HTTP contract of the review screen (api.v1.openapi.json)."""

    def setUp(self):
        self.api = load(API_FILE)

    def test_it_is_openapi_3_1_and_its_schemas_are_valid(self):
        self.assertTrue(self.api['openapi'].startswith('3.1.'))
        for name, schema in self.api['components']['schemas'].items():
            with self.subTest(schema=name):
                Draft202012Validator.check_schema(schema)

    def test_the_upload_rules_are_the_codes_of_the_import_spec(self):
        codes = self.api['components']['schemas']['UploadRule']['enum']
        # The living spec once add-first-import is archived; the change's own spec until then.
        living = os.path.join(HERE, '..', 'openspec', 'specs', 'import', 'spec.md')
        change = os.path.join(HERE, '..', 'openspec', 'changes', 'add-first-import', 'specs', 'import', 'spec.md')
        spec = living if os.path.exists(living) else change
        with open(spec, encoding='utf-8') as f:
            text = f.read()
        listed = text[text.index('The codes are'):text.index('a new code SHALL be added here')]
        self.assertEqual(sorted(codes), sorted(re.findall(r'`(\w+)`', listed)))

    def test_a_blocked_region_is_the_same_as_in_the_blocked_message(self):
        message = SCHEMAS['messages.v1']['$defs']['blockedRegion']
        api = self.api['components']['schemas']['BlockedRegion']
        self.assertEqual(sorted(api['required']), sorted(message['required']))
        self.assertEqual(api['properties']['rule']['enum'], message['properties']['rule']['enum'])

    def test_every_ref_resolves(self):
        for ref in refs(self.api):
            with self.subTest(ref=ref):
                self.assertTrue(ref.startswith('#/'))
                resolve(self.api, ref)

    def test_the_api_lives_under_the_api_prefix(self):
        # The UI's own paths (the review page) are on the same domain, so the API has a prefix.
        self.assertEqual(self.api['servers'], [{'url': '/api'}])

    def test_every_operation_has_an_id_and_problem_responses(self):
        ids = []
        for path, item in self.api['paths'].items():
            for method, op in item.items():
                with self.subTest(path=path, method=method):
                    ids.append(op['operationId'])
                    wanted = ['500', '503']
                    if op.get('security') != []:  # GET /me and GET /health work without a session
                        wanted.append('401')
                        if path != '/consent':
                            wanted.append('403')
                    if '{' in path:
                        wanted.append('404')
                    for status in wanted:
                        self.assertIn(status, op['responses'])
                    for status, response in op['responses'].items():
                        if not status.startswith('2'):
                            if '$ref' in response:
                                response = resolve(self.api, response['$ref'])
                            self.assertIn('application/problem+json', response['content'])
        self.assertEqual(len(ids), len(set(ids)))

    def test_every_example_is_mapped_and_valid(self):
        self.assertEqual(set(API_EXAMPLES), set(API_EXAMPLE_FILES))
        for name, schema in API_EXAMPLES.items():
            with self.subTest(example=name):
                self.assertEqual(api_errors(self.api, schema, example(name)), [])

    def test_shared_names_mean_the_same_as_in_text_v1(self):
        text = SCHEMAS['text.v1']
        result = text['$defs']['result']['properties']
        comp = self.api['components']['schemas']
        mine = lambda node: inline(node, self.api)  # noqa: E731
        theirs = lambda node: inline(node, text)  # noqa: E731

        self.assertEqual(mine(comp['Range']), theirs(result['range']))
        self.assertEqual(mine(comp['Box']), theirs(text['$defs']['box']))
        self.assertEqual(mine(comp['Uuidv7']), theirs(text['$defs']['uuidv7']))
        self.assertEqual(mine(comp['Sha256']), theirs(text['$defs']['sha256']))
        self.assertEqual(mine(comp['Instant']), theirs(text['$defs']['instant']))
        review = comp['ReviewResult']['properties']
        for field in ('name', 'value', 'unit', 'flagPrinted', 'flag', 'material', 'condition',
                      'collectedAt', 'collectedHasTime', 'lowConfidence'):
            with self.subTest(field=field):
                self.assertEqual(mine(review[field]), theirs(result[field]))
        unread = text['properties']['unread']['items']['properties']
        place = comp['UnreadPlace']['properties']
        self.assertEqual(mine(place['fields']), theirs(unread['fields']))
        self.assertEqual(mine(place['page']), theirs(unread['page']))
        self.assertEqual(mine(place['bbox']), theirs(unread['box']))

    def test_request_fields_mean_the_same_as_in_text_v1(self):
        text = SCHEMAS['text.v1']
        result = text['$defs']['result']['properties']
        comp = self.api['components']['schemas']
        for schema, fields in (('Correction', ('value', 'unit', 'condition')),
                               ('EnteredResult', ('name', 'value', 'unit', 'material', 'condition')),
                               ('Mapping', ('name', 'material', 'condition'))):
            for field in fields:
                with self.subTest(schema=schema, field=field):
                    self.assertEqual(inline(comp[schema]['properties'][field], self.api),
                                     inline(result[field], text))
        self.assertNotIn('material', comp['EnteredResult']['required'])
        self.assertNotIn('condition', comp['EnteredResult']['required'])

    def test_a_review_has_at_least_one_result(self):
        doc = example('api.v1.review-response.json')
        doc['results'] = []
        self.assertNotEqual(api_errors(self.api, 'ReviewResponse', doc), [])

    def test_approve_declares_409_and_422_and_a_mapping_without_a_result_is_a_code(self):
        post = self.api['paths']['/documents/{docId}/versions/{verId}/approve']['post']
        for status in ('400', '401', '404', '409', '422', '500', '503'):
            self.assertIn(status, post['responses'])
        codes = self.api['components']['schemas']['InvalidApprovalProblem']['properties']['errors']['items']['properties']['code']['enum']
        self.assertIn('mappingUnknown', codes)

    def test_the_422_codes_are_the_table_of_the_living_spec(self):
        codes = self.api['components']['schemas']['InvalidApprovalProblem']['properties']['errors']['items']['properties']['code']['enum']
        spec = os.path.join(HERE, '..', 'openspec', 'specs', 'review-contract', 'spec.md')
        with open(spec, encoding='utf-8') as f:
            rows = [line for line in f if line.startswith('| `')]
        table = [row.split('`')[1] for row in rows]
        self.assertEqual(sorted(codes), sorted(table))

    def test_a_concrete_problem_fixes_its_status(self):
        comp = self.api['components']['schemas']
        for name, status in (('InvalidRequestProblem', 400), ('AntiforgeryProblem', 400),
                             ('VersionChangedProblem', 409), ('InvalidApprovalProblem', 422),
                             ('ConsentRequiredProblem', 403), ('VersionInProgressProblem', 409),
                             ('PayloadTooLargeProblem', 413), ('InvalidUploadProblem', 422),
                             ('InvalidLookupProblem', 422), ('InvalidConsentProblem', 422),
                             ('DailyLimitProblem', 429)):
            with self.subTest(problem=name):
                self.assertEqual(comp[name]['properties']['status'], {'const': status})
        doc = example('api.v1.problem-version-changed.json')
        doc['status'] = 422
        self.assertNotEqual(api_errors(self.api, 'VersionChangedProblem', doc), [])

    def test_the_review_is_made_of_sql_fields_only(self):
        """No page list, no page hash of an unread place: the page image and its words are out of scope."""
        comp = self.api['components']['schemas']
        self.assertNotIn('pages', comp['ReviewResponse']['properties'])
        self.assertNotIn('pageSha', comp['UnreadPlace']['properties'])

    def test_the_post_needs_the_antiforgery_header_and_the_calls_declare_retry_after(self):
        for path, item in self.api['paths'].items():
            for method, op in item.items():
                if method != 'post':
                    continue
                with self.subTest(path=path):
                    params = [resolve(self.api, p['$ref']) if '$ref' in p else p for p in op['parameters']]
                    self.assertIn(('X-Antiforgery-Token', True), [(p['name'], p.get('required')) for p in params if p['in'] == 'header'])
                    self.assertIn('400', op['responses'])
        unavailable = self.api['components']['responses']['Unavailable']
        self.assertIn('Retry-After', unavailable['headers'])

    def test_every_concrete_problem_is_strict(self):
        comp = self.api['components']['schemas']
        for name, schema in comp.items():
            if name.endswith('Problem'):
                with self.subTest(problem=name):
                    self.assertIs(schema['additionalProperties'], False)
                    self.assertNotIn('allOf', schema)

    def test_a_problem_with_an_extra_field_is_refused(self):
        for example_name, schema in API_EXAMPLES.items():
            if 'problem' in example_name:
                with self.subTest(example=example_name):
                    doc = example(example_name)
                    doc['value'] = '18'
                    self.assertNotEqual(api_errors(self.api, schema, doc), [])
        generic = {'type': 'about:blank', 'title': 'Not found', 'status': 404, 'extra': 1}
        self.assertNotEqual(api_errors(self.api, 'Problem', generic), [])

    def test_a_correction_may_carry_a_condition(self):
        doc = example('api.v1.approve-request.json')
        doc['corrections'][0]['condition'] = 'na czczo'
        self.assertEqual(api_errors(self.api, 'ApproveRequest', doc), [])

    def test_the_review_does_not_carry_page_text(self):
        for name in ('ReviewResponse', 'ReviewResult', 'UnreadPlace'):
            self.assertNotIn('words', self.api['components']['schemas'][name]['properties'])

    def test_a_response_with_an_unknown_field_is_refused(self):
        doc = example('api.v1.review-response.json')
        doc['results'][0]['words'] = ['p1w1']
        self.assertNotEqual(api_errors(self.api, 'ReviewResponse', doc), [])

    def test_a_request_without_row_version_is_refused(self):
        doc = example('api.v1.approve-request.json')
        del doc['rowVersion']
        self.assertNotEqual(api_errors(self.api, 'ApproveRequest', doc), [])

    def test_a_conflict_must_name_the_version_status_and_row_version(self):
        doc = example('api.v1.problem-version-changed.json')
        for field in ('versionStatus', 'rowVersion'):
            with self.subTest(field=field):
                broken = {k: v for k, v in doc.items() if k != field}
                self.assertNotEqual(api_errors(self.api, 'VersionChangedProblem', broken), [])

    def test_a_validation_problem_must_list_its_errors(self):
        doc = example('api.v1.problem-invalid-approval.json')
        doc['errors'] = []
        self.assertNotEqual(api_errors(self.api, 'InvalidApprovalProblem', doc), [])

    def test_the_calls_of_the_first_import(self):
        ops = sorted((m, p) for p, item in self.api['paths'].items() for m in item)
        self.assertEqual(ops, sorted([
            ('get', '/documents/{docId}/versions/{verId}/review'), ('post', '/documents/{docId}/versions/{verId}/approve'),
            ('get', '/me'), ('post', '/consent'), ('get', '/documents'), ('post', '/documents'),
            ('post', '/documents/lookup'), ('get', '/results'), ('get', '/health')]))

    def test_the_session_cookie_and_the_calls_without_a_session(self):
        scheme = self.api['components']['securitySchemes']['session']
        self.assertEqual((scheme['in'], scheme['name']), ('cookie', '__Host-baseline-session'))
        public = sorted(p for p, item in self.api['paths'].items() for op in item.values() if op.get('security') == [])
        self.assertEqual(public, ['/health', '/me'])

    def test_the_import_answers(self):
        post = self.api['paths']['/documents']['post']
        for status in ('200', '202', '400', '401', '403', '409', '413', '422', '429', '503'):
            self.assertIn(status, post['responses'])
        self.assertEqual(list(post['requestBody']['content']), ['application/zip'])
        self.assertIn('Retry-After', self.api['components']['responses']['Unavailable']['headers'])

    def test_the_lookup_is_a_post_and_the_hash_is_in_no_url(self):
        for path, item in self.api['paths'].items():
            for op in item.values():
                for p in op.get('parameters', []):
                    p = resolve(self.api, p['$ref']) if '$ref' in p else p
                    self.assertNotIn('sha', p['name'].lower(), path)
        self.assertEqual(list(self.api['paths']['/documents/lookup']), ['post'])
        good = example('api.v1.lookup-request.json')['originalSha256']
        for value in ('ABC', good.upper(), good[:-1]):
            with self.subTest(hash=value):
                self.assertNotEqual(api_errors(self.api, 'LookupRequest', {'originalSha256': value}), [])
        self.assertNotEqual(api_errors(self.api, 'LookupRequest', {}), [])

    def test_a_document_item_has_a_reason_only_when_failed_and_regions_only_when_blocked(self):
        uploaded, _, blocked, failed = example('api.v1.documents-response.json')['documents']
        self.assertEqual(api_errors(self.api, 'DocumentItem', uploaded), [])
        for broken in ({**uploaded, 'failReason': 'timeout'}, {**uploaded, 'regions': blocked['regions']},
                       {**failed, 'failReason': None}, {**blocked, 'regions': None}, {**blocked, 'regions': []}):
            with self.subTest(broken=broken):
                self.assertNotEqual(api_errors(self.api, 'DocumentItem', broken), [])

    def test_a_blocked_region_carries_no_text(self):
        blocked = example('api.v1.documents-response.json')['documents'][2]
        for field in ('text', 'value'):
            with self.subTest(field=field):
                region = {**blocked['regions'][0], field: '1'}
                self.assertNotEqual(api_errors(self.api, 'DocumentItem', {**blocked, 'regions': [region]}), [])

    def test_at_most_100_blocked_regions(self):
        blocked = example('api.v1.documents-response.json')['documents'][2]
        region = blocked['regions'][0]
        self.assertEqual(api_errors(self.api, 'DocumentItem', {**blocked, 'regions': [region] * 100}), [])
        self.assertNotEqual(api_errors(self.api, 'DocumentItem', {**blocked, 'regions': [region] * 101}), [])

    def test_the_time_of_the_last_change_is_utc(self):
        item = example('api.v1.documents-response.json')['documents'][0]
        for value in ('2026-12-10T08:41:05Z', '2026-12-10T08:41:05+00:00'):
            self.assertEqual(api_errors(self.api, 'DocumentItem', {**item, 'changedAt': value}), [])
        self.assertNotEqual(api_errors(self.api, 'DocumentItem', {**item, 'changedAt': '2026-12-10T09:41:05+01:00'}), [])

    def test_every_503_carries_retry_after(self):
        unavailable = self.api['components']['responses']['Unavailable']
        self.assertIs(unavailable['headers']['Retry-After']['required'], True)
        for path, item in self.api['paths'].items():
            for method, op in item.items():
                with self.subTest(path=path, method=method):
                    self.assertEqual(op['responses']['503'], {'$ref': '#/components/responses/Unavailable'})

    def test_the_import_refuses_other_content_types_and_consent_sets_the_cookie(self):
        self.assertIn('415', self.api['paths']['/documents']['post']['responses'])
        self.assertIn('Set-Cookie', self.api['paths']['/consent']['post']['responses']['200']['headers'])

    def test_me_has_a_token_only_with_a_session(self):
        for broken in ({'signedIn': False, 'consentRequired': False, 'antiforgeryToken': 'x'},
                       {'signedIn': True, 'consentRequired': False, 'antiforgeryToken': None},
                       {'signedIn': False, 'consentRequired': True, 'antiforgeryToken': None}):
            with self.subTest(broken=broken):
                self.assertNotEqual(api_errors(self.api, 'MeResponse', broken), [])

    def test_results_keep_the_printed_offset_and_the_names_of_text_v1(self):
        text = SCHEMAS['text.v1']
        result = text['$defs']['result']['properties']
        listed = self.api['components']['schemas']['ListedResult']['properties']
        for field in ('name', 'value', 'unit', 'flag', 'range', 'collectedHasTime'):
            with self.subTest(field=field):
                self.assertEqual(inline(listed[field], self.api), inline(result[field], text))
        self.assertEqual(inline(listed['collectedAt'], self.api), inline(text['$defs']['instant'], text))
        doc = example('api.v1.results-response.json')
        self.assertEqual(doc['results'][0]['collectedAt'], '2026-04-10T07:25:00+02:00')
        doc['results'][0]['collectedAt'] = None
        self.assertNotEqual(api_errors(self.api, 'ResultsResponse', doc), [])
        doc = example('api.v1.results-response.json')
        del doc['results'][0]['collectedHasTime']
        self.assertNotEqual(api_errors(self.api, 'ResultsResponse', doc), [])

    def test_the_upload_rule_is_a_name_and_not_content(self):
        doc = example('api.v1.problem-invalid-upload.json')
        doc['rule'] = 'page 3 holds Jan Testowy'
        self.assertNotEqual(api_errors(self.api, 'InvalidUploadProblem', doc), [])


if __name__ == '__main__':
    unittest.main()
