const { db } = require('../config/sqlite');

const runQuery = (sql, params = []) =>
  new Promise((resolve, reject) => {
    db.run(sql, params, function (err) {
      if (err) return reject(err);
      resolve({ lastID: this.lastID, changes: this.changes });
    });
  });

const getQuery = (sql, params = []) =>
  new Promise((resolve, reject) => {
    db.get(sql, params, (err, row) => {
      if (err) return reject(err);
      resolve(row || null);
    });
  });

const allQuery = (sql, params = []) =>
  new Promise((resolve, reject) => {
    db.all(sql, params, (err, rows) => {
      if (err) return reject(err);
      resolve(rows || []);
    });
  });

const createOrUpdateCategory = async ({
  name,
  description = '',
  defaultHourlyRate = 0,
  maxDurationHours = 24,
}) => {
  const existing = await getQuery(
    'SELECT * FROM parking_categories WHERE name = ?',
    [name]
  );

  if (existing) {
    await runQuery(
      `UPDATE parking_categories
       SET description = ?, default_hourly_rate = ?, max_duration_hours = ?
       WHERE name = ?`,
      [description, defaultHourlyRate, maxDurationHours, name]
    );
  } else {
    await runQuery(
      `INSERT INTO parking_categories (name, description, default_hourly_rate, max_duration_hours)
       VALUES (?, ?, ?, ?)`,
      [name, description, defaultHourlyRate, maxDurationHours]
    );
  }

  return getQuery('SELECT * FROM parking_categories WHERE name = ?', [name]);
};

const getAllCategoriesSQL = async () => {
  return allQuery('SELECT * FROM parking_categories ORDER BY name ASC');
};

const deleteCategorySQL = async (name) => {
  return runQuery('DELETE FROM parking_categories WHERE name = ?', [name]);
};

const upsertAreaMirror = async ({
  mongoAreaId,
  areaName,
  location,
  floor,
  capacity,
}) => {
  const existing = await getQuery(
    'SELECT * FROM parking_areas_mirror WHERE mongo_area_id = ?',
    [String(mongoAreaId)]
  );

  if (existing) {
    await runQuery(
      `UPDATE parking_areas_mirror
       SET area_name = ?, location = ?, floor = ?, capacity = ?
       WHERE mongo_area_id = ?`,
      [areaName, location, floor, capacity, String(mongoAreaId)]
    );
  } else {
    await runQuery(
      `INSERT INTO parking_areas_mirror (mongo_area_id, area_name, location, floor, capacity)
       VALUES (?, ?, ?, ?, ?)`,
      [String(mongoAreaId), areaName, location, floor, capacity]
    );
  }

  return getQuery(
    'SELECT * FROM parking_areas_mirror WHERE mongo_area_id = ?',
    [String(mongoAreaId)]
  );
};

const upsertAreaSlotSummary = async ({
  mongoAreaId,
  categoryName,
  totalSlots = 0,
  availableSlots = 0,
}) => {
  const area = await getQuery(
    'SELECT id FROM parking_areas_mirror WHERE mongo_area_id = ?',
    [String(mongoAreaId)]
  );
  if (!area) {
    throw new Error(`Area '${mongoAreaId}' is not yet mirrored in SQLite.`);
  }

  const category = await getQuery(
    'SELECT id FROM parking_categories WHERE name = ?',
    [categoryName]
  );
  if (!category) {
    throw new Error(`Category '${categoryName}' is not yet mirrored in SQLite.`);
  }

  const existing = await getQuery(
    'SELECT id FROM area_slot_summaries WHERE area_id = ? AND category_id = ?',
    [area.id, category.id]
  );

  if (existing) {
    await runQuery(
      `UPDATE area_slot_summaries
       SET total_slots = ?, available_slots = ?
       WHERE id = ?`,
      [totalSlots, availableSlots, existing.id]
    );
  } else {
    await runQuery(
      `INSERT INTO area_slot_summaries (area_id, category_id, total_slots, available_slots)
       VALUES (?, ?, ?, ?)`,
      [area.id, category.id, totalSlots, availableSlots]
    );
  }

  return getQuery(
    'SELECT * FROM area_slot_summaries WHERE area_id = ? AND category_id = ?',
    [area.id, category.id]
  );
};

const getAreaCategorySummaries = async () => {
  return allQuery(
    `SELECT s.id, a.mongo_area_id, a.area_name, a.location, a.floor, a.capacity,
            c.name AS category_name, c.default_hourly_rate, c.max_duration_hours,
            s.total_slots, s.available_slots
     FROM area_slot_summaries s
     INNER JOIN parking_areas_mirror a ON s.area_id = a.id
     INNER JOIN parking_categories c ON s.category_id = c.id
     ORDER BY a.area_name ASC, c.name ASC`
  );
};

const getSQLiteTableCounts = async () => {
  const [catRow, areaRow, summaryRow] = await Promise.all([
    getQuery('SELECT COUNT(*) AS count FROM parking_categories'),
    getQuery('SELECT COUNT(*) AS count FROM parking_areas_mirror'),
    getQuery('SELECT COUNT(*) AS count FROM area_slot_summaries'),
  ]);

  return {
    parking_categories: catRow ? catRow.count : 0,
    parking_areas_mirror: areaRow ? areaRow.count : 0,
    area_slot_summaries: summaryRow ? summaryRow.count : 0,
  };
};

module.exports = {
  runQuery,
  getQuery,
  allQuery,
  createOrUpdateCategory,
  getAllCategoriesSQL,
  deleteCategorySQL,
  upsertAreaMirror,
  upsertAreaSlotSummary,
  getAreaCategorySummaries,
  getSQLiteTableCounts,
};
