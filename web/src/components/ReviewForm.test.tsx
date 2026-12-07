import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { t } from '../i18n';
import { mock } from '../mocks/mockApi';
import {
  approveButton,
  fieldOf,
  first,
  makeApprovable,
  placeButton,
  placeSubject,
  renderLoadedScreen,
  rowChoice,
  second,
  third,
  type,
} from '../test/reviewScreen';

// The correction form of the review screen: what each field accepts, and when the approve button
// is on. The form runs against the mock API like the screen does.

describe('a value', () => {
  it.each(['12,5', '12.5', '< 0,5', '> 100', 'nie wykryto', '+++'])('accepts %j', async (text) => {
    await renderLoadedScreen();
    await makeApprovable();

    type(fieldOf(first.name, 'value'), text);
    await waitFor(() => expect(approveButton()).toBeEnabled());
    expect(screen.queryByText(t('form.invalidValue'))).not.toBeInTheDocument();
  });

  it('refuses digits mixed with other text: a message next to the field, and the button is off', async () => {
    await renderLoadedScreen();
    await makeApprovable();

    type(fieldOf(first.name, 'value'), '12,5,3');
    expect(await screen.findByText(t('form.invalidValue'))).toBeInTheDocument();
    expect(fieldOf(first.name, 'value')).toBeInvalid();
    expect(approveButton()).toBeDisabled();
  });

  it('refuses an empty value, and a value that is fixed turns the button on again', async () => {
    await renderLoadedScreen();
    await makeApprovable();

    type(fieldOf(first.name, 'value'), '');
    await waitFor(() => expect(approveButton()).toBeDisabled());

    type(fieldOf(first.name, 'value'), '19');
    await waitFor(() => expect(approveButton()).toBeEnabled());
    expect(screen.queryByText(t('form.invalidValue'))).not.toBeInTheDocument();
  });

  it('a rejected row is not checked: rejecting it clears its error and turns the button on', async () => {
    await renderLoadedScreen();
    await makeApprovable();
    type(fieldOf(first.name, 'value'), '12,5,3');
    await waitFor(() => expect(approveButton()).toBeDisabled());

    fireEvent.click(rowChoice('row.reject', first));
    await waitFor(() => expect(approveButton()).toBeEnabled());
    expect(screen.queryByText(t('form.invalidValue'))).not.toBeInTheDocument();
  });
});

describe('a unit, a range and a date', () => {
  it('a unit may be cleared, but not be only spaces', async () => {
    await renderLoadedScreen();
    await makeApprovable();

    type(fieldOf(first.name, 'unit'), '');
    await waitFor(() => expect(approveButton()).toBeEnabled());

    type(fieldOf(first.name, 'unit'), '   ');
    expect(await screen.findByText(t('form.invalidUnit'))).toBeInTheDocument();
    expect(approveButton()).toBeDisabled();
  });

  it('a range limit must be a number', async () => {
    await renderLoadedScreen();
    await makeApprovable();

    type(fieldOf(first.name, 'rangeLow'), 'abc');
    expect(await screen.findByText(t('form.invalidRange'))).toBeInTheDocument();
    expect(approveButton()).toBeDisabled();

    type(fieldOf(first.name, 'rangeLow'), '31,5');
    await waitFor(() => expect(approveButton()).toBeEnabled());
  });

  it('a result without a date asks for one, and the button is off until it is given', async () => {
    await renderLoadedScreen();
    fireEvent.click(placeButton('place.dismiss'));

    // Only the third result lacks a date.
    expect(screen.getAllByText(t('form.dateNeeded'))).toHaveLength(1);
    expect(approveButton()).toBeDisabled();

    type(fieldOf(third.name, 'collectedAt'), '2026-04-10');
    await waitFor(() => expect(approveButton()).toBeEnabled());
    expect(screen.queryByText(t('form.dateNeeded'))).not.toBeInTheDocument();
  });

  it('rejecting the row without a date is another way to turn the button on', async () => {
    await renderLoadedScreen();
    fireEvent.click(placeButton('place.dismiss'));

    fireEvent.click(rowChoice('row.reject', third));
    await waitFor(() => expect(approveButton()).toBeEnabled());
    expect(screen.queryByText(t('form.dateNeeded'))).not.toBeInTheDocument();
  });

  it('text that is not a date is refused with a message', async () => {
    await renderLoadedScreen();
    await makeApprovable();

    type(fieldOf(first.name, 'collectedAt'), '10/04/2026');
    expect(await screen.findByText(t('form.invalidDate'))).toBeInTheDocument();
    expect(approveButton()).toBeDisabled();
  });

  it('a date can be typed with the day first, with or without a time', async () => {
    await renderLoadedScreen();
    await makeApprovable();

    type(fieldOf(first.name, 'collectedAt'), '11.04.2026');
    await waitFor(() => expect(approveButton()).toBeEnabled());
    type(fieldOf(first.name, 'collectedAt'), '11.04.2026 08:15');
    await waitFor(() => expect(approveButton()).toBeEnabled());
    expect(screen.queryByText(t('form.invalidDate'))).not.toBeInTheDocument();
  });

  it('the format of the date is on the screen before typing, and linked to the field', async () => {
    await renderLoadedScreen();
    // One hint, under the header of the date column.
    expect(screen.getAllByText(t('form.dateHint'))).toHaveLength(1);
    expect(fieldOf(third.name, 'collectedAt')).toHaveAccessibleDescription(t('form.dateHint'));
  });

  it('an error of the date is read together with the hint', async () => {
    await renderLoadedScreen();
    type(fieldOf(first.name, 'collectedAt'), 'soon');
    await screen.findByText(t('form.invalidDate'));
    expect(fieldOf(first.name, 'collectedAt')).toHaveAccessibleDescription(
      `${t('form.dateHint')} ${t('form.invalidDate')}`,
    );
  });
});

