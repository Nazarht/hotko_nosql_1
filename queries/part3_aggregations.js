const { env } = require("process");
const dotenv = require("dotenv");
const { connectToMongo } = require("../utils/mongo_helper");

dotenv.config();

const MONGO_URI = env.MONGO_URI;
const DB_NAME = "spotify";

async function main() {
  const { client, db } = await connectToMongo(MONGO_URI, DB_NAME);

  try {
    // Top 10 artists by average popularity (>= 5 tracks)
    const topArtists = await db
      .collection("tracks")
      .aggregate([
        { $unwind: "$artists" },
        {
          $group: {
            _id: "$artists",
            tracks: { $sum: 1 },
            avg_popularity: { $avg: "$popularity" },
          },
        },
        { $match: { tracks: { $gte: 5 } } },
        {
          $project: {
            _id: 0,
            artist: "$_id",
            tracks: 1,
            avg_popularity: { $round: ["$avg_popularity", 2] },
          },
        },
        { $sort: { avg_popularity: -1 } },
        { $limit: 10 },
      ])
      .toArray();

    console.log("Top 10 artists by average popularity");
    console.table(topArtists);

    // Track distribution by mood (valence + energy)
    // valence/energy are in [0, 1]; threshold 0.5 splits high/low
    const moodDistribution = await db
      .collection("tracks")
      .aggregate([
        {
          $addFields: {
            mood: {
              $switch: {
                branches: [
                  {
                    case: {
                      $and: [
                        { $gte: ["$audio_features.valence", 0.5] },
                        { $gte: ["$audio_features.energy", 0.5] },
                      ],
                    },
                    then: "happy",
                  },
                  {
                    case: {
                      $and: [
                        { $lt: ["$audio_features.valence", 0.5] },
                        { $gte: ["$audio_features.energy", 0.5] },
                      ],
                    },
                    then: "angry",
                  },
                  {
                    case: {
                      $and: [
                        { $gte: ["$audio_features.valence", 0.5] },
                        { $lt: ["$audio_features.energy", 0.5] },
                      ],
                    },
                    then: "calm",
                  },
                  {
                    case: {
                      $and: [
                        { $lt: ["$audio_features.valence", 0.5] },
                        { $lt: ["$audio_features.energy", 0.5] },
                      ],
                    },
                    then: "sad",
                  },
                ],
                default: "unknown",
              },
            },
          },
        },
        {
          $group: {
            _id: "$mood",
            count: { $sum: 1 },
          },
        },
        {
          $project: {
            _id: 0,
            mood: "$_id",
            count: 1,
          },
        },
        { $sort: { count: -1 } },
      ])
      .toArray();

    console.log("Track distribution by mood");
    console.table(moodDistribution);

    // Most danceable genre (>= 100 tracks)
    const danceableGenres = await client.db("spotify").collection("tracks")
      .collection("tracks")
      .aggregate([
        {
          $group: {
            _id: "$track_genre",
            tracks: { $sum: 1 },
            avg_danceability: { $avg: "$audio_features.danceability" },
            avg_energy: { $avg: "$audio_features.energy" },
            avg_valence: { $avg: "$audio_features.valence" },
          },
        },
        { $match: { tracks: { $gte: 100 } } },
        {
          $project: {
            _id: 0,
            genre: "$_id",
            tracks: 1,
            avg_danceability: { $round: ["$avg_danceability", 3] },
            avg_energy: { $round: ["$avg_energy", 3] },
            avg_valence: { $round: ["$avg_valence", 3] },
          },
        },
        { $sort: { avg_danceability: -1 } },
        { $limit: 10 },
      ])
      .toArray();

    console.log("Most danceable genres (>= 100 tracks)");
    console.table(danceableGenres);
  } finally {
    await client.close();
  }
}

main().catch(console.error);
