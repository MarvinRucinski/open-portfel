import { useEffect, useMemo, useState } from 'react';
import { api, cls, num } from '../api';

const TYPES: Record<string, string> = {
  BUY: 'Kupno',
  SELL: 'Sprzedaż',
  DEPOSIT: 'Wpłata',
  WITHDRAWAL: 'Wypłata',
  DIVIDEND: 'Dywidenda',
  INTEREST: 'Odsetki',
  TAX: 'Podatek',
  FEE: 'Opłata',
  TRANSFER: 'Transfer',
};
const today = () => new Date().toISOString().slice(0, 10);

export function Operations({ onChange }: { onChange: () => void }) {
  const [data, setData] = useState<any>(null);
  const [instruments, setInstruments] = useState<any[]>([]);
  const [portfolio, setPortfolio] = useState('');
  const [type, setType] = useState('');
  const [q, setQ] = useState('');
  const [limit, setLimit] = useState(150);
  const [form, setForm] = useState<'' | 'add' | 'reconcile'>('');

  const load = () => {
    api('/api/operations').then(setData);
    api('/api/instruments').then((r) => setInstruments(r.instruments));
  };
  useEffect(load, []);

  const ops = useMemo(() => {
    if (!data) return [];
    return data.operations.filter(
      (o: any) =>
        (!portfolio || o.portfolio === portfolio) &&
        (!type || o.type === type) &&
        (!q || `${o.ticker ?? ''} ${o.account} ${o.note ?? ''} ${o.date}`.toLowerCase().includes(q.toLowerCase())),
    );
  }, [data, portfolio, type, q]);

  if (!data) return <div className="muted">Ładuję…</div>;
  const pname = (id: string) => data.portfolios.find((p: any) => p.id === id)?.name ?? id;

  const del = async (o: any) => {
    if (!confirm(`Usunąć operację ${TYPES[o.type]} ${o.ticker ?? ''} z ${o.date} (${num(o.cashAmount)} ${o.cashCurrency})?`)) return;
    await api(`/api/operations/${o.id}`, { method: 'DELETE' });
    load();
    onChange();
  };

  return (
    <div>
      <div className="card">
        <div className="row">
          <button className="primary" onClick={() => setForm(form === 'add' ? '' : 'add')}>
            + Dodaj operację
          </button>
          <button onClick={() => setForm(form === 'reconcile' ? '' : 'reconcile')}>Uzgodnij saldo gotówki</button>
        </div>
        {form === 'add' && <AddForm data={data} instruments={instruments} onDone={() => (setForm(''), load(), onChange())} />}
        {form === 'reconcile' && <ReconcileForm data={data} onDone={() => (setForm(''), load(), onChange())} />}
      </div>
      <div className="card">
        <div className="row" style={{ marginBottom: 10 }}>
          <select value={portfolio} onChange={(e) => setPortfolio(e.target.value)}>
            <option value="">Wszystkie portfele</option>
            {data.portfolios.map((p: any) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          <select value={type} onChange={(e) => setType(e.target.value)}>
            <option value="">Wszystkie typy</option>
            {Object.entries(TYPES).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
          <input placeholder="Szukaj (walor, konto, opis)…" value={q} onChange={(e) => setQ(e.target.value)} />
          <span className="muted">{ops.length} operacji</span>
        </div>
        <table>
          <thead>
            <tr>
              <th>Data</th>
              <th>Portfel</th>
              <th>Typ</th>
              <th>Konto</th>
              <th>Walor</th>
              <th className="r">Ilość</th>
              <th className="r">Cena</th>
              <th className="r">Kwota</th>
              <th>Źródło</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {ops.slice(0, limit).map((o: any) => (
              <tr key={o.id} title={o.note ?? ''}>
                <td style={{ whiteSpace: 'nowrap' }}>{o.date}</td>
                <td>{pname(o.portfolio)}</td>
                <td>{TYPES[o.type]}</td>
                <td>
                  {o.account}
                  {o.cashAccount && o.cashAccount !== o.account && <span className="muted"> ← {o.cashAccount}</span>}
                </td>
                <td>{o.ticker ?? <span className="muted">{o.note?.slice(0, 40)}</span>}</td>
                <td className="r">{o.quantity != null ? num(o.quantity, o.quantity % 1 ? 4 : 0) : ''}</td>
                <td className="r">{o.price != null ? `${num(o.price)} ${o.currency ?? ''}` : ''}</td>
                <td className={'r ' + cls(o.cashAmount)}>
                  {num(o.cashAmount)} {o.cashCurrency}
                </td>
                <td className="muted">{o.source}</td>
                <td>
                  <button className="danger" onClick={() => del(o)} title="Usuń">
                    ×
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {ops.length > limit && (
          <button style={{ marginTop: 10 }} onClick={() => setLimit((l) => l + 300)}>
            Pokaż więcej
          </button>
        )}
      </div>
    </div>
  );
}

function AddForm({ data, instruments, onDone }: { data: any; instruments: any[]; onDone: () => void }) {
  const [f, setF] = useState<any>({ type: 'BUY', date: today(), portfolio: data.portfolios[0]?.id, account: '', ticker: '', quantity: '', price: '', fee: '', cashCurrency: 'PLN', cashAmount: '', note: '', autoDeposit: true });
  const [ni, setNi] = useState<any>({ name: '', kind: 'gold', symbol: '', ounces: '1', series: '', currency: 'PLN', type: '', tag: '' });
  const [error, setError] = useState('');
  const set = (k: string, v: any) => setF((x: any) => ({ ...x, [k]: v }));
  const accounts = data.accounts.filter((a: any) => a.portfolio === f.portfolio);
  const isTrade = f.type === 'BUY' || f.type === 'SELL';
  const known = instruments.find((i) => i.ticker === f.ticker);
  const computed = isTrade && f.quantity && f.price ? (f.type === 'BUY' ? -1 : 1) * (+f.quantity * +String(f.price).replace(',', '.')) - (+f.fee || 0) : null;
  const sign = ['WITHDRAWAL', 'TAX', 'FEE'].includes(f.type) ? -1 : 1;

  const submit = async () => {
    setError('');
    try {
      if (isTrade && f.ticker && !known) {
        if (!ni.name) throw new Error('Podaj nazwę nowego waloru');
        const source = ni.kind === 'gold' ? { kind: 'gold', ounces: +ni.ounces } : ni.kind === 'bond' ? { kind: 'bond', series: ni.series || f.ticker.replace(/^OSP_/, '') } : ni.kind === 'yahoo' ? { kind: 'yahoo', symbol: ni.symbol } : { kind: 'manual' };
        await api(`/api/instruments/${encodeURIComponent(f.ticker)}`, { method: 'PUT', json: { name: ni.name, type: ni.type || ni.kind, currency: ni.kind === 'yahoo' ? ni.currency : 'PLN', source, ...(ni.tag ? { tag: ni.tag } : {}) } });
      }
      const amount = f.cashAmount !== '' ? +String(f.cashAmount).replace(',', '.') : computed != null ? computed : NaN;
      if (!isFinite(amount)) throw new Error('Podaj kwotę');
      const op: any = {
        date: f.date,
        portfolio: f.portfolio,
        type: f.type,
        account: f.account,
        cashAmount: isTrade ? amount : sign * Math.abs(amount),
        cashCurrency: f.cashCurrency,
        ...(f.note ? { note: f.note } : {}),
      };
      if (f.ticker) op.ticker = f.ticker;
      if (isTrade) {
        op.quantity = +String(f.quantity).replace(',', '.');
        op.price = +String(f.price).replace(',', '.');
        op.currency = known?.currency ?? 'PLN';
        if (f.fee) op.fee = +f.fee;
      }
      if (!op.account) throw new Error('Podaj konto');
      await api('/api/operations', { json: op });
      if (isTrade && f.autoDeposit) {
        await api('/api/operations', { json: { date: f.date, portfolio: f.portfolio, type: f.type === 'BUY' ? 'DEPOSIT' : 'WITHDRAWAL', account: f.account, cashAmount: -op.cashAmount, cashCurrency: f.cashCurrency, note: `Środki na ${TYPES[f.type].toLowerCase()} ${f.ticker}` } });
      }
      onDone();
    } catch (e: any) {
      setError(e.message);
    }
  };

  return (
    <div style={{ marginTop: 14 }}>
      <div className="row">
        <select value={f.type} onChange={(e) => set('type', e.target.value)}>
          {Object.entries(TYPES)
            .filter(([k]) => k !== 'TRANSFER')
            .map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
        </select>
        <input type="date" value={f.date} onChange={(e) => set('date', e.target.value)} />
        <select value={f.portfolio} onChange={(e) => set('portfolio', e.target.value)}>
          {data.portfolios.map((p: any) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
        <input list="acc" placeholder="Konto" value={f.account} onChange={(e) => set('account', e.target.value)} />
        <datalist id="acc">
          {accounts.map((a: any) => (
            <option key={a.name} value={a.name} />
          ))}
        </datalist>
        {(isTrade || f.type === 'DIVIDEND' || f.type === 'INTEREST') && (
          <>
            <input list="ins" placeholder="Walor (ticker)" value={f.ticker} onChange={(e) => set('ticker', e.target.value)} style={{ width: 220 }} />
            <datalist id="ins">
              {instruments.map((i) => (
                <option key={i.ticker} value={i.ticker}>
                  {i.name}
                </option>
              ))}
            </datalist>
          </>
        )}
      </div>
      {isTrade && (
        <div className="row" style={{ marginTop: 8 }}>
          <input placeholder="Ilość" value={f.quantity} onChange={(e) => set('quantity', e.target.value)} style={{ width: 100 }} />
          <input placeholder={`Cena (${known?.currency ?? 'waluta'})`} value={f.price} onChange={(e) => set('price', e.target.value)} style={{ width: 120 }} />
          <input placeholder="Prowizja" value={f.fee} onChange={(e) => set('fee', e.target.value)} style={{ width: 90 }} />
          <label className="row">
            <input type="checkbox" checked={f.autoDeposit} onChange={(e) => set('autoDeposit', e.target.checked)} /> pieniądze spoza portfela (dodaj też {f.type === 'BUY' ? 'wpłatę' : 'wypłatę'})
          </label>
        </div>
      )}
      {isTrade && f.ticker && !known && (
        <div className="row" style={{ marginTop: 8, background: '#f8fafc', padding: 8, borderRadius: 8 }}>
          <b>Nowy walor:</b>
          <input placeholder="Nazwa" value={ni.name} onChange={(e) => setNi({ ...ni, name: e.target.value })} />
          <select value={ni.kind} onChange={(e) => setNi({ ...ni, kind: e.target.value })}>
            <option value="gold">Złoto (cena spot)</option>
            <option value="bond">Obligacja skarbowa</option>
            <option value="yahoo">Notowany (Yahoo)</option>
            <option value="manual">Cena ręczna</option>
          </select>
          {ni.kind === 'gold' && <input placeholder="Uncje" value={ni.ounces} onChange={(e) => setNi({ ...ni, ounces: e.target.value })} style={{ width: 80 }} />}
          {ni.kind === 'bond' && <input placeholder="Seria, np. EDO0137" value={ni.series} onChange={(e) => setNi({ ...ni, series: e.target.value })} />}
          {ni.kind === 'yahoo' && (
            <>
              <input placeholder="Symbol Yahoo, np. VWCE.DE" value={ni.symbol} onChange={(e) => setNi({ ...ni, symbol: e.target.value })} />
              <input placeholder="Waluta" value={ni.currency} onChange={(e) => setNi({ ...ni, currency: e.target.value })} style={{ width: 70 }} />
            </>
          )}
          <input placeholder="Tag" value={ni.tag} onChange={(e) => setNi({ ...ni, tag: e.target.value })} />
          {ni.kind === 'bond' && <span className="muted">parametry serii (oprocentowanie, marża) musi dopisać Claude w data/bonds.json</span>}
        </div>
      )}
      <div className="row" style={{ marginTop: 8 }}>
        <input placeholder={computed != null ? `Kwota (auto: ${num(computed)})` : 'Kwota'} value={f.cashAmount} onChange={(e) => set('cashAmount', e.target.value)} style={{ width: 180 }} />
        <select value={f.cashCurrency} onChange={(e) => set('cashCurrency', e.target.value)}>
          {['PLN', 'USD', 'EUR', 'GBP'].map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
        <input placeholder="Opis" value={f.note} onChange={(e) => set('note', e.target.value)} style={{ width: 260 }} />
        <button className="primary" onClick={submit}>
          Zapisz
        </button>
      </div>
      {error && <div className="error" style={{ marginTop: 8 }}>{error}</div>}
      <p className="muted">Kupno: kwota ujemna liczy się automatycznie z ilości × ceny + prowizja (dla walorów w PLN). Dla walorów w walucie wpisz kwotę w PLN pobraną z konta.</p>
    </div>
  );
}

function ReconcileForm({ data, onDone }: { data: any; onDone: () => void }) {
  const [f, setF] = useState<any>({ portfolio: data.portfolios[0]?.id, account: 'mBank IKE', currency: 'PLN', balance: '', date: today() });
  const [msg, setMsg] = useState('');
  const accounts = data.accounts.filter((a: any) => a.portfolio === f.portfolio);
  const submit = async () => {
    const r = await api('/api/reconcile', { json: { ...f, balance: +String(f.balance).replace(',', '.') } });
    setMsg(r.diff === 0 ? 'Saldo się zgadza.' : `Zaksięgowano ${r.diff > 0 ? 'wpłatę' : 'wypłatę'} ${num(Math.abs(r.diff))} ${f.currency}.`);
    setTimeout(onDone, 1200);
  };
  return (
    <div style={{ marginTop: 14 }}>
      <p className="muted">Wpisz saldo wolnych środków z serwisu brokera. Różnicę zaksięguję jako wpłatę albo wypłatę. Przydatne dla mBank IKE, bo plik z eMaklera nie ma wpłat.</p>
      <div className="row">
        <select value={f.portfolio} onChange={(e) => setF({ ...f, portfolio: e.target.value })}>
          {data.portfolios.map((p: any) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
        <select value={f.account} onChange={(e) => setF({ ...f, account: e.target.value })}>
          {accounts.map((a: any) => (
            <option key={a.name}>{a.name}</option>
          ))}
        </select>
        <select value={f.currency} onChange={(e) => setF({ ...f, currency: e.target.value })}>
          {['PLN', 'USD', 'EUR', 'GBP'].map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
        <input placeholder="Saldo u brokera" value={f.balance} onChange={(e) => setF({ ...f, balance: e.target.value })} />
        <input type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} />
        <button className="primary" onClick={submit}>
          Uzgodnij
        </button>
        {msg && <b>{msg}</b>}
      </div>
    </div>
  );
}
