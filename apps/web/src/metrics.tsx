import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';

import { getMetrics, type Metrics, type VersionMetrics } from './api.ts';
import { dollars, percent } from './format.ts';

/** Com menos avaliações que isso, um ou dois toques mudam muito a porcentagem. */
const ENOUGH_RATINGS = 30;

const ratedPoints = (v: VersionMetrics) =>
  v.supported + v.partly + v.unsupported;

/** A porcentagem sempre com a contagem ao lado: 3 de 3 não é o mesmo que 92 de 100. */
function Share({ part, of }: { part: number; of: number }) {
  if (of === 0) return <span className="none">None yet</span>;
  return (
    <>
      {percent(part / of)}{' '}
      <small>
        {part} of {of}
      </small>
    </>
  );
}

const ROWS: [string, (v: VersionMetrics) => ReactNode][] = [
  ['Maps made', (v) => v.maps],
  [
    'Points rated',
    (v) => (
      <>
        <Share part={ratedPoints(v)} of={v.points} />
        {ratedPoints(v) < ENOUGH_RATINGS && (
          <small className="few">Too few to compare</small>
        )}
      </>
    ),
  ],
  ['Supported', (v) => <Share part={v.supported} of={ratedPoints(v)} />],
  ['Partly', (v) => <Share part={v.partly} of={ratedPoints(v)} />],
  ['Not supported', (v) => <Share part={v.unsupported} of={ratedPoints(v)} />],
  [
    'Whole maps',
    (v) =>
      v.good + v.mixed + v.poor === 0 ? (
        <span className="none">None yet</span>
      ) : (
        `${v.good} good, ${v.mixed} mixed, ${v.poor} poor`
      ),
  ],
  [
    'False quotes, left out',
    (v) => <Share part={v.dropped} of={v.dropped + v.points} />,
  ],
  ['Points edited', (v) => <Share part={v.edited} of={v.points} />],
  ['Points removed', (v) => <Share part={v.removed} of={v.points} />],
  ['Failed', (v) => <Share part={v.failures} of={v.failures + v.maps} />],
  [
    'Cost per map',
    (v) =>
      v.maps === 0 ? (
        <span className="none">None yet</span>
      ) : (
        dollars(v.mapsCostUsd / v.maps)
      ),
  ],
  ['Cost this month', (v) => spent(v.monthCostUsd)],
];

const spent = (value: number) => (value === 0 ? '$0.00' : dollars(value));

const RATINGS: Record<string, string> = {
  supported: 'Supported',
  partly: 'Partly',
  unsupported: 'Not supported',
  good: 'Good',
  mixed: 'Mixed',
  poor: 'Poor',
};

/** Como cada modelo se sai. A API só responde ao administrador. */
export function MetricsPage() {
  const metrics = useQuery({ queryKey: ['metrics'], queryFn: getMetrics });
  return (
    <div className="library metrics">
      <header>
        <h1>Atlas</h1>
        <Link to="/">Library</Link>
      </header>
      <main>
        <div className="shelf-head">
          <h2>Metrics</h2>
        </div>
        {metrics.isPending ? (
          <p role="status">Adding up the numbers…</p>
        ) : metrics.isError ? (
          <div className="notice">
            <p role="alert">The metrics didn’t load.</p>
            <button onClick={() => void metrics.refetch()}>Try again</button>
          </div>
        ) : (
          <Numbers metrics={metrics.data} />
        )}
      </main>
    </div>
  );
}

function Numbers({ metrics }: { metrics: Metrics }) {
  const { versions, comments, monthCostUsd } = metrics;
  return (
    <>
      <p>
        Spent on AI this month, by everyone:{' '}
        <strong>{spent(monthCostUsd)}</strong>
      </p>
      {versions.length === 0 ? (
        <p className="empty">
          No maps yet. Once someone maps a chapter, each model shows up here.
        </p>
      ) : (
        <>
          {/* Rola sozinha no celular, também pelo teclado. */}
          <div
            className="table-scroll"
            role="region"
            aria-label="How each model performs"
            tabIndex={0}
          >
            <table>
              <thead>
                <tr>
                  <td />
                  {versions.map((v) => (
                    <th key={`${v.model} ${v.promptVersion}`} scope="col">
                      {v.model}
                      <small>Instructions {v.promptVersion}</small>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {ROWS.map(([name, show]) => (
                  <tr key={name}>
                    <th scope="row">{name}</th>
                    {versions.map((v) => (
                      <td key={`${v.model} ${v.promptVersion}`}>{show(v)}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="hint">
            These count everyone’s maps, including replaced and removed ones. If
            a map fails before the price is known, its cost counts as the most
            it could have been.
          </p>
        </>
      )}
      {comments.length > 0 && (
        <section className="comments">
          <h3>Your comments</h3>
          <p className="hint">
            Only your own, newest maps first. Other people’s stay private.
          </p>
          <ul>
            {comments.map((c) => (
              <li key={c.id}>
                <p>{c.comment}</p>
                {c.text && <p className="hint">The AI wrote: {c.text}</p>}
                <p className="hint">
                  {c.about === 'map' ? 'Missing from a map' : 'On a point'}
                  {c.rating && ` rated ${RATINGS[c.rating]}`} · {c.model},
                  instructions {c.promptVersion}
                </p>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
