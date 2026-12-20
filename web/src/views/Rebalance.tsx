import { Fragment, useEffect, useState } from 'react';
import ReactECharts from 'echarts-for-react';
import { InstrumentLink } from './Instrument';
import { api, cls, colorFor, num, pln } from '../api';
import { Trash2, Wallet } from 'lucide-react';

type Mode = 'full' | 'buy' | 'sell';

export function Rebalance({ onChange }: { onChange: () => void }) {
  const [model, setModel] = useState<any>(null);
  const [tags, setTags] = useState<string[]>([]);
  const [summary, setSummary] = useState<any>(null);
  const [scope, setScope] = useState<string>('');
  const [cash, setCash] = useState<string>('');
  const [mode, setMode] = useState<Mode>('buy');
  const [res, setRes] = useState<any>(null);
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [edit, setEdit] = useState(false);
  // no buy/sell below this amount (PLN); remembered between visits
  const [minTrade, setMinTrade] = useState(() => +(localStorage.getItem('minTrade') ?? 200));
  const [error, setError] = useState('');

  useEffect(() => {
    api('/api/model').then((m) => {
      setModel(m);
      setScope((s) => s || m.models[0]?.scope || '');
    });
    api('/api/summary').then(setSummary);
    api('/api/instruments').then((r) => setTags(r.tags));
  }, []);

  const run = (c = cash, useDraft = edit) => {
    if (!scope) return;
    const draft = useDraft ? deriveTargets(model, scope) : undefined;
    api('/api/rebalance', { json: { scope, cash: parseFloat(String(c).replace(',', '.')) || 0, mode, targets: draft, minTrade } }).then(
      (r) => {
        setError('');
        // first run: default the free cash to what lies on the accounts now (the cash effect then recomputes)
        if (c === '') setCash(String(Math.round(r.currentCash)));
        else setRes(r);
      },
      (e) => setError(e.message),
    );
  };
  // recompute on every change of portfolio, mode or amount (typing is debounced)
  useEffect(() => {
    const t = setTimeout(() => run(), cash === '' ? 0 : 350);
    return () => clearTimeout(t);
  }, [scope, mode, cash, minTrade]);
  // while editing, recompute the whole table and the pie from the unsaved weights
  useEffect(() => {
    if (!edit) return;
    const t = setTimeout(() => run(), 200);
    return () => clearTimeout(t);
  }, [model, edit]);


  if (!model || !summary) return <div className="muted">Ładuję…</div>;
  const m = model.models.find((x: any) => x.scope === scope);
  const nameOf = (id: string) => summary.portfolios.find((p: any) => p.id === id)?.name ?? id;
  const isGroupModel = !!m?.portfolios;
  const effTargets = deriveTargets(model, scope);
  const sumT = isGroupModel
    ? Object.values(m.portfolios).reduce((s: number, w: any) => s + (+w || 0), 0)
    : m
      ? m.targets.reduce((s: number, t: any) => s + (+t.target || 0), 0)
      : 0;
  const setPortfolioWeight = (p: string, w: number) => {
    const next = structuredClone(model);
    next.models.find((x: any) => x.scope === scope).portfolios[p] = w;
    setModel(next);
  };
  const stop = (e: { stopPropagation: () => void }) => e.stopPropagation();
  const setTargets = (fn: (t: any[]) => any[]) => {
    const next = structuredClone(model);
    const mm = next.models.find((x: any) => x.scope === scope);
    mm.targets = fn(mm.targets);
    setModel(next);
  };
  // a row may show a tag with value but no target yet: editing it adds the target
  const patch = (tag: string, p: object) =>
    setTargets((ts) => (ts.some((x) => x.tag === tag) ? ts.map((x) => (x.tag === tag ? { ...x, ...p } : x)) : [...ts, { tag, target: 0, ...p }]));
  const setTarget = (tag: string, target: number) => patch(tag, { target });
  const addTarget = (tag: string) => tag && setTargets((ts) => [...ts, { tag, target: 0 }]);
  const removeTarget = (tag: string) => setTargets((ts) => ts.filter((x) => x.tag !== tag));
  const cashTag = res?.cashTag ?? 'Gotówka';
  const freeTags = (current: string) => tags.filter((x) => x !== cashTag && (x === current || !m.targets.some((o: any) => o.tag === x) && !res?.rows.some((r: any) => r.tag === x)));
  // while editing, target/band/status come straight from the draft (instant); amounts follow from the API a moment later
  const rows: any[] = (res?.rows ?? []).map((r: any) => {
    if (!edit) return r;
    const t = effTargets.find((x: any) => x.tag === r.tag);
    const target = +(t?.target ?? 0);
    const band = t?.band != null ? +t.band : autoBand(target);
    return { ...r, target, band, status: r.actualPct < target - band ? 'below' : r.actualPct > target + band ? 'above' : 'within' };
  });
  const scale = Math.max(10, ...rows.map((r) => Math.max(r.actualPct, r.target + r.band))) * 1.08;

  const saveModel = async () => {
    if (Math.abs(sumT - 100) > 0.01) return setError(`${isGroupModel ? 'Wagi portfeli' : 'Wagi'} sumują się do ${num(sumT)}%, a powinny do 100%`);
    await api('/api/model', { method: 'PUT', json: model });
    setEdit(false);
    run();
    onChange();
  };

  return (
    <div>
      <div className="card">
        <div className="row" style={{ gap: 18 }}>
          <span>Portfel wzorcowy dla</span>
          <div className="seg">
            {model.models.map((x: any) => (
              <button key={x.scope} className={scope === x.scope ? 'active' : ''} onClick={() => setScope(x.scope)}>
                {nameOf(x.scope)}
              </button>
            ))}
          </div>
        </div>
        {res && (
          <div className="cash-overview">
            <div className="cash-box">
              <div className="cash-box-title">Gotówka na kontach</div>
              <ul>
                {res.cashByAccount
                  .filter((c: any) => Math.abs(c.amount) >= 0.005 || res.cashAccounts?.includes(c.account))
                  .map((c: any) => (
                    <li key={c.portfolio + c.account + c.currency}>
                      <span className="cash-acc">
                        <Wallet size={14} aria-hidden /> {c.account}
                        {summary.portfolios.some((p: any) => p.id === scope && p.isGroup) && <span className="muted"> · {nameOf(c.portfolio)}</span>}
                      </span>
                      <span className="cash-amt">
                        {c.currency !== 'PLN' && (
                          <span className="muted">
                            {num(c.amount)} {c.currency} ={' '}
                          </span>
                        )}
                        {pln(c.value)}
                      </span>
                    </li>
                  ))}
                <li className="cash-total">
                  <span>Razem</span>
                  <span>
                    <b>{pln(res.currentCash)}</b>
                    {Math.abs((parseFloat(String(cash).replace(',', '.')) || 0) - res.currentCash) >= 1 && (
                      <button className="link-btn" style={{ marginLeft: 8 }} onClick={() => setCash(String(Math.round(res.currentCash)))}>
                        wstaw do pola
                      </button>
                    )}
                  </span>
                </li>
              </ul>
            </div>
            <div className="cash-box">
              <div className="cash-box-title">Portfel</div>
              <ul>
                <li>
                  <span>Aktywa bez gotówki</span>
                  <span>{pln(res.base)}</span>
                </li>
                <li>
                  <span>Gotówka</span>
                  <span>{pln(res.currentCash)}</span>
                </li>
                <li className="cash-total">
                  <span>Razem</span>
                  <b>{pln(res.base + res.currentCash)}</b>
                </li>
              </ul>
            </div>
          </div>
        )}
      </div>
      {error && <div className="error">{error}</div>}
      {res && (
        <WeightsPie
          rows={rows}
          cashLabel={cashTag}
          top={
            isGroupModel && (
              <div className="pw-stack-wrap" title="Cel każdego tagu = suma (waga portfela × waga tagu w tym portfelu)">
                <div className="pw-stack">
                  {Object.entries(m.portfolios).map(([p, w]: [string, any], i) => (
                    <span key={p} style={{ width: `${(+w / (sumT || 1)) * 100}%`, background: PORTFOLIO_COLORS[i % PORTFOLIO_COLORS.length] }} title={`${nameOf(p)} ${num(+w, 1)}%`}>
                      {+w / (sumT || 1) > 0.12 && `${nameOf(p)} ${num(+w, 1)}%`}
                    </span>
                  ))}
                </div>
                <div className="pw-legend">
                  {Object.entries(m.portfolios).map(([p, w]: [string, any], i) => (
                    <span key={p} className="pw-item">
                      <i className="dot" style={{ background: PORTFOLIO_COLORS[i % PORTFOLIO_COLORS.length] }} />
                      <b>{nameOf(p)}</b>
                      {edit ? <Stepper value={+w || 0} onChange={(v) => setPortfolioWeight(p, v)} /> : <span>{num(+w, 1)}%</span>}
                      <button className="link-btn" onClick={() => setScope(p)}>
                        wagi tagów →
                      </button>
                    </span>
                  ))}
                  {edit && (
                    <span className={'sum-pill ' + (Math.abs(sumT - 100) > 0.01 ? 'bad' : 'ok')}>Suma {num(sumT, 1)}%</span>
                  )}
                </div>
              </div>
            )
          }
        />
      )}
      {res && m && (
        <div className="card">
          <div className="row" style={{ justifyContent: 'space-between', marginBottom: 6 }}>
            <h3 style={{ margin: 0 }}>{edit ? (isGroupModel ? 'Edycja wag portfeli' : 'Edycja wag docelowych') : 'Tagi i wagi docelowe'}</h3>
            <div className="seg" title="Jak wydać lub uzbierać kwotę z pola u góry">
              {(
                [
                  ['buy', 'Tylko zakup', 'Kupuje to, czego brakuje najbardziej, aż wyda podaną kwotę'],
                  ['sell', 'Tylko sprzedaż', 'Sprzedaje z najbardziej przeważonych tagów, aż uzbiera podaną kwotę'],
                  ['full', 'Pełny rebalancing', 'Każdy tag dochodzi dokładnie do wagi docelowej (kupno i sprzedaż)'],
                ] as const
              ).map(([k, l, hint]) => (
                <button key={k} className={mode === k ? 'active' : ''} title={hint} onClick={() => setMode(k)}>
                  {l}
                </button>
              ))}
            </div>
            {!edit ? (
              <button onClick={() => setEdit(true)}>{isGroupModel ? 'Edytuj wagi portfeli' : 'Edytuj wagi'}</button>
            ) : (
              <div className="row">
                <span className={'sum-pill ' + (Math.abs(sumT - 100) > 0.01 ? 'bad' : 'ok')}>
                  Suma {num(sumT, 1)}%{Math.abs(sumT - 100) > 0.01 ? ` (${sumT > 100 ? 'o ' + num(sumT - 100, 1) + ' za dużo' : 'brakuje ' + num(100 - sumT, 1)})` : ' ✓'}
                </span>
                <button
                  onClick={() =>
                    api('/api/model').then((x) => {
                      setModel(x);
                      setEdit(false);
                      setError('');
                      run(cash, false);
                    })
                  }
                >
                  Anuluj
                </button>
                <button className="primary" onClick={saveModel}>
                  Zapisz
                </button>
              </div>
            )}
          </div>
          <label className="row cash-input">
            {mode === 'sell' ? 'Kwota do wypłaty' : 'Wolna gotówka do zainwestowania'}
            <input style={{ width: 130 }} value={cash} onChange={(e) => setCash(e.target.value)} /> zł
          </label>
          <div className="min-trade">
            <span>Pomijaj transakcje poniżej</span>
            <input
              type="range"
              className="slider"
              min={0}
              max={2000}
              step={50}
              value={minTrade}
              style={{ ['--c' as any]: '#2563eb', ['--p' as any]: `${(minTrade / 2000) * 100}%`, width: 180 }}
              onChange={(e) => {
                setMinTrade(+e.target.value);
                localStorage.setItem('minTrade', e.target.value);
              }}
            />
            <b>{minTrade ? pln(minTrade) : 'bez progu'}</b>
          </div>
          {edit && (
            <p className="muted" style={{ marginTop: 0, fontSize: 13 }}>
              Zmiany od razu przeliczają tabelę i wykres, ale zapisują się dopiero po „Zapisz”. Margines 5/25: tag wychodzi z zakresu, gdy odjedzie od celu o 5 pp albo o 25% swojej wagi – co nastąpi wcześniej. Kliknij margines, żeby wpisać własny.
            </p>
          )}
          <div style={{ overflowX: 'auto' }}>
          <table className={edit ? 'editing' : ''}>
            <thead>
              <tr>
                <th>Tag</th>
                {!edit && <th className="r">Wartość</th>}
                <th className="r">Udział</th>
                <th title="Zielone pole = dozwolony zakres, kreska = cel, kropka = teraz (czerwona obwódka = poza zakresem)">Odchylenie</th>
                <th className="r">Cel</th>
                <th className="r">Kup / sprzedaj</th>
                {!edit && <th className="r">Udział po</th>}
              </tr>
            </thead>
            <tbody>
              {rows.map((r: any, k: number) => {
                const pos = res.positionsByTag[r.tag] ?? [];
                const t = m.targets.find((x: any) => x.tag === r.tag);
                const rawTarget = r.target;
                const color = colorFor(r.tag, k);
                return (
                  <Fragment key={r.tag}>
                    <tr className="click" onClick={() => setOpen((o) => ({ ...o, [r.tag]: !o[r.tag] }))}>
                      <td style={{ whiteSpace: edit ? 'nowrap' : 'normal' }}>
                        {edit && !isGroupModel ? (
                          <div className="tag-pick" onClick={stop}>
                            <span className="dot" style={{ background: color }} />
                            <select value={r.tag} onChange={(e) => (t ? patch(r.tag, { tag: e.target.value }) : addTarget(e.target.value))}>
                              {freeTags(r.tag).map((x) => (
                                <option key={x} value={x}>
                                  {x}
                                </option>
                              ))}
                            </select>
                            {t && (
                              <button className="icon-btn" title="Usuń z portfela wzorcowego" onClick={() => removeTarget(r.tag)}>
                                <Trash2 size={15} />
                              </button>
                            )}
                          </div>
                        ) : (
                          <>
                            <span className="muted">{open[r.tag] ? '▾' : '▸'}</span> <span className="dot" style={{ background: color }} />
                            {r.tag} <span className="muted">({pos.length})</span>
                          </>
                        )}
                      </td>
                      {!edit && <td className="r">{pln(r.actual)}</td>}
                      <td className="r">
                        <span className={'pill ' + r.status} title={r.status === 'below' ? 'poniżej zakresu' : r.status === 'above' ? 'powyżej zakresu' : 'w zakresie'}>
                          {num(r.actualPct, 1)}%
                        </span>
                      </td>
                      <td style={{ width: edit ? '18%' : '24%', minWidth: edit ? 90 : 180 }}>
                        <BandBar target={rawTarget} band={r.band} now={r.actualPct} scale={scale} color={color} />
                      </td>
                      <td className="r" onClick={edit ? stop : undefined}>
                        {edit && !isGroupModel ? (
                          <div className="cel-edit">
                            <div className="weight-input">
                              {[-5, -1, -0.5].map((d) => (
                                <button key={d} className="step-btn" disabled={rawTarget <= 0} onClick={() => setTarget(r.tag, Math.max(0, Math.round((rawTarget + d) * 10) / 10))}>
                                  {String(d).replace('.', ',')}
                                </button>
                              ))}
                              <input type="number" step="0.5" min={0} value={t?.target ?? 0} onChange={(e) => setTarget(r.tag, +e.target.value)} />
                              {[0.5, 1, 5].map((d) => (
                                <button key={d} className="step-btn" onClick={() => setTarget(r.tag, Math.min(100, Math.round((rawTarget + d) * 10) / 10))}>
                                  +{String(d).replace('.', ',')}
                                </button>
                              ))}
                            </div>
                            <div className="band-input">
                              {t?.band == null ? (
                                <button className="chip-auto" title="Kliknij, żeby wpisać własny margines" onClick={() => patch(r.tag, { band: r.band })}>
                                  margines ± {num(r.band, 2)} · 5/25
                                </button>
                              ) : (
                                <>
                                  margines ±<input type="number" step="0.25" min={0} value={t.band} onChange={(e) => patch(r.tag, { band: +e.target.value })} /> pp
                                  <button className="link-btn" title="Wróć do reguły 5/25" onClick={() => patch(r.tag, { band: undefined })}>
                                    5/25
                                  </button>
                                </>
                              )}
                            </div>
                          </div>
                        ) : (
                          <>
                            {num(r.target, 1)}% <span className="muted">± {num(r.band, 1)}</span>
                          </>
                        )}
                      </td>
                      <td className={'r ' + cls(r.delta)} style={{ fontWeight: 600 }}>
                        {Math.abs(r.delta) < 1 ? '–' : (r.delta > 0 ? 'kup ' : 'sprzedaj ') + pln(Math.abs(r.delta))}
                      </td>
                      {!edit && <td className="r">{num(r.afterPct, 1)}%</td>}
                    </tr>
                    {open[r.tag] &&
                      !edit &&
                      pos
                        .sort((a: any, b: any) => b.value - a.value)
                        .map((p: any) => (
                          <tr className="sub" key={r.tag + p.portfolio + p.account + p.ticker}>
                            <td style={{ paddingLeft: 34 }}>
                              <InstrumentLink portfolio={p.portfolio} ticker={p.ticker}>
                                {p.name}
                              </InstrumentLink>{' '}
                              <span className="muted">· {p.account}</span>
                            </td>
                            <td className="r">{pln(p.value)}</td>
                            <td className="r muted">{num((p.value / (r.actual || 1)) * 100, 0)}% tagu</td>
                            <td colSpan={2} />
                            <td
                              className="r muted"
                              title={`Gdyby całą kwotę tagu (${pln(Math.abs(r.delta))}) ${r.delta > 0 ? 'kupić' : 'sprzedać'} w tym walorze`}
                            >
                              {Math.abs(r.delta) >= 1 && p.price && p.quantity > 0
                                ? p.ticker.startsWith('OSP_')
                                  ? `≈ ${num(Math.floor(Math.abs(r.delta) / 100), 0)} szt.`
                                  : `≈ ${num(Math.abs(r.delta) / (p.value / p.quantity), Math.abs(r.delta) / (p.value / p.quantity) < 10 ? 2 : 0)} szt.`
                                : ''}
                            </td>
                            <td />
                          </tr>
                        ))}
                    {open[r.tag] && !edit && pos.length === 0 && (
                      <tr className="sub" key={r.tag + '_empty'}>
                        <td colSpan={7} style={{ paddingLeft: 34 }} className="muted">
                          Brak walorów z tym tagiem.
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
          </div>
          {edit && !isGroupModel && (
            <button style={{ marginTop: 10 }} disabled={!freeTags('').length} onClick={() => addTarget(freeTags('')[0])}>
              + Dodaj tag
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/** Tag targets of a model; for a group with portfolio weights: Σ weight × member target (same as the engine). */
function deriveTargets(model: any, scope: string): any[] {
  const m = model?.models.find((x: any) => x.scope === scope);
  if (!m?.portfolios) return m?.targets ?? [];
  const acc = new Map<string, number>();
  for (const [p, w] of Object.entries(m.portfolios))
    for (const t of model.models.find((x: any) => x.scope === p)?.targets ?? []) acc.set(t.tag, (acc.get(t.tag) ?? 0) + ((+(w as number) || 0) * (+t.target || 0)) / 100);
  return [...acc].map(([tag, target]) => ({ tag, target: Math.round(target * 100) / 100 }));
}

const PORTFOLIO_COLORS = ['#334155', '#f59e0b', '#0891b2', '#db2777'];

/** −5 −1 −0,5 [value] +0,5 +1 +5 */
function Stepper({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  const step = (d: number) => onChange(Math.min(100, Math.max(0, Math.round((value + d) * 10) / 10)));
  return (
    <div className="weight-input">
      {[-5, -1, -0.5].map((d) => (
        <button key={d} className="step-btn" disabled={value <= 0} onClick={() => step(d)}>
          {String(d).replace('.', ',')}
        </button>
      ))}
      <input type="number" step="0.5" min={0} value={value} onChange={(e) => onChange(+e.target.value)} />
      {[0.5, 1, 5].map((d) => (
        <button key={d} className="step-btn" onClick={() => step(d)}>
          +{String(d).replace('.', ',')}
        </button>
      ))}
    </div>
  );
}

/** Rule 5/25 (same as the engine): min(5 pp, 25% of the target). */
const autoBand = (target: number) => Math.round(Math.min(5, 0.25 * target) * 100) / 100;

/** Two rings: outer = target weights from the model portfolio, inner = current weights. */
function WeightsPie({ rows, compact, extra, top, cashLabel = 'Gotówka' }: { rows: any[]; compact?: boolean; extra?: React.ReactNode; top?: React.ReactNode; cashLabel?: string }) {
  const items = rows.map((r: any, k: number) => ({ ...r, color: colorFor(r.tag, k) }));
  // current shares are % of assets + free cash, so the rest of the inner pie is uninvested cash
  const cashPct = Math.max(0, 100 - items.reduce((s: number, r: any) => s + r.actualPct, 0));
  const tip = (p: any) => {
    if (p.seriesName === 'Teraz' && p.name === cashLabel) return `<b>${cashLabel}</b><br/>Teraz: ${num(cashPct, 1)}% (wolna gotówka do zainwestowania)`;
    const r = items.find((x) => x.tag === p.name);
    if (!r) return '';
    const diff = r.actualPct - r.target;
    return `<b>${r.tag}</b><br/>Cel: ${num(r.target, 1)}% (± ${num(r.band, 1)} pp)<br/>Teraz: ${num(r.actualPct, 1)}% <span style="color:${Math.abs(diff) > r.band ? '#dc2626' : '#059669'}">(${diff >= 0 ? '+' : ''}${num(diff, 1)} pp)</span>`;
  };
  const option = {
    animationDurationUpdate: 250,
    tooltip: { trigger: 'item', formatter: tip },
    series: [
      {
        name: 'Cel',
        type: 'pie',
        radius: ['62%', '80%'],
        center: ['50%', '52%'],
        itemStyle: { borderColor: '#fff', borderWidth: 2 },
        label: { show: true, position: 'outside', formatter: (p: any) => `${p.name}\n${num(p.value, 0)}%`, fontSize: 11, color: '#4b5563' },
        labelLine: { length: 8, length2: 8 },
        data: items.filter((r) => r.target > 0).map((r) => ({ name: r.tag, value: r.target, itemStyle: { color: r.color } })),
      },
      {
        name: 'Teraz',
        type: 'pie',
        radius: ['0%', '50%'],
        center: ['50%', '52%'],
        itemStyle: { borderColor: '#fff', borderWidth: 2 },
        label: { show: true, position: 'inside', formatter: (p: any) => (p.percent >= 5 ? `${num(p.value, 0)}%` : ''), fontSize: 11, color: '#fff', fontWeight: 600 },
        data: [
          ...items.filter((r) => r.actualPct > 0.05).map((r) => ({ name: r.tag, value: +r.actualPct.toFixed(2), itemStyle: { color: r.color, opacity: 0.85 } })),
          ...(cashPct > 0.05 ? [{ name: cashLabel, value: +cashPct.toFixed(2), itemStyle: { color: colorFor('Gotówka'), opacity: 0.85 } }] : []),
        ],
      },
    ],
  };
  return (
    <div className={compact ? 'pie-side' : 'card'}>
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <h3 style={{ margin: 0 }}>{compact ? 'Podgląd' : 'Wagi: cel i teraz'}</h3>
        {extra}
      </div>
      {top}
      <div style={{ position: 'relative' }}>
        <ReactECharts option={option} style={{ height: compact ? 320 : 340 }} />
        <RingCallouts height={compact ? 320 : 340} />
      </div>
    </div>
  );
}

/** "Cel" / "Teraz" callouts drawn like the tag labels (line + text), pointing at the outer ring and the inner pie. */
function RingCallouts({ height }: { height: number }) {
  const R = height / 2; // echarts radius base = min(w, h) / 2
  const cy = height * 0.52;
  const at = (deg: number, r: number) => [Math.cos((deg * Math.PI) / 180) * r, cy + Math.sin((deg * Math.PI) / 180) * r];
  const [rx, ry] = at(-25, R * 0.71); // middle of the target ring, right side
  const [ix, iy] = at(35, R * 0.3); // inside the "now" pie, lower right
  const tx = R * 1.5;
  const line = (x: number, y: number, ty: number) => `${x},${y} ${tx - 34},${ty} ${tx - 6},${ty}`;
  return (
    <div style={{ position: 'absolute', left: '50%', top: 0, width: 0, height, pointerEvents: 'none' }}>
      <svg width={R * 4} height={height} style={{ position: 'absolute', left: -R * 2, overflow: 'visible' }} aria-hidden>
        <g transform={`translate(${R * 2},0)`} fill="none" stroke="#374151" strokeWidth={1}>
          <polyline points={line(rx, ry, 40)} />
          <circle cx={rx} cy={ry} r={2.5} fill="#374151" />
          <polyline points={line(ix, iy, height - 14)} />
          <circle cx={ix} cy={iy} r={2.5} fill="#fff" />
        </g>
        <g transform={`translate(${R * 2},0)`} fontSize={12} fontWeight={600} fill="#111827">
          <text x={tx - 2} y={44}>Portfel wzorcowy</text>
          <text x={tx - 2} y={height - 10}>Obecna struktura portfela</text>
        </g>
      </svg>
    </div>
  );
}

/** Deviation bar: green = allowed range, coloured tick = target, dot = now (red ring when outside the range). One scale for all rows. */
function BandBar({ target, band, now, scale, color }: { target: number; band: number; now: number; scale: number; color: string }) {
  const lo = Math.max(0, target - band);
  const out = now < target - band || now > target + band;
  const at = (v: number) => `${(Math.min(v, scale) / scale) * 100}%`;
  return (
    <div className="band-bar" title={`cel ${num(target, 1)}%, zakres ${num(lo, 1)}–${num(target + band, 1)}%, teraz ${num(now, 1)}%`}>
      <span className="range" style={{ left: at(lo), width: `${((target + band - lo) / scale) * 100}%` }} />
      <span className="fill" style={{ width: at(now), background: color }} />
      <i className="tick" style={{ left: at(target), background: color }} />
      <b className={'now' + (out ? ' out' : '')} style={{ left: at(now), background: color }} />
    </div>
  );
}
