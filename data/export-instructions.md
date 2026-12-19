# Skąd pobrać pliki do importu

Instrukcje krok po kroku, jak pobrać z każdego brokera plik do importu. Kliknij instrukcję, żeby ją rozwinąć.

Rutyna przed rebalancingiem: pobierz pliki, wgraj każdy tutaj, przejrzyj podgląd, zapisz. Na koniec porównaj salda gotówki z brokerem (zakładka Skład).

Szybciej: napisz Claude „wygeneruj raporty z portali”. Otworzy XTB, mBank i Revolut X, Ty tylko się logujesz, a pliki pobierze i zaimportuje sam.

Zrzuty ekranu pochodzą z instrukcji importu myfund.pl (zapisane lokalnie w `web/public/guides/`, tylko do własnego użytku, poza gitem).

## XTB (konto zwykłe i IKZE) – plik .xlsx

[Oryginał instrukcji w myfund ↗](https://myfund.pl/index.php?raport=ImportFileGuides&importType=operations&importInstitution=xtb)

1. W xStation (przeglądarka) otwórz zakładkę **Historia konta**.
2. Kliknij **Eksport**. Gdy pokaże się okno **Historia raportów**, kliknij **Nowy raport**.

![Przycisk Eksport w Historii konta](/guides/xtb-2.png)
![Okno Historia raportów, przycisk Nowy raport](/guides/xtb-3.png)

3. Ustaw zakres dat **od początku** (np. 2006-01-01) do dziś.
4. Format: **Excel**. Kliknij **Eksportuj raport**.

![Okno Eksportuj historię: zakres dat, format Excel, Eksportuj raport](/guides/xtb-1.png)

5. W **Historii raportów** kliknij ikonę pobierania (zielona strzałka) przy nowym raporcie.
6. Powtórz dla drugiego konta (przełącz konto u góry xStation): osobny plik dla konta zwykłego i dla IKZE.

- Plik ma wszystko: kupna, sprzedaże, wpłaty, wypłaty, dywidendy, podatki, odsetki. Konto rozpoznaję po numerze w pliku.
- Duplikaty pomijam, więc zawsze możesz wgrać pełną historię.

## mBank eMakler (IKE) – transakcje, plik .csv

[Oryginał instrukcji w myfund ↗](https://myfund.pl/index.php?raport=ImportFileGuides&importType=operations&importInstitution=mBank)

1. Zaloguj się do mBanku i przejdź do **eMaklera** (rachunek IKE).
2. Otwórz zakładkę **Zlecenia**.
3. Po prawej wybierz **Transakcje** i ustaw zakres dat.
4. Kliknij **Pobierz listę** i wybierz **CSV**.

![eMakler: Transakcje i Pobierz listę](/guides/mbank-transakcje.png)

- eMakler daje historię najwyżej za **jeden rok** naraz. Starsze lata eksportuj osobno, rok po roku.
- Ten plik ma tylko kupna i sprzedaże.

## mBank eMakler (IKE) – wpłaty, wypłaty, dywidendy, plik .csv

[Oryginał instrukcji w myfund ↗](https://myfund.pl/index.php?raport=ImportFileGuides&importType=cash-flows&importInstitution=mBank)

1. W eMaklerze otwórz zakładkę **Zlecenia**.
2. Po prawej wybierz **Historia finansowa** i ustaw zakres dat (też maks. rok).
3. Kliknij **Pobierz listę** i wybierz **CSV**.

![eMakler: Historia finansowa i Pobierz listę](/guides/mbank-historia-finansowa.png)

- Import tego pliku jeszcze nie działa. Podeślij Claude jeden taki plik, a dopisze parser.
- Do tego czasu po imporcie transakcji użyj **Operacje → Uzgodnij saldo** dla konta „mBank IKE”.

## Revolut X – kryptowaluty, plik .csv

Kryptowaluty są na giełdzie **Revolut X** (osobno od zakładki Krypto w aplikacji Revolut). Eksport robisz na komputerze.

1. Otwórz [exchange.revolut.com](https://exchange.revolut.com/home), zaloguj się i kliknij **ikonę profilu** w prawym górnym rogu.
2. Wybierz **Wyciągi i dokumenty**.

![Revolut X – profil, Wyciągi i dokumenty](/guides/revolut-1.png)

3. Kliknij **Wyciąg z konta**.

![Revolut X – Wyciąg z konta](/guides/revolut-2.png)

4. Zaznacz format **CSV**.
5. W polu **Okres** wybierz **Własny**. Opcja „Od początku” obecnie kończy się błędem „Coś poszło nie tak”.
6. W polu **Data** kliknij pierwszy dzień (najwcześniejszy, jaki da się wybrać, np. 24 maj 2025), potem dzisiejszy dzień i **Gotowe**.

![Revolut X – CSV, okres Własny, daty](/guides/revolut-3.png)

![Revolut X – wybór zakresu dat](/guides/revolut-4.png)

7. Kliknij **Wygeneruj**.
8. Gdy pojawi się „Twój dokument jest gotowy”, kliknij **kliknij tutaj**. Pobierze się plik `revx-account-statement_….csv`.

![Revolut X – pobranie pliku](/guides/revolut-5.png)

- Wgraj plik tutaj. Aplikacja sama przypisze go do konta **Revolut** (portfel Ofensywny). Każdy zakup dostaje automatyczną wpłatę na konto „Gotówka”, tak jak w myfund.
- Duplikaty są pomijane, więc możesz zawsze eksportować cały okres.

## Ręcznie (złoto, obligacje, inne)

1. Otwórz zakładkę **Operacje** i kliknij **Dodaj operację**.
2. Albo napisz do Claude, np. „dodaj kupno 1 oz złota 2027-03-10 za 16 000 zł”.

- Obligacje skarbowe: wpisz tylko zakup (seria, data, liczba sztuk). Wartość i odsetki liczę sam. Raz w miesiącu Claude dopisuje CPI w `data/bonds.json`.
