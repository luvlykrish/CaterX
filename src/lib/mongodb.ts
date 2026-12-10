import { Db, MongoClient } from "mongodb";

let client: MongoClient | undefined;
let db: Db | undefined;

export async function getMongoDb(): Promise<Db> {
  if (db) return db;
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error("MONGODB_URI is not configured");
  client = new MongoClient(uri);
  await client.connect();
  db = client.db(process.env.MONGODB_DB_NAME || "CaterX");
  return db;
}
