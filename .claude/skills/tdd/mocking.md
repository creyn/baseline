<!-- Adapted from github.com/mattpocock/skills, skills/engineering/tdd/mocking.md at commit de544d8daf3a6da0c6e55fee8b0c136bef0b1b8e (MIT, see LICENSE). -->

# What to fake

Fake only at **system boundaries**:

- the AI services and other external APIs (the offline evals use fake ones, `evals/extraction`);
- Azure services: Service Bus, Blob Storage, SQL. Prefer an emulator or a container, in an `*.IntegrationTests` project that runs in CI only;
- time and randomness;
- the file system, sometimes.

Do not fake:

- our own classes and modules;
- collaborators inside the service;
- anything we control.

## Interfaces that are easy to fake

At a boundary, shape the interface so that a fake is simple.

**1. Pass the dependency in** instead of creating it inside:

```python
# Easy to fake
def extract(pages, layout, llm):
    return llm.complete(layout.read(pages))

# Hard to fake
def extract(pages):
    client = AzureOpenAI(endpoint=os.environ['AZURE_OPENAI_ENDPOINT'])
    ...
```

**2. One function per operation**, not one generic call with conditions:

```ts
// GOOD: each call has its own fake and shape
const api = {
  me: () => get('/api/me'),
  documents: () => get('/api/documents'),
  lookup: (sha256: string) => post('/api/documents/lookup', { originalSha256: sha256 }),
};

// BAD: the fake needs conditions inside
const api = { call: (path: string, init?: RequestInit) => fetch(path, init) };
```

This gives one shape per fake, no conditions in the test setup, a clear list of the calls a test uses, and types per call.
