import os
import ast
import pandas as pd
from pymongo import MongoClient
from tqdm import tqdm
from dotenv import load_dotenv, find_dotenv
import certifi

load_dotenv()

MONGO_URI = os.environ["MONGO_URI"]
DB_NAME = "spotify"
CSV_PATH = "dataset.csv"     # шлях до завантаженого файлу з Kaggle
BATCH_SIZE = 5000

client = MongoClient(MONGO_URI, tlsCAFile=certifi.where())
db = client[DB_NAME]

# Перевіряємо чи підключення успішне
try:
    info = client.server_info()
    print(f"Підключення до MongoDB успішне: {info.get('ok', False)}")
except Exception as e:
    print(f"Помилка підключення до MongoDB: {e}")
    exit(1)

# Видаляємо колекцію якщо існує — для ідемпотентного повторного запуску
db["tracks_raw"].drop()

df = pd.read_csv(CSV_PATH)
print(f"Завантажуємо{len(df)} треків...")

# Приводимо типи
df["explicit"] = df["explicit"].astype(bool)

# Цілі числа
int_cols = ["popularity", "duration_ms", "key", "mode", "time_signature"]
for col in int_cols:
    df[col] = df[col].astype(int)

# Числа з плаваючою точкою
float_cols = [
    "danceability", "energy", "loudness", "speechiness",
    "acousticness", "instrumentalness", "liveness",
    "valence", "tempo"
]
for col in float_cols:
    df[col] = df[col].astype(float)

# Прибираємо записи, в яких немає виконавця або назви треку
query = df["artists"].isna() | df["track_name"].isna()
records = df[~query].to_dict("records")

# Завантажуємо батчами — вставка 114k документів однією операцією може впасти по пам'яті
for i in tqdm(range(0, len(records), BATCH_SIZE)):
    db["tracks_raw"].insert_many(records[i : i + BATCH_SIZE])

print(f"Завантажено документів:{db['tracks_raw'].count_documents({})}")
print(f"Приклад документа:")
print(db["tracks_raw"].find_one())
