const sqlite3 = require('sqlite3').verbose();
const path = require('path');

const dbPath = path.resolve(process.env.SQLITE_DB_PATH || './parking_relational.sqlite');

let sqliteStatus = 'disconnected';

const db = new sqlite3.Database(dbPath, (err) => {
  if (err) {
    sqliteStatus = 'disconnected';
    console.warn(`[SQLite] Warning: Failed to open database — ${err.message}`);
  } else {
    sqliteStatus = 'connecting';
  }
});

const getSQLiteStatus = () => sqliteStatus;

const runQuery = (sql) =>
  new Promise((resolve, reject) => {
    db.run(sql, (err) => {
      if (err) return reject(err);
      resolve();
    });
  });

const initSQLite = async () => {
  try {
    await runQuery('PRAGMA foreign_keys = ON');

    await runQuery(`
      CREATE TABLE IF NOT EXISTS parking_categories (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT UNIQUE NOT NULL,
        description TEXT,
        default_hourly_rate REAL DEFAULT 0,
        max_duration_hours INTEGER DEFAULT 24
      )
    `);

    await runQuery(`
      CREATE TABLE IF NOT EXISTS parking_areas_mirror (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        mongo_area_id TEXT UNIQUE,
        area_name TEXT NOT NULL,
        location TEXT NOT NULL,
        floor TEXT NOT NULL,
        capacity INTEGER NOT NULL
      )
    `);

    await runQuery(`
      CREATE TABLE IF NOT EXISTS area_slot_summaries (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        area_id INTEGER NOT NULL,
        category_id INTEGER NOT NULL,
        total_slots INTEGER DEFAULT 0,
        available_slots INTEGER DEFAULT 0,
        FOREIGN KEY (area_id) REFERENCES parking_areas_mirror(id) ON DELETE CASCADE,
        FOREIGN KEY (category_id) REFERENCES parking_categories(id) ON DELETE CASCADE
      )
    `);

    sqliteStatus = 'connected';
    console.log(`[SQLite] Connected and initialized (${dbPath})`);
    return true;
  } catch (err) {
    sqliteStatus = 'disconnected';
    console.warn(`[SQLite] Warning: Initialization failed — ${err.message}`);
    throw err;
  }
};

module.exports = {
  db,
  initSQLite,
  getSQLiteStatus,
};
