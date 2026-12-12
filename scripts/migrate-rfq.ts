import { MongoClient } from "mongodb";
import { migrateRfqCollections } from "../src/lib/rfq-migration.server.ts";

const uri = process.env["MONGODB_URI"];
if (!uri) throw new Error("MONGODB_URI is not configured");
const client = new MongoClient(uri, { serverSelectionTimeoutMS: 10_000 });
try {
  await client.connect();
  await migrateRfqCollections(client.db(process.env["MONGODB_DB_NAME"] || "CaterX"));
  console.log("RFQ collections and invitation index are ready");
} finally {
  await client.close();
}
