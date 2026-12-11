"""Checks of a manifest that JSON Schema cannot express.

Standard library only. This is the reference for the rules: the contract tests run it on
manifest_cases.json. The API (.NET) implements the same rules, and its tests (task 7.4 of the
change add-first-import) run the same cases. The checker reads a manifest the API already
validated.
"""


# Fractions the browser computes from a scaled page can overshoot the edge by a rounding error
# (0.9500320307495197 + 0.04996796925048047 = 1.0000000000000002). A region reaches beyond the page
# only past this tolerance; the .NET API uses the same value.
EDGE_TOLERANCE = 1e-9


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
            if r['x'] + r['w'] > 1 + EDGE_TOLERANCE or r['y'] + r['h'] > 1 + EDGE_TOLERANCE:
                found.append('manifestInvalid')  # a region reaches beyond the page
    return list(dict.fromkeys(found))
