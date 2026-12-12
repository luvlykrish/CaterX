import { MongoClient } from "mongodb";
import { expireRfqs } from "../src/lib/rfq-expiry.server.ts";

const uri = process.env["MONGODB_URI"];
if (!uri) throw new Error("MONGODB_URI is not configured");
const client = new MongoClient(uri, { serverSelectionTimeoutMS: 10_000 });
try {
  await client.connect();
  const count = await expireRfqs(client.db(process.env["MONGODB_DB_NAME"] || "CaterX"));
  console.log(`Expired ${count} RFQ(s)`);
} finally {
  await client.close();
}
