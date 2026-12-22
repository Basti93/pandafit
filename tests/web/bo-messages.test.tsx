// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { BoMessages, type BoMessage } from '../../src/web/today/BoMessages';

afterEach(cleanup);
const say = (key: string): BoMessage => ({ key, show: (more) => <div>{key}{more}</div> });

it('shows only the first message and opens the others on a tap', () => {
  render(<BoMessages messages={[say('eins'), say('zwei'), say('drei')]} />);
  expect(screen.getByText('eins')).toBeTruthy();
  expect(screen.queryByText('zwei')).toBeNull();
  const more = screen.getByRole('button', { name: 'Noch 2 Nachrichten' });
  expect(more.getAttribute('aria-expanded')).toBe('false');
  fireEvent.click(more);
  expect(screen.getByText('zwei') && screen.getByText('drei')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Weniger anzeigen' }));
  expect(screen.queryByText('zwei')).toBeNull();
});

it('has no button for a single message, and the next one moves up when the first is answered', () => {
  const view = render(<BoMessages messages={[say('Frage'), say('Tag')]} />);
  expect(screen.queryByText('Tag')).toBeNull();
  view.rerender(<BoMessages messages={[say('Tag')]} />);
  expect(screen.getByText('Tag')).toBeTruthy();
  expect(screen.queryByRole('button')).toBeNull();
});
