import { Db, MongoClient } from "mongodb";

let dbPromise: Promise<Db> | undefined;

export function getMongoDb(): Promise<Db> {
  dbPromise ??= connect().catch((error) => {
    dbPromise = undefined;
    throw error;
  });
  return dbPromise;
}

async function connect(): Promise<Db> {
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error("MONGODB_URI is not configured");
  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 10_000 });
  await client.connect();
  return client.db(process.env.MONGODB_DB_NAME || "CaterX");
}