describe('only what the user changed is checked', () => {
  // A titre is not a number, but it is what the laboratory printed.
  it('a value that was extracted as it is does not block the approval', async () => {
    mock.review.results[0]!.value = '1:160';
    await renderLoadedScreen();
    await makeApprovable();
    expect(fieldOf(first.name, 'value')).toHaveValue('1:160');
    expect(screen.queryByText(t('form.invalidValue'))).not.toBeInTheDocument();
  });

  it('changing that value to another titre is refused', async () => {
    mock.review.results[0]!.value = '1:160';
    await renderLoadedScreen();
    await makeApprovable();

    type(fieldOf(first.name, 'value'), '1:320');
    expect(await screen.findByText(t('form.invalidValue'))).toBeInTheDocument();
    expect(approveButton()).toBeDisabled();

    // Back to what was extracted: nothing is changed, so nothing is checked.
    type(fieldOf(first.name, 'value'), '1:160');
    await waitFor(() => expect(approveButton()).toBeEnabled());
  });

  it('the range is one field: a change in one of its texts checks all three', async () => {
    mock.review.results[0]!.range.low = 'abc';
    await renderLoadedScreen();
    await makeApprovable();
    expect(screen.queryByText(t('form.invalidRange'))).not.toBeInTheDocument();

    type(fieldOf(first.name, 'rangeText'), '30 - 500');
    expect(await screen.findByText(t('form.invalidRange'))).toBeInTheDocument();
    expect(fieldOf(first.name, 'rangeText')).toBeValid();
    expect(fieldOf(first.name, 'rangeLow')).toBeInvalid();
    expect(approveButton()).toBeDisabled();
  });

  it('the date is always needed, even when nothing else is changed', async () => {
    await renderLoadedScreen();
    fireEvent.click(placeButton('place.dismiss'));
    expect(approveButton()).toBeDisabled();
  });
});

describe('unread places', () => {
  it('an open place blocks the approval and the screen says how many are open', async () => {
    await renderLoadedScreen();
    type(fieldOf(third.name, 'collectedAt'), '2026-04-10');

    expect(screen.getByText(t('place.openCount', { count: 1 }))).toBeInTheDocument();
    expect(approveButton()).toBeDisabled();
  });

  it('a dismissed place no longer blocks, and can be reopened', async () => {
    await renderLoadedScreen();
    await makeApprovable();
    expect(screen.queryByText(t('place.openCount', { count: 1 }))).not.toBeInTheDocument();
    expect(screen.getByText(t('place.dismissed'))).toBeInTheDocument();

    fireEvent.click(placeButton('place.reopen'));
    expect(screen.getByText(t('place.openCount', { count: 1 }))).toBeInTheDocument();
    await waitFor(() => expect(approveButton()).toBeDisabled());
  });

  it('a place that is entered needs its name, value and date, and shows no text of the model', async () => {
    await renderLoadedScreen();
    type(fieldOf(third.name, 'collectedAt'), '2026-04-10');

    fireEvent.click(placeButton('place.enter'));
    expect(screen.getByText(t('place.entered'))).toBeInTheDocument();
    // Empty fields: a message for each, and the button stays off.
    expect(await screen.findByText(t('form.invalidName'))).toBeInTheDocument();
    expect(screen.getByText(t('form.invalidValue'))).toBeInTheDocument();
    expect(screen.getByText(t('form.invalidDate'))).toBeInTheDocument();
    expect(approveButton()).toBeDisabled();

    type(fieldOf(placeSubject, 'name'), 'Witamina D');
    type(fieldOf(placeSubject, 'value'), '32,5');
    type(fieldOf(placeSubject, 'collectedAt'), '2026-04-10 07:25');
    await waitFor(() => expect(approveButton()).toBeEnabled());
    expect(screen.queryByText(t('form.invalidName'))).not.toBeInTheDocument();
  });
});

