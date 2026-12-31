# Portfel – lokalna alternatywa dla myfund.pl

Lokalna aplikacja do śledzenia portfela i rebalancingu (używana 2–3× w roku). Dane w plikach JSON w `data/`, wszystko liczone na bieżąco z historii operacji.

## Uruchomienie

```bash
npm run dev          # API :5181 + UI :5180 (http://localhost:5180)
npm run report       # podsumowanie w terminalu (--offline = bez pobierania cen)
npm run prices       # wymuś pobranie wszystkich cen
npm run import -- <plik> [--portfolio dlugo] [--account "XTB"] [--commit]
npm run check [-- --expect imports/portal-check-<data>.json]   # konta: aktywa, gotówka, zgodność z portalami
npm run typecheck
```

## Dane (`data/`)

- `operations.json` – wszystkie operacje (źródło prawdy). Pola: `id, date, portfolio, type, account, cashAccount?, ticker?, quantity?, price?, currency?, cashAmount, cashCurrency, fee?, tax?, note?, source, extId?`.
  - `cashAmount` ze znakiem, w walucie `cashCurrency` (kupno ujemne, sprzedaż/dywidenda/wpłata dodatnie, wypłata/podatek/opłata ujemne).
  - `type`: DEPOSIT, WITHDRAWAL, BUY, SELL, DIVIDEND, INTEREST, TAX, FEE, TRANSFER.
  - `account` = gdzie leży walor; `cashAccount` = skąd/dokąd płynie gotówka (gdy inne, np. obligacje kupione z konta „Gotówka”).
  - `source`: myfund (migracja), xtb, mbank, revolut, manual, reconcile.
- `instruments.json` – walory: `ticker, name, type, currency, riskCurrency?, source, tag?, aliases {xtb, mbank, revolut}`. `portfolio` = portfel, do którego walor zawsze należy, niezależnie od konta (akcje pojedynczych spółek → `ofens`; silnik dokłada parę przepływów, więc saldo konta w drugim portfelu się nie zmienia – `effectiveOperations` w `engine.ts`). `riskCurrency` = waluta, od której zależy wartość (grupowanie „Waluta” w Składzie); domyślnie złoto → USD, reszta → `currency`.
  - `source.kind`: `yahoo {symbol, divisor?}`, `gold {ounces}` (GC=F × USD/PLN z NBP), `bond {series}` (wzór z `bonds.json`), `manual` (ceny w `manual-prices.json`).
- `config.json` – portfele (`dlugo`, `ofens`), grupa `razem`, konta (z `brokerAccountNo` do rozpoznawania plików; `kind: "cash"` = konto bankowe z gotówką do inwestycji, w Rebalancingu widoczne także przy 0 zł), `goldSellSpreadPct`, `cashTag`.
- `model.json` – portfel wzorcowy per `scope`: wagi tagów (`target` %, `band` ± pp, bez `band` = reguła 5/25: min(5 pp, 25% wagi)). Grupa (`razem`) ma zamiast tagów `portfolios {dlugo: %, ofens: %}` – jej cele tagów = Σ waga portfela × waga tagu (`resolveTargets` w `rebalance.ts`). Próg `minTrade` w rebalancingu pomija transakcje poniżej kwoty i oddaje te pieniądze innym tagom.
- `broker-prices.json` – kursy z raportu brokera (import XTB czyta arkusz „Open Positions”: „Current price” = kurs sprzedaży, plus wartość/ilość w PLN, czyli z kursem walut XTB). Używane tylko dla kont tego brokera, od dnia raportu, przez `brokerPriceValidHours` (config, domyślnie 72 h) albo do dnia, w którym Yahoo ma nowszą sesję; potem automatycznie Yahoo. W Składzie kurs ma znaczek „XTB”.
- `bonds.json` – parametry serii obligacji skarbowych, CPI (r/r, GUS), stopa ref. NBP.
- `benchmarks.json` – definicje benchmarków.
- `export-instructions.md` – instrukcje eksportu z brokerów, wyświetlane w zakładce Import.
- `pit38.json` – ustawienia kalkulatora PIT-38 (tryb dnia podatkowego, ręczne włączenia/wyłączenia kont, odliczenia strat i straty sprzed historii). Tworzony przez UI PIT-38; jak reszta `data/` git-ignorowany.
- `raw/myfund/` – surowy zrzut z myfund (jednorazowa migracja, nie ruszać).

## Kod

