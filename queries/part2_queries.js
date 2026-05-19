const { env } = require("process");
const dotenv = require("dotenv");
const { connectToMongo } = require("../utils/mongo_helper");

dotenv.config();

const MONGO_URI = env.MONGO_URI;
const DB_NAME = "spotify";

async function main() {
  const { client, db } = await connectToMongo(MONGO_URI, DB_NAME);

  try {
    // Party Tracks
    // danceability > 0.7 and energy > 0.7 and duration_sec between 3 and 5 minutes
    const partyTracks = await db
      .collection("tracks")
      .find({
        "audio_features.danceability": { $gt: 0.7 },
        "audio_features.energy": { $gt: 0.7 },
        "audio_features.duration_sec": { $gte: 3 * 60, $lte: 5 * 60 },
      })
      .toArray();
    console.log(`Found ${partyTracks.length} party tracks`);
    console.log(partyTracks.slice(0, 10).map((track) => track.track_name));
    console.log("\n");

    // Artists who have popular tracks
    // Artist is popular if they have at least 3 tracks and the minimum popularity of those tracks is 60% or higher.
    const popularArtists = await db
      .collection("tracks")
      .aggregate([
        { $unwind: "$artists" },
        {
          $group: {
            _id: "$artists",
            tracks: { $sum: 1 },
            min_popularity: { $min: "$popularity" },
            avg_popularity: { $avg: "$popularity" },
       
          },
        },
        {
            $set: {
              avg_popularity: { $round: ["$avg_popularity", 1] },
            },
          },
        {
          $match: {
            tracks: { $gte: 3 },
            min_popularity: { $gte: 60 },
          },
        },
        {
          $sort: {
            min_popularity: -1,
          },
        },
        {
          $limit: 20,
        },
      ])
      .toArray();

    console.log(`Found ${popularArtists.length} popular artists`);
    console.table(popularArtists);
    console.log("\n");

    // Unusual tracks: tempo > genre_mean + 2 * genre_stdDevPop
    const tempoOutliers = await db
      .collection("tracks")
      .aggregate([
        {
          $group: {
            _id: "$track_genre",
            avg_tempo: { $avg: "$audio_features.tempo" },
            std_tempo: { $stdDevPop: "$audio_features.tempo" },
            tracks: {
              $push: {
                _id: "$_id",
                track_name: "$track_name",
                popularity: "$popularity",
                artists: "$artists",
                audio_features: { tempo: "$audio_features.tempo" },
              },
            },
          },
        },
        {
          $addFields: {
            outlier_threshold: {
              $add: ["$avg_tempo", { $multiply: [2, "$std_tempo"] }],
            },
          },
        },
        {
          $project: {
            _id: 0,
            genre: "$_id",
            avg_tempo: { $round: ["$avg_tempo", 3] },
            outlier_threshold: { $round: ["$outlier_threshold", 3] },
            outlier_tracks: {
              $filter: {
                input: "$tracks",
                as: "t",
                cond: {
                  $gt: ["$$t.audio_features.tempo", "$outlier_threshold"],
                },
              },
            },
          },
        },
        { $sort: { genre: 1 } },
      ])
      .toArray();

    console.log(`Computed tempo outliers for ${tempoOutliers.length} genres`);
    for (const genre of tempoOutliers.slice(0, 5)) {
      console.log(
        `${genre.genre}: avg_tempo=${genre.avg_tempo}, threshold=${genre.outlier_threshold}, outliers=${genre.outlier_tracks.length}`,
      );
    }
    console.log("\n");

    // Tracks for work
    // loudness < -10 ,speechiness < 0.1), instrumentalness > 0.5   explicit 
    const workTracks = await db
      .collection("tracks")
      .find({
        "audio_features.loudness": { $lt: -10 },
        "audio_features.speechiness": { $lt: 0.1 },
        "audio_features.instrumentalness": { $gt: 0.5 },
      })
      .toArray();
  } finally {
    await client.close();
  }
}

main().catch(console.error);
