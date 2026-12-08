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

const TRIAL_SCHEMAS = {
  EarTrials: [
    "TrialId", "Timestamp", "Date", "SessionId", "TrialInSession",
    "Mode", "WarmupPhase", "StageId", "Key", "RootMidi",
    "CadencePlayed", "Speed", "TargetOffsets", "TargetSolfege", "GuessedSolfege",
    "IsPerfect", "NoteAcc", "RtMs", "Replays", "FatigueTier"
  ],
  SingTrials: [
    "TrialId", "Timestamp", "Date", "SessionId", "App",
    "StageOrDrill", "EchoDelaySec", "RootNote", "TargetMidis", "TargetSolfege",
    "InTunePct", "MedianAbsErr", "MedianBias", "NoteErrorsCents", "ResultTier"
  ],
  SongTakes: [
    "TrialId", "Timestamp", "Date", "SongName", "Mode",
    "StartSec", "EndSec", "Speed", "RefBlend", "EchoHoldSec",
    "InTunePct", "CloseOrBetterPct", "MedianAbsErr", "MedianBias",
    "EvalNotes", "SkippedShort", "SlowScoops", "HoldDrifts"
  ]
};

function appendBatchRows(ss, sheetName, rows) {
  const headers = TRIAL_SCHEMAS[sheetName];
  if (!headers || !Array.isArray(rows) || rows.length === 0) return 0;
  const sheet = getOrCreateSheet(ss, sheetName, headers);

  // Deduplicate by TrialId (column A) so retries and archive backfills never create duplicates
  const existingIds = {};
  const lastRow = sheet.getLastRow();
  if (lastRow > 1) {
    const idVals = sheet.getRange(2, 1, lastRow - 1, 1).getValues();
    for (let i = 0; i < idVals.length; i++) {
      const id = idVals[i][0];
      if (id !== "" && id !== null && id !== undefined) existingIds[String(id)] = true;
    }
  }

  const normalized = [];
  for (let rIdx = 0; rIdx < rows.length; rIdx++) {
    const r = rows[rIdx];
    const tid = Array.isArray(r) ? r[0] : (r && r.TrialId !== undefined ? r.TrialId : "");
    if (tid && existingIds[String(tid)]) continue;
    if (tid) existingIds[String(tid)] = true;
    const out = new Array(headers.length);
    for (let i = 0; i < headers.length; i++) {
      const val = Array.isArray(r) ? r[i] : (r && r[headers[i]] !== undefined ? r[headers[i]] : "");
      out[i] = val === null || val === undefined ? "" : val;
    }
    normalized.push(out);
  }
  if (normalized.length === 0) return 0;
  const startRow = sheet.getLastRow() + 1;
  sheet.getRange(startRow, 1, normalized.length, headers.length).setValues(normalized);
  return normalized.length;
}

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
    const action = (e && e.parameter && e.parameter.action) || "pull";

    // Optional: proxy a private Google Drive audio file (up to ~22 MB, e.g. .m4a / .mp3)
    if (action === "driveFile") {
      const fileId = (e.parameter.id || "").trim();
      if (!fileId) return jsonOut({ error: "Missing Google Drive file ID." });
      const file = DriveApp.getFileById(fileId);
      const sizeBytes = file.getSize();
      if (sizeBytes > 22 * 1024 * 1024) {
        const mb = (sizeBytes / (1024 * 1024)).toFixed(1);
        return jsonOut({
          error: `File is ${mb} MB (Apps Script limit is ~22 MB). Convert to .m4a/.mp3 (~5 MB) in Logic Pro, or pick it directly via Files/Finder.`
        });
      }
      const blob = file.getBlob();
      return jsonOut({
        ok: true,
        name: file.getName(),
        mimeType: blob.getContentType() || "audio/mpeg",
        base64: Utilities.base64Encode(blob.getBytes())
      });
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
  const lock = LockService.getScriptLock();
  try {
    const body = JSON.parse(e.postData.contents);
    if (SYNC_TOKEN && body.token !== SYNC_TOKEN) {
      return jsonOut({ error: "Invalid sync passphrase." });
    }

    lock.waitLock(15000);
    const ss = SpreadsheetApp.getActiveSpreadsheet();

    if (body.backup) {
      const stateSheet = getOrCreateSheet(ss, "State", ["Key", "UpdatedAt", "JSON"]);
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

    // Batched lossless raw trial rows (EarTrials, SingTrials, SongTakes)
    const written = {};
    if (body.trialBatches && typeof body.trialBatches === "object") {
      Object.keys(TRIAL_SCHEMAS).forEach((sheetName) => {
        const rows = body.trialBatches[sheetName];
        if (Array.isArray(rows) && rows.length > 0) {
          written[sheetName] = appendBatchRows(ss, sheetName, rows);
        }
      });
    }

    return jsonOut({ ok: true, written, savedAt: Date.now() });
  } catch (err) {
    return jsonOut({ error: String(err) });
  } finally {
    try { lock.releaseLock(); } catch (ignore) {}
  }
}

// Run once from the Apps Script toolbar if you ever need to prompt Drive read authorization
function authorizeDrive() {
  Logger.log(DriveApp.getRootFolder().getName());
}
