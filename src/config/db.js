const { MongoClient, ServerApiVersion } = require('mongodb');

let client = globalThis._wedplanServerClient || null;
let dbInstance = globalThis._wedplanServerDb || null;
let connectPromise = globalThis._wedplanServerConnectPromise || null;
let indexesEnsured = globalThis._wedplanIndexesEnsured || false;

function isConfiguredUri(uri) {
  return Boolean(
    uri &&
      !uri.includes('<db_username>') &&
      !uri.includes('<db_password>') &&
      !uri.includes('<password>')
  );
}

async function connectDB() {
  if (dbInstance) {
    return dbInstance;
  }

  if (connectPromise) {
    return connectPromise;
  }

  const uri = process.env.MONGODB_URI;
  if (!isConfiguredUri(uri)) {
    throw new Error(
      'MONGODB_URI is missing or still contains placeholder credentials. Update .env with a valid MongoDB Atlas connection string.'
    );
  }

  const dbName = process.env.MONGODB_DB_NAME || 'wedplan';

  connectPromise = (async () => {
    if (!client) {
      client = new MongoClient(uri, {
        serverApi: {
          version: ServerApiVersion.v1,
          strict: false,
          deprecationErrors: true,
        },
        serverSelectionTimeoutMS: 10000,
        connectTimeoutMS: 10000,
        maxPoolSize: 10,
      });
      globalThis._wedplanServerClient = client;
    }

    await client.connect();
    dbInstance = client.db(dbName);
    globalThis._wedplanServerDb = dbInstance;

    if (!indexesEnsured) {
      indexesEnsured = true;
      globalThis._wedplanIndexesEnsured = true;
      // Create indexes in background so cold starts respond faster
      Promise.all([
        dbInstance.collection('services').createIndex({ status: 1, category: 1, createdAt: -1 }),
        dbInstance.collection('services').createIndex({ vendorId: 1 }),
        dbInstance.collection('bookings').createIndex({ customerId: 1, createdAt: -1 }),
        dbInstance.collection('bookings').createIndex({ vendorId: 1, createdAt: -1 }),
        dbInstance.collection('bookings').createIndex({ serviceId: 1, eventDate: 1 }),
        dbInstance.collection('transactions').createIndex({ vendorId: 1, createdAt: -1 }),
        dbInstance.collection('transactions').createIndex({ stripeSessionId: 1 }, { unique: true, sparse: true }),
      ]).catch((err) => {
        console.warn('Index setup notice:', err.message);
      });
    }

    return dbInstance;
  })().catch((err) => {
    connectPromise = null;
    globalThis._wedplanServerConnectPromise = null;
    throw err;
  });

  globalThis._wedplanServerConnectPromise = connectPromise;
  return connectPromise;
}

function getCollections(db) {
  return {
    users: db.collection('users'),
    accounts: db.collection('account'),
    sessions: db.collection('session'),
    services: db.collection('services'),
    bookings: db.collection('bookings'),
    transactions: db.collection('transactions'),
  };
}

async function closeDB() {
  if (client) {
    await client.close();
    client = null;
    dbInstance = null;
    indexesEnsured = false;
  }
}

module.exports = {
  connectDB,
  getCollections,
  isConfiguredUri,
  closeDB,
};
