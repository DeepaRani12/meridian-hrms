export const APPROVED_SHIFT_TEST_DATABASE = 'shashwat_hrms_shift_workflow_test';

export function parseApprovedTestMongoUri(uri) {
  if (typeof uri !== 'string' || !uri.trim()) {
    throw new Error('HRMS_TEST_MONGO_URI is required for the shift workflow integration test.');
  }

  let parsed;
  try {
    parsed = new URL(uri);
  } catch {
    throw new Error('HRMS_TEST_MONGO_URI is not a valid MongoDB connection URI.');
  }

  if (!['mongodb:', 'mongodb+srv:'].includes(parsed.protocol)) {
    throw new Error('HRMS_TEST_MONGO_URI must use a MongoDB URI scheme.');
  }

  let databaseName;
  try {
    databaseName = decodeURIComponent(parsed.pathname.replace(/^\//, ''));
  } catch {
    throw new Error('HRMS_TEST_MONGO_URI has an invalid database path.');
  }

  if (!databaseName) throw new Error('HRMS_TEST_MONGO_URI must include a database name.');
  if (databaseName !== APPROVED_SHIFT_TEST_DATABASE) {
    throw new Error(`The integration test only permits the ${APPROVED_SHIFT_TEST_DATABASE} database.`);
  }
  if (!parsed.hostname) throw new Error('HRMS_TEST_MONGO_URI must include a MongoDB host.');

  return { uri, databaseName };
}

export function assertApprovedTestDatabase(connection) {
  const databaseName = connection?.db?.databaseName;
  if (connection?.readyState !== 1 || databaseName !== APPROVED_SHIFT_TEST_DATABASE) {
    throw new Error(`Database safety check failed; expected active database ${APPROVED_SHIFT_TEST_DATABASE}.`);
  }
  return true;
}

export function assertReplicaSetTransactionCapability(hello) {
  if (!hello?.setName || hello.isWritablePrimary !== true || !Number.isFinite(hello.logicalSessionTimeoutMinutes) || !Number.isFinite(hello.maxWireVersion) || hello.maxWireVersion < 7) {
    throw new Error('The configured test MongoDB server must be a transaction-capable replica set.');
  }
  return true;
}

async function listApplicationCollections(db) {
  const collections = await db.listCollections({}, { nameOnly: true }).toArray();
  return collections.filter(({ name }) => !name.startsWith('system.'));
}

export async function captureEmptyTestDatabaseState(connection) {
  assertApprovedTestDatabase(connection);
  const collections = await listApplicationCollections(connection.db);
  const counts = await Promise.all(collections.map(async ({ name }) => ({
    name,
    count: await connection.db.collection(name).countDocuments(),
    indexNames: (await connection.db.collection(name).indexes()).map((index) => index.name),
  })));
  const occupied = counts.filter(({ count }) => count > 0);
  if (occupied.length) {
    const details = occupied.map(({ name, count }) => `${name} (${count} documents)`).join(', ');
    throw new Error(`The approved test database must contain no documents before testing. Non-empty collections: ${details}.`);
  }
  return {
    databaseName: APPROVED_SHIFT_TEST_DATABASE,
    collections: counts.map(({ name, indexNames }) => ({ name, indexNames })),
  };
}

export async function runApprovedTestDatabaseWrite(connection, write) {
  assertApprovedTestDatabase(connection);
  return write();
}

export async function cleanupApprovedTestDatabase(connection, initialState) {
  assertApprovedTestDatabase(connection);
  if (initialState?.databaseName !== APPROVED_SHIFT_TEST_DATABASE || !Array.isArray(initialState.collections)) {
    throw new Error('Cleanup requires a valid snapshot of the approved test database.');
  }

  const initialCollections = new Map(initialState.collections.map(({ name, indexNames = [] }) => [name, new Set(indexNames)]));
  const currentCollections = await listApplicationCollections(connection.db);
  for (const { name } of currentCollections) {
    const baselineIndexes = initialCollections.get(name);
    if (!baselineIndexes) {
      await runApprovedTestDatabaseWrite(connection, () => connection.db.dropCollection(name));
      continue;
    }

    // Every pre-existing collection was verified empty before the test began.
    await runApprovedTestDatabaseWrite(connection, () => connection.db.collection(name).deleteMany({}));
    const indexes = await connection.db.collection(name).indexes();
    for (const index of indexes) {
      if (index.name !== '_id_' && !baselineIndexes.has(index.name)) {
        await runApprovedTestDatabaseWrite(connection, () => connection.db.collection(name).dropIndex(index.name));
      }
    }
  }
}
