const { MongoClient } = require('mongodb');

const pingMongoNative = async () => {
  const uri = process.env.MONGODB_URI;
  if (!uri) {
    return {
      success: false,
      message: 'MONGODB_URI is not configured.',
      collections: [],
    };
  }

  const client = new MongoClient(uri);
  try {
    await client.connect();
    const db = client.db();
    await db.command({ ping: 1 });
    const collections = await db.listCollections().toArray();
    return {
      success: true,
      database: db.databaseName,
      collections: collections.map((c) => c.name),
    };
  } catch (err) {
    console.warn(`[MongoNative] Warning: Ping failed — ${err.message}`);
    return {
      success: false,
      message: err.message,
      collections: [],
    };
  } finally {
    await client.close().catch(() => {});
  }
};

module.exports = {
  pingMongoNative,
};
