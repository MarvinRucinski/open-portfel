# Open Portfel – darmowa alternatywa dla myfund do śledzenia portfela inwestycyjnego i rebalancingu

**Open Portfel** to lokalna aplikacja open source do zarządzania własnymi inwestycjami: liczy wartość i zysk portfela, stopy zwrotu TWR i MWR, porównuje wynik z benchmarkami i inflacją, a przede wszystkim mówi, **co kupić, żeby wrócić do portfela wzorcowego** (rebalancing). Działa na Twoim komputerze, dane trzymasz w plikach JSON, nic nie wysyła na zewnątrz poza pobieraniem notowań.

Powstała jako lekki zamiennik serwisów typu myfund.pl dla kogoś, kto zagląda do portfela 2–3 razy w roku, głównie żeby zrobić rebalancing. Importuje historię z **XTB**, **mBank eMakler** i **Revolut X**, wycenia **obligacje skarbowe EDO/ROR/DOR** według wzoru (CPI + marża), **złoto fizyczne** po cenie spot, **ETF-y z GPW, LSE i XETRA** oraz **kryptowaluty**. Rozumie konta **IKE i IKZE**.

> Projekt niezależny, niezwiązany z myfund.pl ani z żadnym brokerem. To nie jest porada inwestycyjna.

![Rebalancing – portfel wzorcowy, odchylenia i kwoty do kupienia](docs/screenshots/rebalance.png)

## Co potrafi

- **Rebalancing portfela** – portfel wzorcowy per portfel i dla grupy portfeli, marginesy według reguły 5/25, tryby *tylko zakup* / *tylko sprzedaż* / *pełny rebalancing*, próg minimalnej transakcji, podgląd zmian na żywo, wykres „portfel wzorcowy vs obecna struktura”.
- **Skład portfela** – grupowanie po tagu (klasie aktywów), koncie, typie i walucie; zysk i stopa per walor; złoto także „po spreadzie”, czyli tyle, ile realnie dostaniesz przy sprzedaży.
- **Stopy zwrotu** – TWR (ważona czasem) i MWR/XIRR (ważona kapitałem) za 1 mies., 3 mies., YTD, 1/3/5 lat i od początku, także **rocznie i ponad inflację CPI**.
- **Benchmarki** – S&P 500, MSCI World, MSCI ACWI, WIG20TR, mWIG40TR, inflacja CPI, *inflacja + X%*, stała stopa X%, lokata (stopa NBP), obligacje EDO, portfel 60/40. Procenty edytujesz w aplikacji.
- **Wartość i wkład**, **roczne stopy zwrotu**, **struktura w czasie** – historia portfela dzień po dniu.
- **Import z brokerów** – XTB (.xlsx), mBank eMakler (.csv), Revolut X (.csv), z wykrywaniem duplikatów. Przy imporcie z XTB kursy pozycji mogą na chwilę pochodzić z raportu brokera, więc wartość konta zgadza się z aplikacją XTB co do grosza.
- **Wiele portfeli** (np. długoterminowy i ofensywny) i widok „wszystkie portfele”.
- **Dane w czytelnych plikach JSON** – łatwo edytować ręcznie albo z pomocą agenta AI (Claude Code, Codex, Cursor).

| Podsumowanie | Skład |
| --- | --- |
| ![Podsumowanie – wartość, zysk, MWR i stopy ponad inflację](docs/screenshots/summary.png) | ![Skład portfela według tagów z kodami walorów](docs/screenshots/composition.png) |
| **Stopa zwrotu i benchmark** | **Wartość i wkład** |
| ![Stopa zwrotu TWR na tle S&P 500, MSCI ACWI i inflacji](docs/screenshots/returns.png) | ![Wartość portfela i wkład netto w czasie](docs/screenshots/value.png) |

Zrzuty ekranu pokazują wbudowane **dane przykładowe**.

## Szybki start

### Z agentem AI (najprościej)

Sklonuj repo, otwórz folder w Claude Code (albo innym agencie, np. Codex, Cursor) i wklej poniższy prompt. Plik [`CLAUDE.md`](CLAUDE.md) opisuje agentowi strukturę danych, więc potem możesz prosić go o import, dodanie waloru czy zmianę portfela wzorcowego.

