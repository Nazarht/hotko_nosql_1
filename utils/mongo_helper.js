const { MongoClient } = require("mongodb");

async function connectToMongo(MONGO_URI, DB_NAME) {
    const client = new MongoClient(MONGO_URI);
    await client.connect();
    const db = client.db(DB_NAME);
    return { client, db };
  }

module.exports = { connectToMongo };