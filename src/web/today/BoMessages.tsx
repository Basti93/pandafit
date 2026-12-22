import { Fragment, useState, type ReactNode } from 'react';

/** One thing Bo says. `show` draws it; `more` goes into its bubble. */
export type BoMessage = { key: string; show: (more?: ReactNode) => ReactNode };

/** Bo on Heute: one bubble with the most pressing message, and at its end the way to the others, which open below it. */
export function BoMessages({ messages }: { messages: BoMessage[] }) {
  const [open, setOpen] = useState(false);
  const [first, ...rest] = messages;
  if (!first) return null;
  const more = rest.length > 0 && (
    <button type="button" className="tk-bomore" aria-expanded={open} onClick={() => setOpen(!open)}>
      <span>{open ? 'Weniger anzeigen' : rest.length === 1 ? 'Noch 1 Nachricht' : `Noch ${rest.length} Nachrichten`}</span>
      <span aria-hidden="true">{open ? '⌃' : '⌄'}</span>
    </button>
  );
  return (
    <>
      <Fragment key={first.key}>{first.show(more)}</Fragment>
      {open && rest.map((m) => <Fragment key={m.key}>{m.show()}</Fragment>)}
    </>
  );
}