```text
Uruchom aplikację Open Portfel z tego repozytorium.

1. Sprawdź, czy jest Node.js 22 lub nowszy (`node -v`). Jeśli nie, powiedz mi, jak go zainstalować – nie instaluj niczego globalnie bez pytania.
2. Uruchom `npm install`.
3. Uruchom `npm run dev` w tle i poczekaj, aż w logach pojawi się „API: http://localhost:5181” i adres Vite.
4. Otwórz http://localhost:5180 (jeśli masz przeglądarkę, sprawdź, czy Podsumowanie pokazuje dane przykładowe bez błędów).
5. Przeczytaj CLAUDE.md i krótko wyjaśnij mi, gdzie trzymam własne dane (`data/`), jak zaimportować pliki z XTB, mBanku i Revoluta oraz jak ustawić portfel wzorcowy do rebalancingu.

Nie commituj niczego z katalogów data/, imports/ ani cache/ – to moje prywatne dane.
```

Gdy już masz własne dane, typowe polecenia dla agenta:

- „Zaimportuj plik `~/Downloads/xtb.xlsx` do konta XTB”.
- „Dodaj zakup 1 uncji złota za 15 000 zł z 10.12.2026”.
- „Ustaw portfel wzorcowy: 60% akcje rozwinięte, 20% obligacje skarbowe PL, 10% złoto, 10% akcje PL”.
- „Ile mam dokupić, jeśli wpłacę 5000 zł?”.

### Ręcznie

Wymagania: **Node.js 22+** (testowane na 24) i npm.

```bash
git clone https://github.com/MarvinRucinski/open-portfel.git
cd open-portfel
npm install
npm run dev
```

Otwórz **http://localhost:5180**. API działa na porcie 5181 (zmienisz przez `WEB_PORT` i `API_PORT`).

Po świeżym sklonowaniu aplikacja startuje na **danych przykładowych** z `examples/data/`. Gdy tylko zapiszesz coś własnego (import, operacja, wagi), plik trafi do `data/`, który jest w `.gitignore` – Twoje dane nie wejdą do repozytorium.

### Własne dane od zera

```bash
cp examples/data/config.json examples/data/model.json data/
echo '[]' > data/operations.json
echo '{}' > data/instruments.json
```

Potem w `data/config.json` ustaw swoje portfele i konta, a w zakładce **Import** wgraj pliki z brokerów. Instrukcja eksportu z XTB, mBanku i Revoluta jest w samej aplikacji (`data/export-instructions.md`).

### Przydatne komendy

```bash
npm run dev          # aplikacja: UI :5180 + API :5181
npm run report       # podsumowanie w terminalu (--offline = bez pobierania cen)
npm run prices       # wymuś pobranie wszystkich notowań
npm run import -- <plik> [--portfolio dlugo] [--account "XTB"] [--commit]
npm run check        # konta: aktywa, gotówka, zgodność z portalami
npm run typecheck
```

## Jak to działa

- **Źródło prawdy** to lista operacji (`data/operations.json`): wpłaty, wypłaty, kupna, sprzedaże, dywidendy, odsetki, podatki. Wszystko inne – salda, wartość, stopy zwrotu – jest liczone na bieżąco dzień po dniu.
- **Notowania**: Yahoo Finance (akcje, ETF-y, krypto, złoto), kursy walut z NBP, obligacje skarbowe według parametrów serii i inflacji GUS (`data/bonds.json`). Notowania są cache’owane lokalnie w `cache/`.
- **Rebalancing**: cele tagów z portfela wzorcowego, marginesy 5/25 (min(5 pp, 25% wagi)), algorytm „water-filling” rozdziela wolną gotówkę między najbardziej niedoważone klasy aktywów.
- **Stack**: Node.js + TypeScript, API [Hono](https://hono.dev), UI React 19 + Vite + [ECharts](https://echarts.apache.org).

Szczegóły formatu danych i kodu: [`CLAUDE.md`](CLAUDE.md).

## Prywatność

Aplikacja działa wyłącznie lokalnie i nie ma kont ani serwera w chmurze. Do sieci wychodzą tylko zapytania o notowania (Yahoo Finance) i kursy walut (NBP). Katalogi z Twoimi danymi (`data/` poza plikami referencyjnymi, `imports/`, `cache/`) są w `.gitignore`.

## English

**Open Portfel** is a free, open-source, self-hosted **portfolio tracker and rebalancing tool** for Polish investors – a lightweight local alternative to myfund.pl. It imports broker history (XTB, mBank eMakler, Revolut X), values Polish treasury bonds (EDO/ROR/DOR), physical gold, ETFs and crypto, computes TWR / MWR (XIRR) returns including real (inflation-adjusted) returns, compares them with benchmarks, and tells you what to buy to get back to your target allocation. The UI is in Polish. Run it with `npm install && npm run dev`.

## Licencja

[MIT](LICENSE)
