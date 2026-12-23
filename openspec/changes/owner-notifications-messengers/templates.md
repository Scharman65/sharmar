# Шаблоны WhatsApp для владельцев (черновик для подачи в Meta)

Категория у всех: **Utility** (служебные). Никакой рекламы, приветствий «Привет, {{имя}}» и контактов гостя до оплаты.
Языки шаблонов: `en`, `ru`, `sr`. Тексты для Черногории — латиницей; в Meta нет отдельного кода для черногорского,
ближайший поддерживаемый — сербский (`sr`). Язык владельца `me` → шаблон `sr`.

Кнопка — «Посетить сайт» с переменной в конце адреса. База адреса фиксируется при подаче шаблона,
поэтому для прода база `https://sharmar.me/`, а переменная — остаток пути (`ru/owner/<токен>`).
Для проверки на стенде нужен отдельный адрес (предложение: `staging.sharmar.me` → ветка Preview) и копии
двух шаблонов с суффиксом `_test`.

Подвал у всех: `Sharmar`. Переменные — по порядку, без пропусков; к каждой при подаче нужен пример.

## 1. `owner_new_request` — новая заявка (режим запроса)
Переменные: {{1}} лодка, {{2}} дата и время, {{3}} гостей, {{4}} номер заявки, {{5}} ответить до.
Кнопка: «Открыть заявку» / «Open request» / «Otvori zahtjev» → `https://sharmar.me/{{1}}` (`ru/owner/<токен>`).

- **ru:** Новая заявка на бронирование: {{1}}.
  Дата: {{2}}.
  Гостей: {{3}}.
  Номер заявки: {{4}}.
  Ответьте до {{5}}, иначе заявка закроется автоматически. Контакты гостя откроются после оплаты.
- **en:** New booking request: {{1}}.
  Date: {{2}}.
  Guests: {{3}}.
  Request number: {{4}}.
  Please reply by {{5}}, otherwise the request closes automatically. Guest contact details are shared after payment.
- **sr:** Novi zahtjev za rezervaciju: {{1}}.
  Datum: {{2}}.
  Broj gostiju: {{3}}.
  Broj zahtjeva: {{4}}.
  Odgovorite do {{5}}, inače se zahtjev automatski zatvara. Kontakt gosta biće dostupan nakon plaćanja.

Пример: Beneteau Oceanis 46 · 29.12.2026, 10:00–16:00 · 4 · SH-A050A90F · 24.12.2026, 14:38.

## 2. `owner_request_reminder` — напоминание о сроке ответа
Переменные: {{1}} лодка, {{2}} дата, {{3}} номер, {{4}} ответить до. Кнопка как в №1.

- **ru:** Заявка {{3}} на {{1}} ({{2}}) всё ещё ждёт вашего ответа. Срок — до {{4}}.
- **en:** Request {{3}} for {{1}} ({{2}}) is still waiting for your reply. Deadline: {{4}}.
- **sr:** Zahtjev {{3}} za {{1}} ({{2}}) još čeka vaš odgovor. Rok: {{4}}.

## 3. `owner_booking_paid` — бронь оплачена (после этапа 3, Dodo)
Переменные: {{1}} лодка, {{2}} дата, {{3}} номер, {{4}} сумма, которую гость платит владельцу.
Кнопка: «Открыть бронь» / «Open booking» / «Otvori rezervaciju» → `https://sharmar.me/{{1}}`.

- **ru:** Бронь {{3}} оплачена: {{1}}, {{2}}. Гость оплатит вам во время поездки {{4}}. Контакты гостя — на странице брони.
- **en:** Booking {{3}} is paid: {{1}}, {{2}}. The guest pays you {{4}} during the trip. Guest contacts are on the booking page.
- **sr:** Rezervacija {{3}} je plaćena: {{1}}, {{2}}. Gost vam plaća {{4}} tokom vožnje. Kontakt gosta je na stranici rezervacije.

## 4. `owner_trip_confirm` — подтверждение выхода за 24 часа
Переменные: {{1}} лодка, {{2}} дата и время, {{3}} номер.
Кнопка: «Ответить» / «Reply» / «Odgovori» → `https://sharmar.me/{{1}}` (`ru/trip/<токен>`).

- **ru:** Поездка по оплаченной брони {{3}}: {{1}}, {{2}}. Пожалуйста, подтвердите выход или сообщите о проблеме.
- **en:** Paid booking {{3}}: {{1}}, {{2}}. Please confirm the trip or report a problem.
- **sr:** Plaćena rezervacija {{3}}: {{1}}, {{2}}. Molimo potvrdite polazak ili prijavite problem.

## 5. `owner_guest_cancelled` — гость отменил
Переменные: {{1}} лодка, {{2}} дата, {{3}} номер. Без кнопки.

- **ru:** Гость отменил поездку {{3}}: {{1}}, {{2}}. Это время в календаре лодки снова свободно.
- **en:** The guest cancelled trip {{3}}: {{1}}, {{2}}. This time is free again in the boat's calendar.
- **sr:** Gost je otkazao vožnju {{3}}: {{1}}, {{2}}. Ovo vrijeme je ponovo slobodno u kalendaru plovila.
