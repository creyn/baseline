"""Checks of a manifest that JSON Schema cannot express.

Standard library only. This is the reference for the rules: the contract tests run it on
manifest_cases.json. The API (.NET) implements the same rules, and its tests (task 7.4 of the
change add-first-import) run the same cases. The checker reads a manifest the API already
validated.
"""


def problems(manifest):
    """The UploadRule codes (openapi UploadRule) for a manifest that already passed manifest.v1.schema.json.

    Each code once, in the order found. No text and no value: a code is all a 422 may carry.
    """
    found = []
    order, kept = manifest['order'], manifest['keptRegions']
    if len(kept) != len(order):
        found.append('manifestInvalid')  # not one list of regions per page in order
    for regions in kept:
        for r in regions:
            if r['x'] + r['w'] > 1 or r['y'] + r['h'] > 1:
                found.append('manifestInvalid')  # a region reaches beyond the page
    return list(dict.fromkeys(found))
