// ============================================================
// Music Studio Hub — Google Sheets 2-Way Sync (Apps Script)
//
// Setup (60 seconds):
// 1. Create a blank Google Sheet in your Google Drive.
// 2. Click Extensions -> Apps Script, delete any starter code,
//    and paste this entire file.
// 3. Change SYNC_TOKEN below to your own private passphrase.
// 4. Click Deploy -> New deployment -> Web app:
//    - Execute as: Me
//    - Who has access: Anyone
// 5. Copy the Web App URL and paste it + your passphrase into
//    Studio Hub -> Cloud Sync (on both your Mac and iPhone).
// ============================================================

const SYNC_TOKEN = "change-me-to-your-secret-passphrase";

function getOrCreateSheet(ss, name, headers) {
  let sheet = ss.getSheetByName(name);
  if (!sheet) {
    sheet = ss.insertSheet(name);
    if (headers && headers.length > 0) {
      sheet.appendRow(headers);
    }
  }
  return sheet;
}

function jsonOut(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function doGet(e) {
  try {
    const token = (e && e.parameter && e.parameter.token) || "";
    if (SYNC_TOKEN && token !== SYNC_TOKEN) {
      return jsonOut({ error: "Invalid sync passphrase." });
    }
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const stateSheet = getOrCreateSheet(ss, "State", ["Key", "UpdatedAt", "JSON"]);
    const raw = stateSheet.getRange("C2").getValue();
    if (!raw) {
      return jsonOut({ ok: true, backup: null });
    }
    return jsonOut({ ok: true, backup: JSON.parse(raw) });
  } catch (err) {
    return jsonOut({ error: String(err) });
  }
}

function doPost(e) {
  try {
    const body = JSON.parse(e.postData.contents);
    if (SYNC_TOKEN && body.token !== SYNC_TOKEN) {
      return jsonOut({ error: "Invalid sync passphrase." });
    }

    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const stateSheet = getOrCreateSheet(ss, "State", ["Key", "UpdatedAt", "JSON"]);

    if (body.backup) {
      stateSheet.getRange("A2:C2").setValues([[
        "studio_backup",
        new Date().toISOString(),
        JSON.stringify(body.backup)
      ]]);
    }

    if (body.logEntry) {
      const logSheet = getOrCreateSheet(ss, "Log", [
        "Timestamp", "Date", "Pillar", "Title", "Metric", "Detail"
      ]);
      const le = body.logEntry;
      logSheet.appendRow([
        new Date(le.ts || Date.now()).toISOString(),
        le.date || "",
        le.pillar || "",
        le.title || "",
        le.metric || "",
        le.detail || ""
      ]);
    }

    return jsonOut({ ok: true, savedAt: Date.now() });
  } catch (err) {
    return jsonOut({ error: String(err) });
  }
}
