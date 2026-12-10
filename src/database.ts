import { MongoClient } from "mongodb";

const uri = process.env.MONGODB_URI?.trim();
const databaseName = process.env.MONGODB_DB_NAME?.trim();

if (!uri || !databaseName) {
  throw new Error("Set MONGODB_URI and MONGODB_DB_NAME for the server.");
}

function createMongoClient(connectionString: string) {
  try {
    return new MongoClient(connectionString, {
      serverSelectionTimeoutMS: 5_000,
      waitQueueTimeoutMS: 5_000,
      socketTimeoutMS: 10_000,
    });
  } catch {
    throw new Error("Invalid MONGODB_URI. Check the Atlas connection string.");
  }
}

export const mongoClient = createMongoClient(uri);
export const database = mongoClient.db(databaseName);
