const { env } = require("process");
const dotenv = require("dotenv");
const { connectToMongo } = require("../utils/mongo_helper");

dotenv.config();

const MONGO_URI = env.MONGO_URI;
const DB_NAME = "spotify";

function summarize(plan) {
  const winning = plan.queryPlanner?.winningPlan;
  const exec = plan.executionStats ?? {};
  return {
    stage: winning?.stage ?? winning?.inputStage?.stage,
    indexName:
      winning?.inputStage?.indexName ??
      winning?.inputStage?.inputStage?.indexName ??
      null,
    nReturned: exec.nReturned,
    totalKeysExamined: exec.totalKeysExamined,
    totalDocsExamined: exec.totalDocsExamined,
    executionTimeMillis: exec.executionTimeMillis,
  };
}

async function main() {
  const { client, db } = await connectToMongo(MONGO_URI, DB_NAME);
  const tracks = db.collection("tracks");

  try {
    // Reset: drop every non-_id index so the script is idempotent
    // and "before index" measurements are always done on a clean collection.
    const existingIndexes = await tracks.indexes();
    for (const idx of existingIndexes) {
      if (idx.name === "_id_") continue;
      await tracks.dropIndex(idx.name);
      console.log(`Dropped existing index: ${idx.name}`);
    }

    console.log("filter + sort, before and after indexing");

    const task1Filter = {
      track_genre: "pop",
      "audio_features.danceability": { $gte: 0.7 },
    };
    const task1Sort = { popularity: -1 };

    const planBefore = await tracks
      .find(task1Filter)
      .sort(task1Sort)
      .explain("executionStats");
    console.log("Before index:");
    console.log(summarize(planBefore));

    // ESR rule: Equality -> Sort -> Range
    // track_genre (E), popularity (S, desc to match sort), danceability (R)
    const task1IndexName = await tracks.createIndex(
      {
        track_genre: 1,
        popularity: -1,
        "audio_features.danceability": 1,
      },
      { name: "genre_pop_dance_idx" },
    );
    console.log(`Created index: ${task1IndexName}`);

    const task1PlanAfter = await tracks
      .find(task1Filter)
      .sort(task1Sort)
      .explain("executionStats");
    console.log("After index:");
    console.log(summarize(task1PlanAfter));
    console.log("\n");
    // Compound index for "music for work" queries
    const task2Filter = {
      "audio_features.instrumentalness": { $gte: 0.7 },
      "audio_features.speechiness": { $lte: 0.1 },
      explicit: false,
    };

    const task2BeforeIndex = await tracks
      .find(task2Filter)
      .explain("executionStats");
    console.log("Before index:");
    console.log(summarize(task2BeforeIndex));
    console.log("\n");

    // ESR: explicit (E), then ranges on the other two
    const task2IndexName = await tracks.createIndex(
      {
        explicit: 1,
        "audio_features.instrumentalness": 1,
        "audio_features.speechiness": 1,
      },
      { name: "work_music_idx" },
    );
    console.log(`Created index: ${task2IndexName}`);

    const task2PlanAfter = await tracks
      .find(task2Filter)
      .explain("executionStats");
    console.log("Plan for work-music query:");
    console.log(summarize(task2PlanAfter));
    console.log("\n");

    // Covered query check
    const task3Filter = { track_genre: "pop", popularity: { $gte: 70 } };

    const task3PlanNoProj = await tracks
      .find(task3Filter)
      .explain("executionStats");
    console.log("Without projection:");
    console.log(summarize(task3PlanNoProj));

    const task3Projection = { _id: 0, track_genre: 1, popularity: 1 };
    const task3PlanProjected = await tracks
      .find(task3Filter)
      .project(task3Projection)
      .explain("executionStats");
    console.log("With projection:");
    console.log(summarize(task3PlanProjected));
    console.log("\n");
  } finally {
    await client.close();
  }
}

main().catch(console.error);
