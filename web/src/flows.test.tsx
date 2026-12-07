import { fireEvent, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import example from '../../contracts/examples/api.v1.approve-request.json';
import { App } from './App';
import { ApproveRequest } from './api/schemas';
import { reviewResponse } from './fixtures/reviewResponse';
import { t } from './i18n';
import { mock } from './mocks/mockApi';
import { renderWithClient } from './test/renderWithClient';
import {
  approveButton,
  fieldOf,
  first,
  placeButton,
  placeSubject,
  rowChoice,
  third,
  type,
} from './test/reviewScreen';

// Flows through the whole App: the route, the read, the form and the approval, against the mock
// API. They drive the page by roles, labels and texts from the locale file. Most cases of
// tasks 6.2 to 6.8 are already covered end to end by the tests of the screen (see the report of
// the pull request), so this file holds only what they do not: 6.1 against the contract example.
// A slow machine (CI, a small VPS) can need longer than the default 1 s for the first render.
const SLOW = 5000;
const path = `/documents/${reviewResponse.docId}/versions/${reviewResponse.verId}/review`;

describe('flow: open, correct, reject, enter by hand, approve (task 6.1)', () => {
  it('sends the shape of the contract example and shows "approved"', async () => {
    renderWithClient(<App pathname={path} />);
    await screen.findByRole('heading', { name: t('review.title') }, { timeout: SLOW });

    // As in the example: the unit and the date of the third result are corrected, the first
    // result is rejected, and the unread place is entered by hand.
    type(fieldOf(third.name, 'unit'), 'µIU/ml');
    type(fieldOf(third.name, 'collectedAt'), '2026-04-10 07:25');
    fireEvent.click(rowChoice('row.reject', first));
    fireEvent.click(placeButton('place.enter'));
    type(fieldOf(placeSubject, 'name'), 'Witamina D');
    type(fieldOf(placeSubject, 'value'), '32,5');
    type(fieldOf(placeSubject, 'unit'), 'ng/ml');
    type(fieldOf(placeSubject, 'rangeText'), '30 - 100');
    type(fieldOf(placeSubject, 'rangeLow'), '30');
    type(fieldOf(placeSubject, 'rangeHigh'), '100');
    type(fieldOf(placeSubject, 'collectedAt'), '2026-04-10 07:25');
    await waitFor(() => expect(approveButton()).toBeEnabled());

    fireEvent.click(approveButton());
    expect(await screen.findByText(t('approve.done'), {}, { timeout: SLOW })).toBeInTheDocument();

    expect(mock.calls.approve).toBe(1);
    // The strict schema refuses a missing or an extra field.
    const sent = ApproveRequest.parse(mock.approvals[0]?.body);
    const expected = ApproveRequest.parse(example);
    expect(sent.rowVersion).toBe(expected.rowVersion);
    expect(Object.keys(sent).sort()).toEqual(Object.keys(expected).sort());
    expect(sent.corrections).toEqual(expected.corrections);
    expect(sent.rejected).toEqual(expected.rejected);
    expect(sent.entered).toEqual(expected.entered);
    expect(sent.dismissed).toEqual(expected.dismissed);
    // The screen cannot confirm a mapping yet (the dictionary comes later), so it sends none.
    // The example holds one.
    expect(sent.mappings).toEqual([]);
  });
});
