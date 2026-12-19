import type React from 'react';
import { useEffect, useRef, useState } from 'react';
import { ChevronRight, FileSpreadsheet, FileText, PenLine } from 'lucide-react';
import { api, cls, num } from '../api';

export function Import({ onChange }: { onChange: () => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [broker, setBroker] = useState('');
  const [portfolio, setPortfolio] = useState('');
  const [account, setAccount] = useState('');
  const [preview, setPreview] = useState<any>(null);
  const [showDup, setShowDup] = useState(false);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const [over, setOver] = useState(false);
  const [meta, setMeta] = useState<any>(null);
  const [md, setMd] = useState('');
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    api('/api/operations?portfolio=__none').then(setMeta);
    fetch('/api/instructions').then((r) => r.text()).then(setMd);
  }, []);

  const send = async (f: File | null = file) => {
    if (!f) return;
    setError('');
    setMsg('');
    setPreview(null);
    const fd = new FormData();
    fd.append('file', f);
    if (broker) fd.append('broker', broker);
    if (portfolio) fd.append('portfolio', portfolio);
    if (account) fd.append('account', account);
    try {
      const r = await api('/api/import/preview', { method: 'POST', body: fd });
      setPreview(r);
      setPortfolio(r.portfolio);
      setAccount(r.account);
      setBroker(r.broker);
    } catch (e: any) {
      setError(e.message);
    }
  };
  const pick = (f: File) => {
    setFile(f);
    setBroker('');
    setPortfolio('');
    setAccount('');
    send(f);
  };
  const commit = async () => {
    try {
      const r = await api('/api/import/commit', { json: { token: preview.token } });
      setMsg(`Zapisano ${r.added} operacji.`);
      setPreview(null);
      setFile(null);
      onChange();
    } catch (e: any) {
      setError(e.message);
    }
  };

  const rows = preview?.rows ?? [];
  const fresh = rows.filter((r: any) => !r.duplicateOf);
  const shown = showDup ? rows : fresh;

  return (
    <div>
      <div className="card">
        <div
          className={'drop' + (over ? ' over' : '')}
          onClick={() => input.current?.click()}
          onDragOver={(e) => (e.preventDefault(), setOver(true))}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setOver(false);
            if (e.dataTransfer.files[0]) pick(e.dataTransfer.files[0]);
          }}
        >
          {file ? <b>{file.name}</b> : 'Przeciągnij plik z XTB (.xlsx), mBank eMakler (.csv) lub Revolut (.csv) albo kliknij'}
          <input ref={input} type="file" hidden accept=".xlsx,.csv,.Csv,.CSV" onChange={(e) => e.target.files?.[0] && pick(e.target.files[0])} />
        </div>
        {file && meta && (
          <div className="row" style={{ marginTop: 12 }}>
            <select value={broker} onChange={(e) => setBroker(e.target.value)}>
              <option value="">broker: auto</option>
              <option value="xtb">XTB</option>
              <option value="mbank">mBank eMakler</option>
              <option value="revolut">Revolut</option>
            </select>
            <select value={portfolio} onChange={(e) => setPortfolio(e.target.value)}>
              <option value="">portfel: auto</option>
              {meta.portfolios.map((p: any) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
            <select value={account} onChange={(e) => setAccount(e.target.value)}>
              <option value="">konto: auto</option>
              {meta.accounts
                .filter((a: any) => !portfolio || a.portfolio === portfolio)
                .map((a: any) => (
                  <option key={a.portfolio + a.name} value={a.name}>
                    {a.name}
                  </option>
                ))}
            </select>
            <button onClick={() => send()}>Wczytaj ponownie</button>
          </div>
        )}
      </div>
      {error && <div className="error">{error}</div>}
      {msg && <div className="warn">{msg} Sprawdź salda gotówki z brokerem w zakładce Skład.</div>}
      {preview && (
        <div className="card">
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <div>
              <b>{preview.broker.toUpperCase()}</b> · konto <b>{preview.account}</b>
              {preview.detectedAccount && <span className="muted"> (nr {preview.detectedAccount})</span>} · {rows.length} operacji w pliku, <b>{fresh.length} nowych</b>,{' '}
              {rows.length - fresh.length} już jest
            </div>
            <div className="row">
              <label className="row">
                <input type="checkbox" checked={showDup} onChange={(e) => setShowDup(e.target.checked)} /> pokaż duplikaty
              </label>
              <button className="primary" disabled={!fresh.length || preview.unknownSymbols.length > 0} onClick={commit}>
                Zapisz {fresh.length} nowych
              </button>
            </div>
          </div>
          {preview.unknownSymbols.length > 0 && (
            <div className="error" style={{ marginTop: 10 }}>
              Nieznane walory: {preview.unknownSymbols.join(', ')}. Poproś Claude o dodanie ich do <code>data/instruments.json</code> (alias brokera), potem wczytaj plik ponownie.
            </div>
          )}
          {preview.warnings.length > 0 && <div className="warn" style={{ marginTop: 10 }}>{preview.warnings.join(' · ')}</div>}
          <table style={{ marginTop: 10 }}>
            <thead>
              <tr>
                <th>Data</th>
                <th>Typ</th>
                <th>Walor</th>
                <th className="r">Ilość</th>
                <th className="r">Cena</th>
                <th className="r">Kwota</th>
                <th>Opis</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {shown.slice(0, 500).map((r: any, i: number) => (
                <tr key={i} className={r.duplicateOf ? 'dup' : ''}>
                  <td>{r.op.date}</td>
                  <td>{r.op.type}</td>
                  <td>{r.op.ticker}</td>
                  <td className="r">{r.op.quantity != null ? num(r.op.quantity, 4) : ''}</td>
                  <td className="r">{r.op.price != null ? num(r.op.price) : ''}</td>
                  <td className={'r ' + (r.duplicateOf ? '' : cls(r.op.cashAmount))}>
                    {num(r.op.cashAmount)} {r.op.cashCurrency}
                  </td>
                  <td className="muted" style={{ maxWidth: 320, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {r.op.note}
                  </td>
                  <td>{r.duplicateOf ? <span className="pill">już jest</span> : <span className="pill within">nowa</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Guides md={md} />
    </div>
  );
}

/** Export instructions: intro + one collapsible item per "## " section of export-instructions.md. */
function Guides({ md }: { md: string }) {
  const [open, setOpen] = useState<string | null>(() => localStorage.getItem('guideOpen'));
  useEffect(() => {
    if (open) localStorage.setItem('guideOpen', open);
    else localStorage.removeItem('guideOpen');
  }, [open]);
  const parts = md.split(/^## /m);
  const intro = parts[0].replace(/^# .*\n/, '');
  const title = /^# (.*)$/m.exec(parts[0])?.[1] ?? 'Instrukcje eksportu';
  const sections = parts.slice(1).map((p) => {
    const nl = p.indexOf('\n');
    const head = p.slice(0, nl).trim();
    const body = p.slice(nl + 1);
    const [name, ...rest] = head.split(' – ');
    const steps = (body.match(/^\d+\.\s/gm) ?? []).length;
    const imgs = (body.match(/^!\[/gm) ?? []).length;
    const kind = /\.xlsx/.test(head) ? 'xlsx' : /\.csv/.test(head) ? 'csv' : 'manual';
    return { id: head, name, sub: rest.join(' – '), body, steps, imgs, kind };
  });
  const Icon = (k: string) => (k === 'xlsx' ? FileSpreadsheet : k === 'csv' ? FileText : PenLine);
  return (
    <div className="card">
      <h3>{title}</h3>
      <div className="md guide-intro">
        <Markdown text={intro} />
      </div>
      <div className="guides">
        {sections.map((g) => {
          const I = Icon(g.kind);
          const isOpen = open === g.id;
          return (
            <div key={g.id} className={'guide' + (isOpen ? ' open' : '')}>
              <button className="guide-head" onClick={() => setOpen(isOpen ? null : g.id)} aria-expanded={isOpen}>
                <span className={'guide-ico ' + g.kind}>
                  <I size={18} />
                </span>
                <span className="guide-title">
                  <b>{g.name}</b>
                  {g.sub && <span className="muted">{g.sub}</span>}
                </span>
                <span className="muted guide-meta">
                  {g.steps > 0 && `${g.steps} ${g.steps === 1 ? 'krok' : g.steps < 5 ? 'kroki' : 'kroków'}`}
                  {g.imgs > 0 && ` · ${g.imgs} ${g.imgs === 1 ? 'zrzut' : g.imgs < 5 ? 'zrzuty' : 'zrzutów'}`}
                </span>
                <ChevronRight size={18} className="guide-chev" />
              </button>
              {isOpen && (
                <div className="guide-body md">
                  <Markdown text={g.body} />
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** Minimal markdown: headings, bullets, paragraphs, **bold**, `code`, [link](https://…). */
function Markdown({ text }: { text: string }) {
  const inline = (s: string) =>
    s.split(/(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\(https?:[^)]+\))/g).map((p, i) => {
      if (p.startsWith('**')) return <b key={i}>{p.slice(2, -2)}</b>;
      if (p.startsWith('`')) return <code key={i}>{p.slice(1, -1)}</code>;
      const a = /^\[([^\]]+)\]\((https?:[^)]+)\)$/.exec(p);
      return a ? <a key={i} href={a[2]} target="_blank" rel="noreferrer">{a[1]}</a> : p;
    });
  const out: React.ReactNode[] = [];
  let list: string[] = [];
  let steps: { n: number; text: string }[] = [];
  const flush = () => {
    if (list.length) out.push(<ul key={out.length}>{list.map((l, i) => <li key={i}>{inline(l)}</li>)}</ul>);
    if (steps.length)
      out.push(
        <ol className="steps" key={out.length}>
          {steps.map((l, i) => (
            <li key={i}>
              <span className="step-no">{l.n}</span>
              <span>{inline(l.text)}</span>
            </li>
          ))}
        </ol>,
      );
    list = [];
    steps = [];
  };
  for (const line of text.split('\n')) {
    if (line.startsWith('- ')) {
      if (steps.length) flush();
      list.push(line.slice(2));
      continue;
    }
    const step = line.match(/^(\d+)\.\s+(.*)$/);
    if (step) {
      if (list.length) flush();
      steps.push({ n: +step[1], text: step[2] });
      continue;
    }
    flush();
    const img = line.match(/^!\[([^\]]*)\]\(([^)]+)\)$/);
    if (img) {
      out.push(
        <a key={out.length} href={img[2]} target="_blank" rel="noreferrer" className="guide-img">
          <img src={img[2]} alt={img[1]} title={img[1]} />
        </a>,
      );
      continue;
    }
    const link = line.match(/^\[([^\]]+)\]\((https?:[^)]+)\)$/);
    if (link)
      out.push(
        <p key={out.length}>
          <a className="guide-link" href={link[2]} target="_blank" rel="noreferrer">
            {link[1]}
          </a>
        </p>,
      );
    else if (line.startsWith('## ')) out.push(<h2 key={out.length}>{inline(line.slice(3))}</h2>);
    else if (line.startsWith('# ')) out.push(<h1 key={out.length}>{inline(line.slice(2))}</h1>);
    else if (line.trim()) out.push(<p key={out.length}>{inline(line)}</p>);
  }
  flush();
  return <>{out}</>;
}
