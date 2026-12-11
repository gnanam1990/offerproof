/** The result of asking a state machine for its next state. A refused transition is a value, not an exception. */
export type Transition<S extends string> =
  { readonly ok: true; readonly state: S } | { readonly ok: false; readonly from: string; readonly event: string };

type Table<S extends string, E extends string> = { readonly [from in S]: { readonly [event in E]?: S } };

/** Builds a pure `next(state, event)` from a transition table. States absent from a row are refused. */
export function machine<S extends string, E extends string>(table: Table<S, E>) {
  return (from: S, event: E): Transition<S> => {
    // Own properties only: an unknown state or event (say 'toString') is refused, never read off a prototype.
    const row = Object.hasOwn(table, from) ? table[from] : undefined;
    const to = row !== undefined && Object.hasOwn(row, event) ? row[event] : undefined;
    return to === undefined ? { ok: false, from, event } : { ok: true, state: to };
  };
}

/** True when `to` can be reached from `from` by some single event of the machine. */
export function reachable<S extends string, E extends string>(
  next: (from: S, event: E) => Transition<S>,
  events: readonly E[],
  from: S,
  to: S,
): boolean {
  return events.some((event) => {
    const result = next(from, event);
    return result.ok && result.state === to;
  });
}
