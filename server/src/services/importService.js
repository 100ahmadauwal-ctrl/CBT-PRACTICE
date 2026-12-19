const ExcelJS = require('exceljs');
const { parse } = require('csv-parse/sync');
const ApiError = require('../utils/ApiError');
const { MAX_IMPORT_ROWS } = require('../utils/constants');

const normaliseHeader = (h) =>
  String(h ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');

function cellText(cell) {
  const v = cell.value;
  if (v === null || v === undefined) return '';
  if (typeof v === 'object') {
    if (v.richText) return v.richText.map((r) => r.text).join('');
    if (v.text !== undefined) return String(v.text);
    if (v.result !== undefined) return String(v.result);
    if (v instanceof Date) return v.toISOString();
  }
  return String(v).trim();
}

/**
 * Reads the first sheet of a .csv or .xlsx upload into objects keyed by normalised header,
 * e.g. "Reg Number" -> reg_number. Each row carries its spreadsheet row number in `_row`.
 */
async function parseSpreadsheet(file) {
  if (!file) throw ApiError.badRequest('Please choose a file to upload.');
  const name = file.originalname.toLowerCase();
  let rows = [];

  if (name.endsWith('.csv')) {
    try {
      const records = parse(file.buffer, {
        columns: (header) => header.map(normaliseHeader),
        skip_empty_lines: true,
        trim: true,
        bom: true,
        relax_column_count: true,
      });
      rows = records.map((r, i) => ({ ...r, _row: i + 2 }));
    } catch (err) {
      throw ApiError.badRequest(`The CSV file could not be read: ${err.message}`);
    }
  } else if (name.endsWith('.xlsx')) {
    const wb = new ExcelJS.Workbook();
    try {
      await wb.xlsx.load(file.buffer);
    } catch (err) {
      throw ApiError.badRequest('The Excel file could not be read. Save it as .xlsx and try again.');
    }
    const ws = wb.worksheets[0];
    if (!ws) throw ApiError.badRequest('The Excel file has no sheets.');
    const headers = [];
    ws.getRow(1).eachCell({ includeEmpty: true }, (cell, col) => {
      headers[col] = normaliseHeader(cellText(cell));
    });
    ws.eachRow({ includeEmpty: false }, (row, rowNumber) => {
      if (rowNumber === 1) return;
      const obj = { _row: rowNumber };
      let hasValue = false;
      row.eachCell({ includeEmpty: true }, (cell, col) => {
        if (!headers[col]) return;
        const text = cellText(cell);
        if (text) hasValue = true;
        obj[headers[col]] = text;
      });
      if (hasValue) rows.push(obj);
    });
  } else {
    throw ApiError.badRequest('Please upload a .csv or .xlsx file.');
  }

  if (!rows.length) throw ApiError.badRequest('The file has no rows below the header.');
  if (rows.length > MAX_IMPORT_ROWS) {
    throw ApiError.badRequest(`Please upload at most ${MAX_IMPORT_ROWS} rows at a time. Split the file and try again.`);
  }
  return rows;
}

const csvCell = (v) => {
  const s = String(v ?? '');
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

function toCsv(headers, rows) {
  return [headers, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n');
}

module.exports = { parseSpreadsheet, toCsv, normaliseHeader };
