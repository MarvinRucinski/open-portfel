import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Printer, RefreshCw } from 'lucide-react';
import { api, cls, num, pln } from '../api';

// ─────────────────────────────────────────────────────────────
// PIT-38: podatek liczony z księgi operacji (FIFO + NBP).
// Silnik: src/engine/tax.ts. Teksty i zasady zgodne z pitownik.
// ─────────────────────────────────────────────────────────────

const BUCKET_LABEL: Record<string, string> = {
  securities: 'Papiery wartościowe',
  crypto: 'Kryptowaluty',
  gold: 'Złoto fizyczne',
};

const parseNum = (v: string) => {
  const n = parseFloat(String(v).replace(/\s/g, '').replace(',', '.'));
  return isFinite(n) ? n : NaN;
};

function LossInput({
  value,
  suggested,
  onCommit,
}: {
  value: number;
  suggested: number;
  onCommit: (n: number | null) => void;
}) {
  const [text, setText] = useState(value ? String(value) : '');
  useEffect(() => {
    setText(value ? String(value) : '');
  }, [value]);
  const commit = (raw: string) => {
    if (raw.trim() === '') return onCommit(null);
    const n = parseNum(raw);
    if (!isFinite(n) || n < 0) return;
    onCommit(Math.abs(n - suggested) < 0.005 ? null : n);
  };
  return (
    <span className="loss-cell">
      <input
        className="loss-input"
        inputMode="decimal"
        value={text}
        placeholder={suggested ? String(suggested) : '0'}
        onChange={(e) => setText(e.target.value)}
        onBlur={(e) => commit(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
        }}
      />
      <span className="muted">zł</span>
      {suggested > 0 && <span className="muted loss-hint">sugerowane {num(suggested, 0)}</span>}
    </span>
  );
}