describe('the hint of the date format', () => {
  it('is read with the date of a row and with the date of an entered place', async () => {
    await renderLoadedScreen();
    fireEvent.click(placeButton('place.enter'));

    const hint = screen.getByText(t('form.dateHint'));
    expect(hint.id).not.toBe('');
    for (const subject of [first.name, placeSubject]) {
      expect(fieldOf(subject, 'collectedAt').getAttribute('aria-describedby')).toContain(hint.id);
    }
  });
});

describe('at least one accepted result', () => {
  async function rejectAll() {
    for (const result of [first, second, third]) fireEvent.click(rowChoice('row.reject', result));
    fireEvent.click(placeButton('place.dismiss'));
  }

  it('says there is nothing to approve when every row is rejected (delete and reprocess off)', async () => {
    await renderLoadedScreen();
    await rejectAll();

    expect(await screen.findByText(t('approve.nothing'))).toBeInTheDocument();
    expect(approveButton()).toBeDisabled();
    expect(screen.getByRole('button', { name: t('approve.remove') })).toBeDisabled();
    expect(screen.getByRole('button', { name: t('approve.reprocess') })).toBeDisabled();
  });

  it('accepting the only rejected row again turns the button on', async () => {
    await renderLoadedScreen();
    await rejectAll();
    await screen.findByText(t('approve.nothing'));

    fireEvent.click(rowChoice('row.accept', first));
    await waitFor(() => expect(approveButton()).toBeEnabled());
    expect(screen.queryByText(t('approve.nothing'))).not.toBeInTheDocument();
  });

  it('a result entered by hand counts as accepted', async () => {
    await renderLoadedScreen();
    for (const result of [first, second, third]) fireEvent.click(rowChoice('row.reject', result));
    fireEvent.click(placeButton('place.enter'));
    type(fieldOf(placeSubject, 'name'), 'Witamina D');
    type(fieldOf(placeSubject, 'value'), '32');
    type(fieldOf(placeSubject, 'collectedAt'), '2026-04-10');

    await waitFor(() => expect(approveButton()).toBeEnabled());
    expect(screen.queryByText(t('approve.nothing'))).not.toBeInTheDocument();
  });
});

describe('a review that is read again', () => {
  it('keeps the state of each place by its ordinal when the list of places changes', async () => {
    const { client } = await renderLoadedScreen();
    fireEvent.click(placeButton('place.dismiss'));
    expect(screen.getByText(t('place.dismissed'))).toBeInTheDocument();

    // A new place comes first, and the dismissed one (ordinal 0) is now second.
    const [known] = mock.review.unread;
    mock.review.unread = [{ ...known!, ordinal: 1 }, known!];
    mock.changeRowVersion();
    await act(() => client.refetchQueries());

    await waitFor(() => expect(screen.getAllByText(t('place.dismissed'))).toHaveLength(1));
    expect(screen.getAllByText(t('place.open'))).toHaveLength(1);
    expect(screen.getByText(t('place.openCount', { count: 1 }))).toBeInTheDocument();
  });

  it('turns the approve button off while it is read', async () => {
    const { client } = await renderLoadedScreen();
    await makeApprovable();

    mock.setDelay(150);
    const reading = act(() => client.refetchQueries());
    await waitFor(() => expect(approveButton()).toBeDisabled());
    await reading;
    await waitFor(() => expect(approveButton()).toBeEnabled());
  });
});

describe('a later read that failed with a 409', () => {
  it('turns the approve button off and keeps the page and the form', async () => {
    const { client } = await renderLoadedScreen();
    await makeApprovable();
    type(fieldOf(first.name, 'value'), '19');

    mock.setVersionStatus('Superseded');
    await act(() => client.refetchQueries());

    expect(await screen.findByText(t('conflict.superseded'))).toBeInTheDocument();
    expect(approveButton()).toBeDisabled();
    expect(fieldOf(first.name, 'value')).toHaveValue('19');
  });
});
