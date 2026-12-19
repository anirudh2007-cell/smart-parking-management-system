const fs = require('fs');
const { Transform, PassThrough, pipeline } = require('stream');
const { promisify } = require('util');
const { EXPORTS_DIR, ensureDirSync, safeResolveExportPath } = require('./fileHandler');

const pipelineAsync = promisify(pipeline);

const TRANSACTION_CSV_COLUMNS = [
  'transactionId',
  'status',
  'vehicleNumber',
  'vehicleType',
  'slotCode',
  'areaName',
  'floor',
  'entryStaffEmail',
  'exitStaffEmail',
  'entryTime',
  'exitTime',
  'durationMinutes',
  'reservationId',
  'exitNote',
];

const escapeCsvValue = (val) => {
  if (val === null || val === undefined) return '';
  let str = val instanceof Date ? val.toISOString() : String(val);

  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }

  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
};

const formatTransactionRow = (tx) => ({
  transactionId: tx._id ? String(tx._id) : '',
  status: tx.status || '',
  vehicleNumber: tx.vehicleId?.vehicleNumber || '',
  vehicleType: tx.vehicleId?.vehicleType || '',
  slotCode: tx.slotId?.slotCode || '',
  areaName: tx.slotId?.areaId?.areaName || '',
  floor: tx.slotId?.areaId?.floor || '',
  entryStaffEmail: tx.entryStaffId?.email || '',
  exitStaffEmail: tx.exitStaffId?.email || '',
  entryTime: tx.entryTime instanceof Date ? tx.entryTime.toISOString() : tx.entryTime || '',
  exitTime: tx.exitTime instanceof Date ? tx.exitTime.toISOString() : tx.exitTime || '',
  durationMinutes: tx.durationMinutes ?? '',
  reservationId: tx.reservationId ? String(tx.reservationId._id || tx.reservationId) : '',
  exitNote: tx.exitNote || '',
});

const createCsvTransform = (columns = TRANSACTION_CSV_COLUMNS) => {
  let headerEmitted = false;
  return new Transform({
    objectMode: true,
    transform(chunk, _encoding, callback) {
      try {
        let output = '';
        if (!headerEmitted) {
          output += `${columns.map(escapeCsvValue).join(',')}\n`;
          headerEmitted = true;
        }
        const row = columns.map((col) => escapeCsvValue(chunk[col])).join(',');
        output += `${row}\n`;
        callback(null, Buffer.from(output, 'utf8'));
      } catch (err) {
        callback(err);
      }
    },
    flush(callback) {
      if (!headerEmitted) {
        this.push(Buffer.from(`${columns.map(escapeCsvValue).join(',')}\n`, 'utf8'));
        headerEmitted = true;
      }
      callback();
    },
  });
};

const createJsonArrayTransform = () => {
  let isFirst = true;
  let started = false;
  return new Transform({
    objectMode: true,
    transform(chunk, _encoding, callback) {
      try {
        let prefix = '';
        if (!started) {
          prefix = '[';
          started = true;
        }
        if (!isFirst) {
          prefix += ',';
        }
        isFirst = false;
        callback(null, Buffer.from(`${prefix}${JSON.stringify(chunk)}`, 'utf8'));
      } catch (err) {
        callback(err);
      }
    },
    flush(callback) {
      this.push(Buffer.from(started ? ']' : '[]', 'utf8'));
      callback();
    },
  });
};

const createByteCounterDuplex = () => {
  let totalBytes = 0;
  const counter = new PassThrough();
  counter.on('data', (chunk) => {
    totalBytes += Buffer.byteLength(chunk);
  });
  counter.getTotalBytes = () => totalBytes;
  return counter;
};

const streamTransactionsToResponse = async ({ sourceStream, format, res, saveToFileName }) => {
  const rowMapper = new Transform({
    objectMode: true,
    transform(doc, _enc, callback) {
      try {
        callback(null, formatTransactionRow(doc));
      } catch (err) {
        callback(err);
      }
    },
  });

  const formatter =
    format === 'json' ? createJsonArrayTransform() : createCsvTransform(TRANSACTION_CSV_COLUMNS);
  const byteCounter = createByteCounterDuplex();

  let fileStream = null;
  if (saveToFileName) {
    ensureDirSync(EXPORTS_DIR);
    const filePath = safeResolveExportPath(saveToFileName);
    fileStream = fs.createWriteStream(filePath);
    fileStream.on('error', (err) => {
      console.warn(`[StreamHandler] File write stream error: ${err.message}`);
    });
    byteCounter.on('data', (chunk) => {
      if (fileStream && !fileStream.destroyed) {
        fileStream.write(chunk);
      }
    });
  }

  try {
    await pipelineAsync(sourceStream, rowMapper, formatter, byteCounter, res);
    if (fileStream && !fileStream.destroyed) {
      fileStream.end();
    }
    return { totalBytes: byteCounter.getTotalBytes() };
  } catch (err) {
    if (fileStream && !fileStream.destroyed) {
      fileStream.destroy();
    }
    if (!res.headersSent) {
      res.status(500).json({
        success: false,
        message: 'Failed to stream export data.',
      });
    } else if (!res.destroyed) {
      res.destroy(err);
    }
    throw err;
  }
};

module.exports = {
  TRANSACTION_CSV_COLUMNS,
  escapeCsvValue,
  formatTransactionRow,
  createCsvTransform,
  createJsonArrayTransform,
  createByteCounterDuplex,
  streamTransactionsToResponse,
};
