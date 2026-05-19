# Spotify Tracks — NoSQL Project

Проєкт працює з датасетом [Spotify Tracks Dataset](https://www.kaggle.com/datasets/maharshipandya/-spotify-tracks-dataset) (~114 000 треків). Дані завантажуються у MongoDB Atlas, трансформуються в зручну вкладену структуру, а далі поверх колекції `tracks` виконуються запити та агрегації.

## Налаштування оточення

1. **Клонувати репозиторій** і покласти у корінь файл `dataset.csv` з Kaggle (sample на ~114k треків).

2. **Створити `.env`** у корені проєкту з рядком підключення до MongoDB Atlas:

   ```
   MONGO_URI=mongodb+srv://<user>:<password>@<cluster>/?retryWrites=true&w=majority
   ```

3. **Python-залежності** (для скрипта завантаження):

   ```bash
   python -m venv venv
   source venv/bin/activate
   pip install -r requirements.txt
   ```

4. **Node-залежності** (для скриптів трансформації та запитів):

   ```bash
   npm install
   ```

5. **Порядок запуску** — від чистої бази до результатів:

   ```bash
   # 1. Завантажуємо сирі дані з CSV у колекцію tracks_raw
   python scripts/01_load_data.py

   # 2. Трансформуємо tracks_raw -> tracks (вкладена схема, artists як масив, audio_features як обʼєкт)
   node scripts/02_transform.js

   # 3. Запити Частини 2 (find + aggregation)
   node queries/part2_queries.js

   # 4. Запити Частини 3 (аналітика через aggregation pipeline)
   node queries/part3_aggregations.js

   # 5. Частина 4 — побудова індексів та explain() до/після
   node queries/part4_indexes.js
   ```

   Скрипти `01_load_data.py` та `02_transform.js` ідемпотентні (дропають свою цільову колекцію перед записом), `part4_indexes.js` теж: на старті видаляє всі індекси, крім `_id_`, тому його можна запускати скільки завгодно разів.

## Схема даних

Після `scripts/02_transform.js` у колекції `spotify.tracks` зберігаються документи такого вигляду:

```json
{
  "_id": { "$oid": "69cf9875842453a5f5536f70" },
  "track_id": "1Cv1YLb4q0RzL6pybtaMLo",
  "track_name": "The Legend of Olog-hai, Pt. 1",
  "album_name": "Hellbound Glory",
  "track_genre": "acoustic",
  "explicit": false,
  "popularity": 31,
  "artists": ["The Bridge City Sinners"],
  "audio_features": {
    "danceability": 0.521,
    "energy": 0.624,
    "loudness": -7.234,
    "speechiness": 0.045,
    "acousticness": 0.812,
    "instrumentalness": 0.0,
    "liveness": 0.118,
    "valence": 0.392,
    "tempo": 182.379,
    "key": 5,
    "mode": 1,
    "time_signature": 4,
    "duration_sec": 198.4,
    "popularity_tier": "low"
  }
}
```

Ключові рішення по схемі:
- `artists` — масив рядків (у сирому CSV це один рядок з роздільником `;`, який ми розрізаємо в pipeline трансформації).
- `audio_features` — вкладений обʼєкт зі всіма аудіо-характеристиками; додатково тут лежить обчислюване поле `duration_sec` (з `duration_ms`) та категорія `popularity_tier` (`high`/`medium`/`low` за порогами 70 і 40).
- Сирі поля з CSV (`duration_ms`, `danceability`, `energy`, …) видаляються через `$unset` після проєкції, щоб не зберігати ту саму інформацію двічі.

## Відповіді на теоретичні питання

1. Чому аудіо-характеристики винесені в окремий обʼєкт `audio_features`, а не зберігаються плоско? Коли таке вкладення вигідне, а коли створює проблеми?
    На мою думку це базовий принцип нормалізації, якщо доведеться оптимізувати запити, можна вибрати не повертати цей цілий обʼєкт замість кодного окремого поля. Також на мою думку такий формат легше читається. Це може бути проблемою якщо ми часто читаємо якесь поле в цьому обʼєкті, займає трошки більше часу знайти його.

2. Чому виконавці зберігаються як масив, а не як рядок? Які запити стають простішими?
    Будь-який пошук по виконавцям стає легшим, також в цілому не дуже логічно зберігати списки як стрінг, потребує менше зусиль для аналізу, та оптимізує реквести. Конкретний приклад: у Частині 2 запит "виконавці з популярними треками" робить `$unwind: "$artists"` і потім групує - це працює, тому що поле вже масив.

3. Що таке `$out` і чим він відрізняється від `$merge`? Коли використовувати кожен?
    `$out` створює або замінює колекцію, `$merge` додає документи у вже існуючу (upsert по ключу). Я так розумію основне обмеження аута - це те що він не може працювати з шардованими колекціями. У `scripts/02_transform.js` я використовую `$out`, бо ми кожен раз будуємо колекцію `tracks` з нуля.

4. Для чого використовується інструкція `$unwind`?
    `$unwind` використовується для "розгортання" масиву у вкладеному документі: на кожен елемент масиву створюється окремий документ, у якому це поле вже містить не масив, а одне його значення. Це потрібно, коли треба групувати, сортувати, фільтрувати або рахувати агрегати по окремих елементах масиву (у нас — щоб порахувати статистику по кожному виконавцю окремо, а не по треку).

5. Чим `$stdDevPop` відрізняється від `$stdDevSamp`?
    Обидва оператори рахують стандартне відхилення, але по різних формулах:
    - `$stdDevPop` — відхилення для генеральної сукупності, у знаменнику стоїть n (кількість значень).
    - `$stdDevSamp` — це відхилення для вибірки, у знаменнику n - 1.

6. У запиті 1 (Частина 3) ми фільтруємо виконавців, у яких менше 5 треків. Як зміниться результат, якщо знизити поріг до 1? А що станеться, якщо вибирати виконавців із більш ніж 50 треками?
    Якщо знизити поріг до 1, у топ потраплять виконавці лише з одним або двома треками, які випадково мають дуже високу популярність. Такі артисти можуть випадково витіснити відомих виконавців з рейтингу. Результат стане шумним і не репрезентативним: ми побачимо не справді популярних артистів, а статистичні викиди.

    Якщо підняти поріг до більш ніж 50 треків, у вибірку потраплять виключно виконавці які мають багато пісень. У них середня популярність зазвичай нижча, бо серед великої кількості треків майже завжди є багато менш популярних. Тому топ стане трохи більш стабільним, але середні значення популярності будуть нижчі, ніж при порозі 5, і ми втратимо багатьох справді популярних сучасних виконавців з меншою кількістю треків у датасеті.

    Компромісним значенням може бути 5–20 (це все ще реалістичне значення треків для реального виконавця, тому багато молодих музикантів все ще попадуть в топ, але не занадто мале щоб стати шумним).

7. У запиті 3 (Частина 3) ми фільтруємо жанри з менше ніж 100 треками. Чи зміниться результат, якщо знизити поріг до 50?
    У нашому датасеті Spotify кожен жанр представлений 1000 треками, тому фільтр у 100 чи 50 треків на практиці не відсіює жодного жанру. Цей фільтр потрібен більше як захист на випадок, якщо в датасеті зустрінеться жанр з дуже малою кількістю треків — при малій вибірці середні значення danceability/energy/valence стають нестабільними, і випадковий жанр з кількох десятків треків може опинитись у топі через статистичний шум.

    Якщо в датасеті присутні жанри з маленькою кількістю пісень, то можливо вони будуть вище таких мастодонтів як `kids` або `chicago-house`.

## Частина 4 — аналіз індексів

### Завдання 1. `track_genre = "pop"` + `danceability ≥ 0.7`, сортування за `popularity ↓`

**До індексу** — `winningPlan.stage = COLLSCAN`, окрема стадія `SORT` у памʼяті:

```text
Before index:
{
  stage: 'SORT',
  indexName: null,
  nReturned: 354,
  totalKeysExamined: 0,
  totalDocsExamined: 113999,
  executionTimeMillis: 84
}
```

Створюємо складений індекс за правилом **ESR** (Equality -> Sort -> Range):

```js
db.tracks.createIndex(
  { track_genre: 1, popularity: -1, "audio_features.danceability": 1 },
  { name: "genre_pop_dance_idx" }
);
```

**Після індексу** — `IXSCAN` → `FETCH`, без окремого `SORT`:

```text
After index:
{
  stage: 'FETCH',
  indexName: 'genre_pop_dance_idx',
  nReturned: 354,
  totalKeysExamined: 412,
  totalDocsExamined: 354,
  executionTimeMillis: 2
}
```

Що змінилося:
- `totalDocsExamined`: **113 999 → 354** (читаємо тільки ті документи, що реально повертаємо).
- `executionTimeMillis`: **84 мс → 2 мс** (~42× швидше).
- Стадія `SORT` зникла повністю — індекс уже відсортований по `popularity: -1` у потрібному напрямку, тому Mongo просто йде по ключах в правильному порядку.

**Як я бачу, що індекс використовується:** `indexName: "genre_pop_dance_idx"` у плані, `totalKeysExamined ≈ nReturned`, `totalDocsExamined ≪ розмір колекції`, відсутність окремої стадії `SORT`.

### Завдання 2. Складений індекс для "музики для роботи"

Типовий запит — інструментальна тиха музика без дорослого контенту:

```js
db.tracks.find({
  "audio_features.instrumentalness": { $gte: 0.7 },
  "audio_features.speechiness": { $lte: 0.1 },
  explicit: false,
});
```

**До індексу** (з усіх кастомних індексів є лише `genre_pop_dance_idx`, який тут не підходить) — `COLLSCAN`:

```text
Before index:
{
  stage: 'COLLSCAN',
  indexName: null,
  nReturned: 13557,
  totalKeysExamined: 0,
  totalDocsExamined: 113999,
  executionTimeMillis: 132
}
```

Створюємо індекс за ESR (`explicit` — equality, далі діапазони):

```js
db.tracks.createIndex(
  { explicit: 1, "audio_features.instrumentalness": 1, "audio_features.speechiness": 1 },
  { name: "work_music_idx" }
);
```

**Після індексу:**

```text
Plan for work-music query:
{
  stage: 'FETCH',
  indexName: 'work_music_idx',
  nReturned: 13557,
  totalKeysExamined: 13844,
  totalDocsExamined: 13557,
  executionTimeMillis: 32
}
```

Прискорення скромніше (`132 → 32 мс`), але `COLLSCAN` зник, `totalDocsExamined` дорівнює рівно кількості реально повернутих документів, і у плані видно `indexName: "work_music_idx"` отже індекс точно використовується.

### Завдання 3. Чи є запит покривним?

```js
db.tracks.find({ track_genre: "pop", popularity: { $gte: 70 } });
```

**Ні, у такому вигляді запит НЕ покривний.**

**Без проєкції:**

```text
Without projection (expect FETCH stage, not covered):
{
  stage: 'FETCH',
  indexName: 'genre_pop_dance_idx',
  nReturned: 317,
  totalKeysExamined: 317,
  totalDocsExamined: 317,
  executionTimeMillis: 0
}
```

У плані є `FETCH`, і `totalDocsExamined = 317` (а не 0) — значить, Mongo змушена ходити до документа за повним вмістом.

**Чому так:**
- Індекс із Завдання 1 містить лише три поля: `track_genre`, `popularity`, `audio_features.danceability`.
- Запит фільтрує по `track_genre` (рівність) і `popularity` (діапазон) — обидва поля в індексі, тому фільтрація відбувається по `IXSCAN`.
- але без проєкції MongoDB має повернути **повний документ** а в індексі немає всіх полів, тому після `IXSCAN` обовʼязково додається `FETCH`, який читає документ з диска.

**Як зробити запит покривним** — обмежити проєкцію полями індексу і вимкнути `_id`:

```js
db.tracks.find(
  { track_genre: "pop", popularity: { $gte: 70 } },
  { _id: 0, track_genre: 1, popularity: 1 }
);
```

```text
With projection { _id: 0, track_genre: 1, popularity: 1 } (expect PROJECTION_COVERED, no FETCH):
{
  stage: 'PROJECTION_COVERED',
  indexName: 'genre_pop_dance_idx',
  nReturned: 317,
  totalKeysExamined: 317,
  totalDocsExamined: 0,
  executionTimeMillis: 0
}
```

Тепер у плані `PROJECTION_COVERED` замість `FETCH`, і `totalDocsExamined = 0` — Mongo взагалі не зверталась до документів, увесь результат зібрався з ключів індексу.
