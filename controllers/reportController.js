const { logAudit } = require('../models/AuditLog');
const {
  buildTransactionFilter,
  getUsageSummary,
  getTransactionReport,
  createTransactionExportCursor,
} = require('../services/reportService');
const { writeReportFile } = require('../utils/fileHandler');
const { escapeCsvValue, streamTransactionsToResponse } = require('../utils/streamHandler');

const getCurrentUserId = (req) => req.user.id || req.user._id;

const getSummary = async (req, res, next) => {
  try {
    const summary = await getUsageSummary();
    return res.status(200).json({
      success: true,
      data: summary,
    });
  } catch (err) {
    next(err);
  }
};

const getTransactionsReport = async (req, res, next) => {
  try {
    const { status, vehicleId, slotId, startDate, endDate, sort, order, page, limit } = req.query;
    const report = await getTransactionReport({
      status,
      vehicleId,
      slotId,
      startDate,
      endDate,
      sort,
      order,
      page,
      limit,
    });
    return res.status(200).json({
      success: true,
      data: report,
    });
  } catch (err) {
    next(err);
  }
};

const buildSummaryCsv = (summary) => {
  const headers = [
    'areaId',
    'areaName',
    'location',
    'floor',
    'capacity',
    'Available',
    'Reserved',
    'Occupied',
    'Under Maintenance',
    'Out of Service',
    'totalSlots',
    'occupancyPercent',
  ];
  const lines = [headers.map(escapeCsvValue).join(',')];
  for (const area of summary.areas) {
    lines.push(
      [
        area.areaId,
        area.areaName,
        area.location,
        area.floor,
        area.capacity,
        area.statusCounts.Available || 0,
        area.statusCounts.Reserved || 0,
        area.statusCounts.Occupied || 0,
        area.statusCounts['Under Maintenance'] || 0,
        area.statusCounts['Out of Service'] || 0,
        area.totalSlots,
        area.occupancyPercent,
      ]
        .map(escapeCsvValue)
        .join(',')
    );
  }
  return `${lines.join('\n')}\n`;
};

const exportReports = async (req, res, next) => {
  try {
    const format = req.query.format || 'csv';
    const type = req.query.type || 'transactions';
    const save = req.query.save === 'true';

    if (!['csv', 'json'].includes(format)) {
      return res.status(400).json({
        success: false,
        message: "Invalid format. Allowed values: 'csv', 'json'.",
      });
    }
    if (!['transactions', 'summary'].includes(type)) {
      return res.status(400).json({
        success: false,
        message: "Invalid type. Allowed values: 'transactions', 'summary'.",
      });
    }

    const fileName = `parking-${type}-${Date.now()}.${format}`;
    const contentType =
      format === 'json' ? 'application/json; charset=utf-8' : 'text/csv; charset=utf-8';

    if (type === 'summary') {
      const summary = await getUsageSummary();
      const content =
        format === 'json' ? JSON.stringify(summary, null, 2) : buildSummaryCsv(summary);

      if (save) {
        const saved = await writeReportFile(fileName, content);
        res.setHeader('X-Export-File', saved.fileName);
        res.setHeader('X-Export-Bytes', String(saved.byteLength));
      }

      await logAudit({
        actorId: getCurrentUserId(req),
        action: 'REPORT_EXPORT',
        resourceType: 'Report',
        outcome: 'Success',
        metadata: { type, format, saved: save },
      });

      res.setHeader('Content-Type', contentType);
      res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
      return res.status(200).send(content);
    }

    const filter = buildTransactionFilter({
      status: req.query.status,
      startDate: req.query.startDate,
      endDate: req.query.endDate,
    });

    res.setHeader('Content-Type', contentType);
    res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);

    const sourceStream = createTransactionExportCursor(filter);
    await streamTransactionsToResponse({
      sourceStream,
      format,
      res,
      saveToFileName: save ? fileName : undefined,
    });

    await logAudit({
      actorId: getCurrentUserId(req),
      action: 'REPORT_EXPORT',
      resourceType: 'Report',
      outcome: 'Success',
      metadata: { type, format, saved: save },
    });
  } catch (err) {
    if (!res.headersSent) {
      next(err);
    }
  }
};

module.exports = {
  getSummary,
  getTransactionsReport,
  exportReports,
};
