const { env } = require("process");
const dotenv = require("dotenv");
const { connectToMongo } = require("../utils/mongo_helper");

dotenv.config();

const MONGO_URI = env.MONGO_URI;
const DB_NAME = "spotify";

async function main() {
  const { client, db } = await connectToMongo(MONGO_URI, DB_NAME);

  try {
    if ((await db.listCollections({ name: "tracks" }).toArray()).length > 0) {
      console.log(`Dropping tracks collection...`);
      await db.dropCollection("tracks");
    }

    console.log(`Aggregating tracks...`);

    const aggregatedTracks = await db.collection("tracks_raw").aggregate([
      // Project
      {
        $project: {
          track_id: 1,
          track_name: 1,
          album_name: 1,
          explicit: 1,
          popularity: 1,
          duration_ms: 1,
          track_genre: 1,
          artists: {
            $map: {
              input: { $split: ["$artists", ";"] },
              as: "name",
              in: { $trim: { input: "$$name" } },
            },
          },
          audio_features: {
            danceability: "$danceability",
            energy: "$energy",
            loudness: "$loudness",
            speechiness: "$speechiness",
            acousticness: "$acousticness",
            instrumentalness: "$instrumentalness",
            liveness: "$liveness",
            valence: "$valence",
            tempo: "$tempo",
            key: "$key",
            mode: "$mode",
            time_signature: "$time_signature",
            duration_sec: {
              $round: [{ $multiply: ["$duration_ms", 0.001] }, 1],
            },
            popularity_tier: {
              $switch: {
                branches: [
                  { case: { $gte: ["$popularity", 70] }, then: "high" },
                  {
                    case: {
                      $and: [
                        { $gte: ["$popularity", 40] },
                        { $lt: ["$popularity", 70] },
                      ],
                    },
                    then: "medium",
                  },
                  { case: { $lt: ["$popularity", 40] }, then: "low" },
                ],
                default: "unknown",
              },
            },
          },
        },
      },

      // Drop old fields
      {
        $unset: [
          "duration_ms",
          "danceability",
          "energy",
          "loudness",
          "speechiness",
          "acousticness",
          "instrumentalness",
          "liveness",
          "valence",
          "tempo",
          "key",
          "mode",
          "time_signature",
        ],
      },
      {
        $out: {
          db: DB_NAME,
          coll: "tracks"
        },
      }
    ]).toArray();

    const tracks = db.collection("tracks");
    console.log(`Inserted ${await tracks.countDocuments()} tracks into the collection`);
    console.log(`Example document:`, await tracks.findOne());
  } finally {
    await client.close();
  }
}

main().catch(console.error);
