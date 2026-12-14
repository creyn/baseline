<!-- Adapted from github.com/mattpocock/skills, skills/engineering/tdd/tests.md at commit de544d8daf3a6da0c6e55fee8b0c136bef0b1b8e (MIT, see LICENSE). -->

# Good and bad tests

The examples use our three test stacks: Python `unittest`, Vitest with Testing Library in `web/`, and xUnit in the .NET `*.Tests` projects. The names and data are illustrative and fictional; they are not copied from the code.

## Good tests

**Through the real interface**, not through fakes of our own parts.

```csharp
// GOOD: observable behaviour of the API
[Fact]
public async Task A_missing_asset_is_a_404_not_the_index()
{
    var response = await _client.GetAsync("/assets/app-123.js");
    Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
}
```

```tsx
// GOOD: what the person sees
test('shows the date as printed', async () => {
  render(<ResultsList results={[result({ collectedAt: '2026-03-01T08:15:00+01:00' })]} />);
  expect(await screen.findByText('2026-03-01 08:15')).toBeInTheDocument();
});
```

A good test:

- checks behaviour a caller or the person cares about;
- uses the public interface only;
- survives a refactor of the inside;
- says what, not how;
- has one logical assertion.

## Bad tests

**Coupled to the inside:**

```python
# BAD: checks how, not what
def test_check_calls_the_ink_detector(self):
    with mock.patch('checker.core._ink_regions') as ink:
        core.check(pages)
        ink.assert_called_once()
```

Warning signs:

- fakes of our own collaborators;
- tests of private functions;
- assertions on call counts or order on our own collaborators (counting requests at a boundary, such as HTTP or a queue, is behaviour: "a double click sends one request" is a good test);
- the test breaks on a refactor without a change of behaviour;
- the name says how, not what;
- checking through a side channel instead of the interface.

```python
# BAD: goes around the interface
def test_upload_saves_a_row(self):
    api.upload(zip_bytes)
    self.assertIsNotNone(db.execute('SELECT * FROM Version').fetchone())

# GOOD: checks through the interface
def test_an_upload_is_listed(self):
    created = api.upload(zip_bytes)
    self.assertIn(created['verId'], [d['verId'] for d in api.documents()['documents']])
```

**Tautological:** the expected value restates the implementation.

```python
# BAD: computed the way the code computes it
def test_area(self):
    region = {'w': 0.2, 'h': 0.5}
    self.assertEqual(area(region), region['w'] * region['h'])

# GOOD: an independent literal
def test_area(self):
    self.assertAlmostEqual(area({'w': 0.2, 'h': 0.5}), 0.1)  # never exact equality of floats
```
