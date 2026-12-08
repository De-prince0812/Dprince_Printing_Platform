import mongoose from "mongoose";
import { randomBytes } from "node:crypto";

// ASSUMPTION: the connection string is in one of these variables.
// If your project uses another name, change this ONE list.
const CONNECTION_VARIABLES = ["MONGODB_URI", "MONGO_URI", "DATABASE_URL"];

// Only a database with this exact name shape may be used or dropped.
const TEST_DATABASE_PATTERN = /^dprince_test_[0-9a-f]{12}$/;

const assertTestDatabase = () => {
  const name = mongoose.connection.name;
  if (!TEST_DATABASE_PATTERN.test(name)) {
    throw new Error(`Refusing to continue: "${name}" is not a throwaway test database.`);
  }
};

// Connect to a brand-new, randomly named test database.
export const connectTestDatabase = async () => {
  // Load .env the same way the server does (ignored if not installed).
  try {
    await import("dotenv/config");
  } catch {
    /* no dotenv: rely on the environment */
  }

  const variable = CONNECTION_VARIABLES.find((name) => process.env[name]);
  if (!variable) {
    throw new Error(
      `No MongoDB connection string found. Looked for: ${CONNECTION_VARIABLES.join(", ")}.`
    );
  }

  // The dbName option replaces whatever database the string names.
  const dbName = `dprince_test_${randomBytes(6).toString("hex")}`;
  await mongoose.connect(process.env[variable], {
    dbName,
    serverSelectionTimeoutMS: 15000,
  });

  assertTestDatabase();
  return dbName;
};

// Build the indexes (including unique ones) before a test relies on them.
export const buildIndexes = async (...models) => {
  for (const model of models) await model.init();
};

// Delete the throwaway database and disconnect. Call from after().
export const dropTestDatabase = async () => {
  assertTestDatabase();
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
};