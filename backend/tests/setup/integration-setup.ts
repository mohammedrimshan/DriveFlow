
import {
  beforeAll,
  beforeEach,
  afterAll,
} from "vitest";

import {
  connectTestDatabase,
  clearTestDatabase,
  disconnectTestDatabase,
} from "./test-database.js";

beforeAll(async () => {
  await connectTestDatabase();
});

beforeEach(async () => {
  await clearTestDatabase();
});

afterAll(async () => {
  try {
    await clearTestDatabase();
  } finally {
    await disconnectTestDatabase();
  }
});