function BucketForm({
  title,
  hint,
  b,
  lossKey,
  onLoss,
}: {
  title: string;
  hint: string;
  b: any;
  lossKey: string;
  onLoss: (key: string, n: number | null) => void;
}) {
  const noTrades = !b.matches?.length;
  return (
    <div className="card pit-form-card">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <h3 style={{ margin: 0 }}>{title}</h3>
        <span className="muted">{b.matches?.length ?? 0} rozliczonych par kupno–sprzedaż</span>
      </div>
      <p className="muted pit-hint">{hint}</p>
      {noTrades ? (
        <div className="muted">Brak sprzedaży w tym roku na tych kontach.</div>
      ) : (
        <table className="pit-form">
          <tbody>
            <tr>
              <td>Przychód (zaokrąglony do zł)</td>
              <td className="r"><b>{pln(b.revenueR, 0)}</b></td>
              <td className="muted pit-raw">dokładnie {num(b.revenuePln)} zł</td>
            </tr>
            <tr>
              <td>Koszty uzyskania przychodu (zaokrąglone)</td>
              <td className="r"><b>{pln(b.costR, 0)}</b></td>
              <td className="muted pit-raw">dokładnie {num(b.costPln)} zł</td>
            </tr>
            <tr className="sep">
              <td>Dochód / strata</td>
              <td className={'r ' + cls(b.incomeR)}>
                <b>{b.incomeR < 0 ? `strata ${pln(-b.incomeR, 0)}` : pln(b.incomeR, 0)}</b>
              </td>
              <td className="muted pit-raw">wynik dokładny {num(b.incomeRaw)} zł</td>
            </tr>
            <tr>
              <td>
                Odliczenie strat z lat ubiegłych
                <div className="muted pit-sub">art. 9 ust. 2: do 50% straty rocznie, maks. 5 lat, nie więcej niż dochód</div>
              </td>
              <td className="r">
                <LossInput value={b.deduction} suggested={b.suggestedDeduction} onCommit={(n) => onLoss(lossKey, n)} />
              </td>
              <td className="muted pit-raw">{b.deductionOverridden ? 'wartość wpisana ręcznie' : 'wyliczone automatycznie'}</td>
            </tr>
            <tr className="sep">
              <td>Podstawa obliczenia podatku</td>
              <td className="r"><b>{pln(b.base, 0)}</b></td>
              <td className="muted pit-raw">art. 63 § 1 – pełne zł</td>
            </tr>
            <tr className="tax-row">
              <td>Podatek (19%)</td>
              <td className="r"><b className={b.tax > 0 ? 'neg' : ''}>{pln(b.tax, 0)}</b></td>
              <td></td>
            </tr>
          </tbody>
        </table>
      )}
      {b.warnings?.length > 0 && (
        <ul className="pit-warn-list">
          {b.warnings.map((w: string, i: number) => (
            <li key={i}><AlertTriangle size={13} /> {w}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function Pit38() {
  const [report, setReport] = useState<any>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [year, setYear] = useState<number | null>(null);
  const [showLots, setShowLots] = useState(false);
  const [newLoss, setNewLoss] = useState({ bucket: 'securities', year: String(new Date().getFullYear() - 1), amount: '' });

  const load = (force = false) => {
    setBusy(true);
    setError('');
    api(`/api/pit38${force ? '?force=1' : ''}`)
      .then(setReport, (e) => setError(e.message))
      .finally(() => setBusy(false));
  };
  useEffect(() => load(false), []);

  const save = async (patch: any) => {
    setBusy(true);
    setError('');
    try {
      const r = await api('/api/pit38/settings', { method: 'PUT', json: patch });
      setReport(r);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const activeYear = useMemo(() => {
    if (!report) return null;
    if (year != null && report.reports[year]) return year;
    const withActivity = report.years.find((y: number) => {
      const r = report.reports[y];
      return r.securities.matches.length || r.crypto.matches.length || r.dividends.rows.length || r.gold.rows.length;
    });
    return withActivity ?? report.years[0];
  }, [report, year]);

  if (error && !report) return <div className="error">{error}</div>;
  if (!report || activeYear == null) return <div className="muted">Liczę PIT-38 z operacji i kursów NBP…</div>;

  const r = report.reports[activeYear];
  const s = report.settings;

  const setLoss = (key: string, n: number | null) => {
    const lossDeduction = { ...(s.lossDeduction ?? {}) };
    if (n == null) delete lossDeduction[key];
    else lossDeduction[key] = n;
    save({ lossDeduction });
  };

  const toggleAccount = (key: string, checked: boolean) => {
    save({ accountIncluded: { ...(s.accountIncluded ?? {}), [key]: checked } });
  };

  const addOpeningLoss = () => {
    const y = parseInt(newLoss.year, 10);
    const amt = parseNum(newLoss.amount);
    if (!y || !isFinite(amt) || amt <= 0) return;
    const lossOpening = {
      securities: { ...(s.lossOpening?.securities ?? {}) },
      crypto: { ...(s.lossOpening?.crypto ?? {}) },
    };
    lossOpening[newLoss.bucket as 'securities' | 'crypto'][String(y)] = amt;
    save({ lossOpening });
    setNewLoss((x) => ({ ...x, amount: '' }));
  };

  const removeOpeningLoss = (bucket: 'securities' | 'crypto', y: string) => {
    const lossOpening = {
      securities: { ...(s.lossOpening?.securities ?? {}) },
      crypto: { ...(s.lossOpening?.crypto ?? {}) },
    };
    delete lossOpening[bucket][y];
    save({ lossOpening });
  };

  const openingEntries = (['securities', 'crypto'] as const).flatMap((b) =>
    Object.entries(s.lossOpening?.[b] ?? {}).map(([y, amt]) => ({ b, y, amt: amt as number })),
  );

  const allMatches = [...r.securities.matches, ...r.crypto.matches].sort((a, b) =>
    b.sellTaxDate.localeCompare(a.sellTaxDate) || a.ticker.localeCompare(b.ticker),
  );

  return (
    <div className="pit">
      {error && <div className="error">{error}</div>}

      {/* ── pasek sterowania ── */}
      <div className="card no-print">
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <div className="seg pit-years">
            {report.years.map((y: number) => (
              <button key={y} className={y === activeYear ? 'active' : ''} onClick={() => setYear(y)}>
                {y}
              </button>
            ))}
          </div>
          <div className="row">
            <label className="pit-setting">
              Dzień podatkowy
              <select value={s.settlement} onChange={(e) => save({ settlement: e.target.value })}>
                <option value="auto">Auto: USD T+1, reszta T+2</option>
                <option value="T2">T+2 (UE)</option>
                <option value="T1">T+1 (USA)</option>
                <option value="trade">data transakcji</option>
              </select>
            </label>
            <label className="pit-setting">
              Dywidendy
              <select value={s.dividendsGross} onChange={(e) => save({ dividendsGross: e.target.value })}>
                <option value="auto">Auto (brutto gdy jest WHT)</option>
                <option value="gross">kwota brutto</option>
                <option value="net">kwota netto + WHT</option>
              </select>
            </label>
            <button onClick={() => load(true)} disabled={busy} title="Pobierz świeże kursy NBP">
              <RefreshCw size={14} className={busy ? 'spin' : ''} /> Kursy NBP
            </button>
            <button onClick={() => window.print()} title="Drukuj / zapisz PDF">
              <Printer size={14} /> Drukuj
            </button>
          </div>
        </div>
        <p className="muted pit-hint" style={{ marginBottom: 0 }}>
          Wyliczenie z <b>księgi operacji</b> (Operacje + Import). Przychód powstaje w dniu rozliczenia
          (art. 17 ust. 1ab w zw. z art. 7 ust. 2 o obrocie instrumentami); kurs NBP — z ostatniego dnia
          roboczego <b>przed</b> tą datą (art. 11a). Sprzedaż z końca grudnia rozliczona w styczniu wchodzi
          na następny rok.
        </p>
      </div>

      {/* ── ostrzeżenia globalne ── */}
      {report.warnings?.length > 0 && (
        <div className="card pit-warnings no-print">
          <h3><AlertTriangle size={15} /> Uwagi i braki ({report.warnings.length})</h3>
          <ul className="pit-warn-list">
            {report.warnings.map((w: string, i: number) => (
              <li key={i}>{w}</li>
            ))}
          </ul>
        </div>
      )}

      {/* ── KPI ── */}
      <div className="kpis pit-kpis">
        <div className="kpi pit-total">
          <div className="label">Podatek PIT-38 razem za {activeYear}</div>
          <div className="value neg">{pln(r.totalTax, 0)}</div>
          <div className="sub">papiery + krypto + dopłata od dywidend</div>
        </div>
        <div className="kpi">
          <div className="label">Papiery – podatek 19%</div>
          <div className={'value ' + cls(r.securities.tax)}>{pln(r.securities.tax, 0)}</div>
          <div className="sub">dochód {pln(r.securities.incomeR, 0)}</div>
        </div>
        <div className="kpi">
          <div className="label">Krypto – podatek 19%</div>
          <div className={'value ' + cls(r.crypto.tax)}>{pln(r.crypto.tax, 0)}</div>
          <div className="sub">dochód {pln(r.crypto.incomeR, 0)}</div>
        </div>
        <div className="kpi">
          <div className="label">Dywidendy – dopłata</div>
          <div className="value neg">{pln(r.dividends.topUp, 2)}</div>
          <div className="sub">należny {pln(r.dividends.due, 2)} · WHT {pln(r.dividends.whtPln, 2)}</div>
        </div>
      </div>

      {/* ── papiery ── */}
      <BucketForm
        title="PIT-38 · Odpłatne zbycie papierów wartościowych"
        hint="Akcje i ETF na kontach zwykłych (bez IKE/IKZE). Parowanie FIFO per konto i walor; każda noga przeliczana kursem NBP z dnia poprzedzającego jej rozliczenie."
        b={r.securities}
        lossKey={`securities:${activeYear}`}
        onLoss={setLoss}
      />

      {/* ── dywidendy ── */}
      <div className="card">
        <h3>PIT-38 / PIT-ZG · Dywidendy i podatek u źródła</h3>
        {r.dividends.rows.length === 0 ? (
          <div className="muted">Brak dywidend w tym roku na uwzględnionych kontach.</div>
        ) : (
          <>
            <div className="table-wrap">
              <table className="pit-div-table">
                <thead>
                  <tr>
                    <th>Data</th><th>Konto</th><th>Walor</th>
                    <th className="r">Brutto (waluta)</th><th className="r">Kurs NBP</th>
                    <th className="r">Brutto PLN</th><th className="r">WHT PLN</th><th>Tryb</th>
                  </tr>
                </thead>
                <tbody>
                  {r.dividends.rows.map((d: any) => (
                    <tr key={d.id} title={d.warnings.join(' · ')}>
                      <td style={{ whiteSpace: 'nowrap' }}>{d.date}</td>
                      <td>{d.account}</td>
                      <td>{d.name}{d.warnings.length > 0 && <AlertTriangle size={12} className="pit-ico-warn" />}</td>
                      <td className="r">{num(d.grossLocal)} {d.currency}</td>
                      <td className="r">{d.rate != null ? num(d.rate, 4) : '–'}</td>
                      <td className="r">{num(d.grossPln)}</td>
                      <td className="r">{num(d.whtPln)}</td>
                      <td><span className="pill">{d.mode === 'gross' ? 'brutto' : 'netto'}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <table className="pit-form" style={{ marginTop: 12 }}>
              <tbody>
                <tr><td>Przychód z dywidend (brutto PLN)</td><td className="r"><b>{pln(r.dividends.base, 2)}</b></td><td className="muted pit-raw">grosze w górę, art. 63 § 1a</td></tr>
                <tr><td>Podatek należny 19%</td><td className="r"><b>{pln(r.dividends.due, 2)}</b></td><td></td></tr>
                <tr><td>Podatek zapłacony za granicą (WHT)</td><td className="r">{pln(r.dividends.whtPln, 2)}</td><td className="muted pit-raw">odliczenie do wysokości należnego</td></tr>
                <tr className="tax-row"><td>Do dopłaty</td><td className="r"><b className="neg">{pln(r.dividends.topUp, 2)}</b></td><td></td></tr>
              </tbody>
            </table>
          </>
        )}
      </div>

      {/* ── krypto ── */}
      <BucketForm
        title="PIT-38 · Odpłatne zbycie walut wirtualnych"
        hint="Krypto (np. Revolut X) jako osobne źródło przychodów (art. 30b) – straty krypto nie łączą się z papierami. FIFO i kurs NBP jak wyżej."
        b={r.crypto}
        lossKey={`crypto:${activeYear}`}
        onLoss={setLoss}
      />

      {/* ── złoto ── */}
      <div className="card">
        <h3>Złoto fizyczne <span className="pill below">poza PIT-38</span></h3>
        {r.gold.rows.length === 0 ? (
          <div className="muted">Brak sprzedaży złota fizycznego w tym roku.</div>
        ) : (
          <>
            <p className="muted pit-hint">
              Sprzedaż rzeczy ruchomej (złoto) przed upływem <b>6 miesięcy od końca miesiąca zakupu</b> jest
              przychodem z innych źródeł (art. 10 ust. 1 pkt 8) rozliczanym <b>według skali w PIT-36</b>,
              nie w PIT-38. Poniższe kwoty są informacyjne.
            </p>
            <table>
              <thead>
                <tr>
                  <th>Sprzedaż</th><th>Walor</th><th className="r">Ilość</th><th>Zakup</th>
                  <th className="r">Przychód PLN</th><th className="r">Koszt PLN</th><th className="r">Zysk PLN</th><th>Status</th>
                </tr>
              </thead>
              <tbody>
                {r.gold.rows.map((g: any) => (
                  <tr key={g.id}>
                    <td style={{ whiteSpace: 'nowrap' }}>{g.sellDate}</td>
                    <td>{g.name}</td>
                    <td className="r">{num(g.quantity, 4)}</td>
                    <td style={{ whiteSpace: 'nowrap' }}>{g.buyDate || '–'}</td>
                    <td className="r">{num(g.revenuePln)}</td>
                    <td className="r">{num(g.costPln)}</td>
                    <td className={'r ' + cls(g.gainPln)}>{num(g.gainPln)}</td>
                    <td>{g.shortTerm ? <span className="pill below">do 6 mies. – podlega</span> : <span className="pill within">po 6 mies. – zwolnione</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="kpis" style={{ marginTop: 10 }}>
              <div className="kpi"><div className="label">Zysk ogółem</div><div className={'value ' + cls(r.gold.gainPln)}>{pln(r.gold.gainPln)}</div></div>
              <div className="kpi"><div className="label">Zysk krótkoterminowy (PIT-36)</div><div className={'value ' + cls(r.gold.taxableGainPln)}>{pln(r.gold.taxableGainPln)}</div></div>
            </div>
          </>
        )}
      </div>

      {/* ── odsetki ── */}
      {(r.interest.interestPln > 0 || r.interest.taxPln > 0) && (
        <div className="card">
          <h3>Odsetki (informacyjnie)</h3>
          <p className="muted pit-hint">Odsetki od wolnych środków / obligacji: zryczałtowany 19% pobiera zwykle broker – nie dokładasz ich do podstawy PIT-38.</p>
          <div className="kpis">
            <div className="kpi"><div className="label">Odsetki PLN</div><div className="value">{pln(r.interest.interestPln, 2)}</div></div>
            <div className="kpi"><div className="label">Podatek pobrany PLN</div><div className="value">{pln(r.interest.taxPln, 2)}</div></div>
          </div>
        </div>
      )}

      {/* ── szczegóły FIFO ── */}
      <div className="card">
        <h3>Szczegółowe rozliczenie transakcji (FIFO, {activeYear})</h3>
        {allMatches.length === 0 ? (
          <div className="muted">Brak par kupno–sprzedaż w tym roku.</div>
        ) : (
          <div className="table-wrap pit-details">
            <table>
              <thead>
                <tr>
                  <th>Rozl. sprzedaży</th><th>Konto / walor</th><th className="r">Ilość</th>
                  <th>Kupno (data / rozl. / kurs)</th><th>Sprzedaż (data / kurs)</th>
                  <th className="r">Przychód</th><th className="r">Przychód PLN</th>
                  <th className="r">Koszt PLN</th><th className="r">Wynik PLN</th><th></th>
                </tr>
              </thead>
              <tbody>
                {allMatches.map((m: any) => (
                  <tr key={m.id} className={m.missingBuy ? 'dup' : ''} title={m.warnings.join(' · ')}>
                    <td style={{ whiteSpace: 'nowrap' }}>
                      <b>{m.sellTaxDate}</b>
                      <div className="muted pit-sub">trans. {m.sellDate}</div>
                    </td>
                    <td>
                      <span className={`bucket-dot ${m.bucket}`} />
                      {m.name}
                      <div className="muted pit-sub">{m.account} · {BUCKET_LABEL[m.bucket]}</div>
                    </td>
                    <td className="r">{num(m.quantity, m.quantity % 1 ? 4 : 0)}</td>
                    <td className="pit-dates">
                      {m.buyDate ? (
                        <>
                          <div>{m.buyDate} <span className="muted">→ {m.buyTaxDate}</span></div>
                          <div className="muted">NBP {m.buyRate != null ? num(m.buyRate, 4) : '–'}{m.buyRateDate ? ` (${m.buyRateDate})` : ''}</div>
                        </>
                      ) : <span className="neg">brak kupna</span>}
                    </td>
                    <td className="pit-dates">
                      <div>{m.sellDate}</div>
                      <div className="muted">NBP {m.sellRate != null ? num(m.sellRate, 4) : '–'}{m.sellRateDate ? ` (${m.sellRateDate})` : ''}</div>
                    </td>
                    <td className="r">{num(m.revenueLocal)} {m.currency}</td>
                    <td className="r">{num(m.revenuePln)}</td>
                    <td className="r">{num(m.costPln)}</td>
                    <td className={'r ' + cls(m.gainPln)}><b>{num(m.gainPln)}</b></td>
                    <td>{m.warnings.length > 0 && <AlertTriangle size={14} className="pit-ico-warn" />}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* ── straty opening ── */}
      <div className="card no-print">
        <h3>Straty z lat ubiegłych – wprowadzenie ręczne</h3>
        <p className="muted pit-hint">
          Straty z lat już obecnych w księdze aplikacja wylicza i przenosi automatycznie (z limitem 50% rocznie
          i 5 lat). Tutaj dodaj tylko straty sprzed historii operacji albo korekty.
        </p>
        {openingEntries.length > 0 && (
          <div className="row" style={{ marginBottom: 10 }}>
            {openingEntries.map((e) => (
              <span className="pill" key={e.b + e.y}>
                {e.b === 'crypto' ? 'Krypto' : 'Papiery'} · {e.y}: {num(e.amt, 0)} zł
                <button className="pit-x" onClick={() => removeOpeningLoss(e.b, e.y)} title="Usuń">×</button>
              </span>
            ))}
          </div>
        )}
        <div className="row">
          <select value={newLoss.bucket} onChange={(e) => setNewLoss((x) => ({ ...x, bucket: e.target.value }))}>
            <option value="securities">Papiery wartościowe</option>
            <option value="crypto">Kryptowaluty</option>
          </select>
          <input type="number" placeholder="Rok straty" value={newLoss.year} style={{ width: 110 }}
            onChange={(e) => setNewLoss((x) => ({ ...x, year: e.target.value }))} />
          <input type="number" placeholder="Kwota straty (zł)" value={newLoss.amount} style={{ width: 160 }}
            onChange={(e) => setNewLoss((x) => ({ ...x, amount: e.target.value }))} />
          <button className="primary" onClick={addOpeningLoss}>Dodaj stratę</button>
        </div>
      </div>

      {/* ── zakres kont ── */}
      <div className="card no-print">
        <h3>Zakres kont w PIT-38</h3>
        <p className="muted pit-hint">
          Domyślnie pomijane są IKE/IKZE, obligacje i konta gotówkowe. Zaznacz/odznacz konto, aby wymusić
          uwzględnienie. Zmiana przelicza wszystkie lata.
        </p>
        <div className="pit-accounts">
          {report.accounts.map((a: any) => (
            <label key={a.key} className={'pit-account' + (!a.included ? ' off' : '')}>
              <input type="checkbox" checked={!!a.included} onChange={(e) => toggleAccount(a.key, e.target.checked)} />
              <span className="pit-account-name">
                <b>{a.name}</b>
                <span className="muted"> · {a.portfolioName}{a.kind ? ` · ${a.kind}` : ''} · {a.trades} transakcji</span>
                {a.reason && <span className="pit-account-reason">{a.reason}</span>}
              </span>
            </label>
          ))}
          {report.accounts.length === 0 && <span className="muted">Brak kont z operacjami.</span>}
        </div>
      </div>

      {/* ── otwarte loty ── */}
      <div className="card no-print">
        <h3 style={{ cursor: 'pointer' }} onClick={() => setShowLots((v) => !v)}>
          {showLots ? '▾' : '▸'} Otwarte pozycje FIFO na dziś ({report.openLots.length})
        </h3>
        {showLots && (
          report.openLots.length === 0 ? <div className="muted">Brak otwartych pozycji.</div> : (
            <table>
              <thead><tr><th>Konto</th><th>Walor</th><th className="r">Ilość</th><th>Pierwszy zakup</th><th className="r">Koszt PLN</th></tr></thead>
              <tbody>
                {report.openLots.map((l: any, i: number) => (
                  <tr key={i}><td>{l.account}</td><td>{l.name}</td><td className="r">{num(l.quantity, 4)}</td><td>{l.firstBuy}</td><td className="r">{num(l.costPln)}</td></tr>
                ))}
              </tbody>
            </table>
          )
        )}
      </div>

      <p className="pit-disclaimer">
        ⚠️ Kalkulator ma charakter informacyjny i pomocniczy. Nie stanowi porady podatkowej. Przed złożeniem
        PIT-38 zweryfikuj kwoty z doradcą podatkowym i aktualnym formularzem oraz załącznikiem PIT/ZG.
        Odpowiedzialność za deklarację ponosi podatnik.
      </p>
      <div className="muted pit-generated">
        <CheckCircle2 size={12} /> Wyliczono {new Date(report.generatedAt).toLocaleString('pl-PL')}
      </div>
    </div>
  );
}