- `src/engine/` – `engine.ts` (dzienne przeliczenie portfeli), `returns.ts` (TWR, MWR/XIRR), `rebalance.ts`, `bonds.ts`, `market.ts` (Yahoo, NBP, cache w `cache/`), `benchmarks.ts`, `tax.ts` (PIT-38 z księgi operacji: FIFO per konto+walor, dzień rozliczenia T+1/T+2, kurs NBP z dnia poprzedzającego, straty, dywidendy/WHT, złoto), `store.ts`. Testy podatkowe: `npm test` (`tax.test.ts`).
- `src/importers/` – parsery XTB (.xlsx), mBank eMakler (.csv cp1250), Revolut X (.csv) + wykrywanie duplikatów. Konto pliku: numer z pliku (`brokerAccountNo`) albo jedyne konto danego brokera; `cashAccount` konta = gdzie księgować gotówkę (Revolut → „Gotówka”).
- `src/server/index.ts` – API Hono (m.in. `GET /api/instrument/:portfel/:ticker` – dzienna historia wartości, wkładu netto i dywidend waloru; `GET /api/pit38[?force=1]` + `PUT /api/pit38/settings` – raport PIT-38 i jego ustawienia). `web/src/` – UI React + ECharts; zakładka **PIT-38** (`views/Pit38.tsx`, sekcja menu „Podatki”) liczy podatek z operacji, nie z plików brokera. Wspólny styl wykresów (kolory: wartość niebieska, wkład żółty ciągły, zysk zielony, kupno/sprzedaż zielone/czerwone kropki) – `web/src/chart.ts`; nowe wykresy budować na `timeBase`/`barBase` i `S`. Pełna historia notowań do wykresu kursu: `fetchYahooMax` (cache `cache/yahoo-max`).

## Częste zadania

- **„Wygeneruj raporty z portali” / aktualizacja danych z brokerów**: skill `.claude/skills/raporty-z-portali/SKILL.md` (otwórz XTB, mBank, Revolut X w przeglądarce, użytkownik się loguje, agent eksportuje i importuje). Instrukcja dla człowieka: `data/export-instructions.md`.
- **Ręczna operacja** (np. kupno złota): dopisz do `operations.json` z `source: "manual"` i unikalnym `id`; gdy pieniądze przyszły spoza portfela, dodaj też DEPOSIT tego samego dnia. Albo przez UI (Operacje → Dodaj).
- **Nowy walor z brokera** (import zgłasza „Nieznane walory”): dodaj wpis w `instruments.json` z `aliases.<broker>` = symbol z pliku, `source` (zwykle yahoo: LSE → `.L`, XETRA → `.DE`, GPW → `.WA`, krypto → `BTC-USD`), `currency` notowania i `tag`.
- **Co miesiąc CPI**: dopisz odczyt GUS (r/r, np. 103.2) do `bonds.json → cpi["RRRR-MM"]`. Bez tego EDO używa ostatniego znanego odczytu (ostrzeżenie „estimated”).
- **Zmiana stopy NBP**: dopisz `{date, rate}` do `bonds.json → nbpRef` (wpływa na DOR/ROR).
- **Nowa seria obligacji**: dopisz serię do `bonds.json → series` (firstRate, margin, typ) i walor `OSP_<SERIA>` z `source: {kind: "bond", series}`.
- **Saldo gotówki mBank IKE**: plik eMaklera nie ma wpłat – użyj „Uzgodnij saldo” (tworzy DEPOSIT/WITHDRAWAL z `source: "reconcile"`).
- **PIT-38 / rozliczenie roczne**: zakładka Podatki → PIT-38 liczy się z `operations.json` (nie z uploadu pliku). Najpierw zaimportuj raporty brokerów za dany rok. IKE/IKZE i obligacje są domyślnie wykluczone; zakres kont i tryb dnia podatkowego (auto/T+1/T+2/data) zmienisz w UI (zapis do `pit38.json`). Straty z księgi są przenoszone automatycznie (50% rocznie, 5 lat), straty sprzed historii wpisz ręcznie. Złoto fizyczne jest liczone osobno jako PIT-36 (reguła 6 mies.), a krypto jako osobne źródło (art. 30b) – nie mieszaj ich z papierami. Zasady i testy: `src/engine/tax.ts` + `npm test`.
- Po ręcznej zmianie plików w `data/` UI przelicza się przy następnym zapytaniu po zmianie przez API; po edycji ręcznej zrestartuj `npm run dev` albo kliknij „Odśwież ceny”.

## Uwagi

- Konta XTB i XTB IKZE pochodzą w całości z plików XTB (operacje myfund dla nich są pomijane w migracji – myfund miał niepełną gotówkę).
- Dywidendy „w drodze” z myfund są pomijane; dywidenda liczy się w dniu wypłaty.
- Złoto: wycena spot; dodatkowo „sprzedaż ≈” po spreadzie `goldSellSpreadPct`.
- TWR: dzienne stopy łańcuchowo, wpłaty na początek dnia, wypłaty na koniec. MWR: XIRR (bisekcja).
