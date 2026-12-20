"""
Streamlined Google Sheets Attendance Extractor, Merger & Deduplicator.

Maintains ONE single progressively accumulating, deduplicated master file:
  ALL THE STUDENTS MASTER.json

Usage:
  1. Paste one Google Sheets URL per month into 'sheet_urls.txt' (one URL per line).
     (You only need the main spreadsheet URL — ALL tabs inside each sheet are read automatically!)
  2. Run:
       .\\venv\\Scripts\\python.exe extract_and_merge_students.py
     Or pass URLs directly on the command line:
       .\\venv\\Scripts\\python.exe extract_and_merge_students.py "https://docs.google.com/spreadsheets/d/..."

Options:
  --urls-file PATH    Path to a text file with URLs (default: sheet_urls.txt)
  --master-file PATH  Single accumulating master JSON path (default: ALL THE STUDENTS MASTER.json)
  --save-per-sheet    Also save individual 'Sheets Data Extractor <id>.json' files
  --save-dated-copy   Also save a dated 'ALL THE STUDENTS DD-MM-YYYY Duplicates Removed.json' snapshot
  --dry-run           Preview detected base file, parsed URLs, and planned output without writing files
"""

import argparse
import csv
import glob
import io
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
from datetime import datetime
from typing import Dict, List, Optional, Tuple

import openpyxl
import requests

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DEFAULT_URLS_FILE = os.path.join(BASE_DIR, "sheet_urls.txt")
DEFAULT_MASTER_FILE = os.path.join(BASE_DIR, "ALL THE STUDENTS MASTER.json")

# Normalized header names used to detect the table header row in attendance sheets
TARGET_HEADERS = {
    "no.",
    "student id",
    "student name",
    "gender",
    "nationality",
    "email",
    "email address",
    "visa",
    "current location",
    "current ciep level",
    "mobile no.",
    "remark",
    "pass / repeat",
    "pass / fail / repeat",
}

# Only these clean, useful contact fields are persisted into ALL THE STUDENTS MASTER.json
KEEP_OUTPUT_FIELDS = (
    "Student Name",
    "Email",
    "Gender",
    "Nationality",
    "Current Location",
    "Mobile No.",
)

# Map normalized header variants to canonical output field names
CANONICAL_FIELD_MAP = {
    "student name": "Student Name",
    "email": "Email",
    "email address": "Email",
    "gender": "Gender",
    "nationality": "Nationality",
    "current location": "Current Location",
    "mobile no.": "Mobile No.",
}


# Canonical uppercase country-name unification map (fixes typos, demonyms & abbreviations)
NATIONALITY_ALIASES = {
    "CHIINA": "CHINA",
    "CHINESE": "CHINA",
    "PRC": "CHINA",
    "P.R. CHINA": "CHINA",
    "PR CHINA": "CHINA",
    "LIBYAN": "LIBYA",
    "SAUDI": "SAUDI ARABIA",
    "SAUDA ARABIA": "SAUDI ARABIA",
    "SAUDI ARABIAN": "SAUDI ARABIA",
    "KSA": "SAUDI ARABIA",
    "MALAYSIAN": "MALAYSIA",
    "M'SIA": "MALAYSIA",
    "M'SIAN": "MALAYSIA",
    "MSIA": "MALAYSIA",
    "MSIAN": "MALAYSIA",
    "KOREA": "SOUTH KOREA",
    "S. KOREA": "SOUTH KOREA",
    "S.KOREA": "SOUTH KOREA",
    "KOREAN": "SOUTH KOREA",
    "REPUBLIC OF KOREA": "SOUTH KOREA",
    "AFGHAN": "AFGHANISTAN",
    "KYRGYZTAN": "KYRGYZSTAN",
    "MYAMMAR": "MYANMAR",
    "BURMA": "MYANMAR",
    "RUSSIAN": "RUSSIA",
    "TIMUR-LESTE": "TIMOR-LESTE",
    "EAST TIMOR": "TIMOR-LESTE",
    "UAE": "UNITED ARAB EMIRATES",
    "U.A.E.": "UNITED ARAB EMIRATES",
    "U.A.E": "UNITED ARAB EMIRATES",
    "YEMENI": "YEMEN",
    "IRAQI": "IRAQ",
    "EGYPTIAN": "EGYPT",
    "SUDANESE": "SUDAN",
    "SYRIAN": "SYRIA",
    "JORDANIAN": "JORDAN",
    "PALESTINIAN": "PALESTINE",
    "OMANI": "OMAN",
    "KUWAITI": "KUWAIT",
    "QATARI": "QATAR",
    "JAPANESE": "JAPAN",
    "THAI": "THAILAND",
    "INDONESIAN": "INDONESIA",
    "VIETNAMESE": "VIETNAM",
    "TAIWANESE": "TAIWAN",
    "TURKISH": "TURKEY",
    "TURKIYE": "TURKEY",
    "TÜRKIYE": "TURKEY",
    "SOMALI": "SOMALIA",
    "IRANIAN": "IRAN",
}


def normalize_nationality(value: object) -> str:
    if value is None:
        return ""
    cleaned = re.sub(r"\s+", " ", str(value).strip().upper())
    return NATIONALITY_ALIASES.get(cleaned, cleaned)


def normalize(text: object) -> str:
    if text is None:
        return ""
    return re.sub(r"\s+", " ", str(text).strip().lower())


def clean_cell(value: object) -> str:
    if value is None:
        return ""
    return str(value).strip()


def extract_spreadsheet_id(url: str) -> Optional[str]:
    match = re.search(r"/spreadsheets/d/([a-zA-Z0-9_-]+)", url)
    return match.group(1) if match else None


def extract_gid(url: str) -> Optional[str]:
    match = re.search(r"gid=(\d+)", url)
    return match.group(1) if match else None


def get_entry_email(entry: Dict[str, object]) -> str:
    for key in ("Email", "Email Address", "email", "email address"):
        val = entry.get(key)
        if val and str(val).strip():
            return str(val).strip()
    return ""


def is_valid_email(email: str) -> bool:
    return bool(email) and "@" in email and "." in email.split("@")[-1]


def find_latest_master_file(directory: str) -> Optional[str]:
    """Find the most recent 'ALL THE STUDENTS DD-MM-YYYY Duplicates Removed.json' file."""
    pattern = re.compile(
        r"^ALL THE STUDENTS (\d{2})-(\d{2})-(\d{4}) Duplicates Removed\.json$",
        re.IGNORECASE,
    )
    candidates: List[Tuple[datetime, float, str]] = []
    for name in os.listdir(directory):
        match = pattern.match(name)
        if match:
            day, month, year = int(match.group(1)), int(match.group(2)), int(match.group(3))
            full_path = os.path.join(directory, name)
            try:
                parsed_date = datetime(year, month, day)
            except ValueError:
                parsed_date = datetime.fromtimestamp(os.path.getmtime(full_path))
            candidates.append((parsed_date, os.path.getmtime(full_path), full_path))

    if not candidates:
        return None
    candidates.sort(key=lambda item: (item[0], item[1]), reverse=True)
    return candidates[0][2]


def find_best_header_row(rows: List[List[str]], max_rows: int = 15) -> Optional[int]:
    """Pick the row in the top max_rows with the highest number of matching target headers."""
    best_idx: Optional[int] = None
    best_score = 0
    for idx, row in enumerate(rows[:max_rows]):
        normalized = [normalize(cell) for cell in row]
        score = sum(1 for cell in normalized if cell in TARGET_HEADERS)
        # Prefer rows that contain at least 2 target headers (or 1 if it's an email header)
        if score > best_score and (score >= 2 or "email" in normalized or "email address" in normalized):
            best_score = score
            best_idx = idx
    return best_idx


def extract_rows_from_grid(rows: List[List[str]], sheet_label: str) -> List[Dict[str, str]]:
    header_idx = find_best_header_row(rows)
    if header_idx is None:
        return []

    raw_header = [clean_cell(c) for c in rows[header_idx]]
    extracted: List[Dict[str, str]] = []

    for row in rows[header_idx + 1 :]:
        if len(row) < len(raw_header):
            row = list(row) + [""] * (len(raw_header) - len(row))

        filtered: Dict[str, str] = {}
        for col_name, cell_val in zip(raw_header, row):
            norm_col = normalize(col_name)
            val = clean_cell(cell_val)
            canonical_key = CANONICAL_FIELD_MAP.get(norm_col)
            if canonical_key and val:
                filtered[canonical_key] = val

        if filtered:
            extracted.append(filtered)

    return extracted


def extract_all_tabs_from_xlsx_bytes(xlsx_bytes: bytes, label: str) -> List[Dict[str, str]]:
    """Read every worksheet tab from an .xlsx binary buffer."""
    wb = openpyxl.load_workbook(io.BytesIO(xlsx_bytes), data_only=True, read_only=True)
    all_rows: List[Dict[str, str]] = []

    try:
        print(f"  [{label}] Found {len(wb.sheetnames)} tab(s): {', '.join(wb.sheetnames)}")
        for sheet_name in wb.sheetnames:
            ws = wb[sheet_name]
            grid = [[clean_cell(cell) for cell in row] for row in ws.iter_rows(values_only=True)]
            tab_entries = extract_rows_from_grid(grid, sheet_name)
            if tab_entries:
                print(f"    - Tab '{sheet_name}': extracted {len(tab_entries)} row(s)")
                all_rows.extend(tab_entries)
            else:
                print(f"    - Tab '{sheet_name}': skipped (no matching header row found)")
    finally:
        wb.close()

    return all_rows


def extract_all_tabs_from_local_xlsx(file_path: str) -> List[Dict[str, str]]:
    print(f"Reading local workbook: {os.path.basename(file_path)} ...")
    with open(file_path, "rb") as f:
        return extract_all_tabs_from_xlsx_bytes(f.read(), os.path.basename(file_path))


def fetch_spreadsheet_via_gdrive(spreadsheet_id: str) -> Optional[List[Dict[str, str]]]:
    """Use authenticated gdrive CLI (if installed) to download/export a Drive spreadsheet as .xlsx."""
    if not shutil.which("gdrive"):
        return None
    with tempfile.TemporaryDirectory() as tmpdir:
        out_path = os.path.join(tmpdir, f"{spreadsheet_id}.xlsx")
        # Try export (native Google Sheet) first, then raw download (uploaded .xlsx on Drive)
        for cmd in (
            ["gdrive", "readonly", "export", spreadsheet_id, out_path, "--format", "xlsx"],
            ["gdrive", "readonly", "download", spreadsheet_id, "--out", out_path],
        ):
            res = subprocess.run(cmd, capture_output=True, text=True)
            if res.returncode == 0 and os.path.exists(out_path) and os.path.getsize(out_path) > 0:
                print(f"  Fetched via authenticated gdrive CLI ({cmd[2]}).")
                return extract_all_tabs_from_local_xlsx(out_path)
    return None


def fetch_spreadsheet_all_tabs_xlsx(spreadsheet_id: str, timeout: int = 45) -> List[Dict[str, str]]:
    """Download the entire Google Spreadsheet as .xlsx and extract every worksheet tab."""
    xlsx_url = f"https://docs.google.com/spreadsheets/d/{spreadsheet_id}/export?format=xlsx"
    print(f"Downloading full workbook (.xlsx) for {spreadsheet_id} ...")
    resp = requests.get(xlsx_url, timeout=timeout)
    resp.raise_for_status()
    # Guard against HTML login redirect pages returned with HTTP 200
    if not resp.content[:2] == b"PK":
        raise ValueError("Response was not an .xlsx workbook (likely requires Google sign-in)")
    return extract_all_tabs_from_xlsx_bytes(resp.content, spreadsheet_id)


def fetch_single_tab_csv(spreadsheet_id: str, gid: str, timeout: int = 30) -> List[Dict[str, str]]:
    """Fallback: download a single worksheet tab via CSV export."""
    csv_url = f"https://docs.google.com/spreadsheets/d/{spreadsheet_id}/export?format=csv&gid={gid}"
    resp = requests.get(csv_url, timeout=timeout)
    resp.raise_for_status()
    reader = csv.reader(io.StringIO(resp.content.decode("utf-8", errors="replace")))
    grid = list(reader)
    return extract_rows_from_grid(grid, f"gid={gid}")


def load_urls(cli_urls: List[str], urls_file: str) -> List[str]:
    raw_urls: List[str] = []
    if cli_urls:
        raw_urls.extend(cli_urls)
    elif os.path.exists(urls_file):
        with open(urls_file, "r", encoding="utf-8") as f:
            for line in f:
                stripped = line.strip()
                if stripped and not stripped.startswith("#"):
                    raw_urls.append(stripped)
    return raw_urls


def deduplicate_students(entries: List[Dict[str, object]]) -> Tuple[List[Dict[str, object]], List[Dict[str, object]]]:
    """
    Returns (all_with_valid_email, deduplicated_unique_entries).
    Normalizes 'Email Address' -> 'Email' and preserves first-seen order (existing master first).
    """
    with_email: List[Dict[str, object]] = []
    unique_entries: List[Dict[str, object]] = []
    seen_emails = set()

    for entry in entries:
        if not isinstance(entry, dict):
            continue
        email = get_entry_email(entry)
        if not is_valid_email(email):
            continue

        # Build clean record keeping ONLY canonical non-spurious contact fields
        normalized_entry: Dict[str, object] = {}
        for key, val in entry.items():
            canonical_key = CANONICAL_FIELD_MAP.get(normalize(key))
            if canonical_key and val is not None and str(val).strip():
                normalized_entry[canonical_key] = str(val).strip()
        normalized_entry["Email"] = email
        if "Nationality" in normalized_entry:
            normalized_entry["Nationality"] = normalize_nationality(normalized_entry["Nationality"])

        # Reorder keys cleanly in KEEP_OUTPUT_FIELDS order
        ordered_entry = {k: normalized_entry[k] for k in KEEP_OUTPUT_FIELDS if k in normalized_entry}

        with_email.append(ordered_entry)

        key = email.strip().lower()
        if key not in seen_emails:
            seen_emails.add(key)
            unique_entries.append(ordered_entry)

    return with_email, unique_entries


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Extract all tabs from monthly Google Sheets URLs and accumulate unique contacts into ONE master JSON."
    )
    parser.add_argument("urls", nargs="*", help="Optional Google Sheets URLs (overrides sheet_urls.txt)")
    parser.add_argument("--urls-file", default=DEFAULT_URLS_FILE, help="Text file containing Google Sheets URLs")
    parser.add_argument(
        "--master-file",
        default=DEFAULT_MASTER_FILE,
        help="Single progressively accumulating deduplicated JSON file (default: ALL THE STUDENTS MASTER.json)",
    )
    parser.add_argument("--save-per-sheet", action="store_true", help="Also save per-spreadsheet backup JSON files")
    parser.add_argument(
        "--include-local-jsons",
        action="store_true",
        help="Also sweep and merge all historical local 'Sheets Data Extractor *.json' / 'students_data_*.json' files",
    )
    parser.add_argument(
        "--save-dated-copy",
        action="store_true",
        help="Also save a dated 'ALL THE STUDENTS DD-MM-YYYY Duplicates Removed.json' snapshot",
    )
    parser.add_argument("--dry-run", action="store_true", help="Inspect setup and URLs without downloading or writing")
    args = parser.parse_args()

    # 1. Load existing single accumulating master file (or seed from latest historical dated master on first run)
    master_path = args.master_file
    seed_source: Optional[str] = None
    existing_records: List[Dict[str, object]] = []

    if os.path.exists(master_path):
        seed_source = master_path
    else:
        seed_source = find_latest_master_file(BASE_DIR)

    if seed_source and os.path.exists(seed_source):
        with open(seed_source, "r", encoding="utf-8") as f:
            loaded = json.load(f)
            if isinstance(loaded, list):
                existing_records = loaded
        if seed_source == master_path:
            print(f"Accumulating master file loaded: {os.path.basename(master_path)} ({len(existing_records)} records)")
        else:
            print(
                f"First-time seed from latest historical file: {os.path.basename(seed_source)} "
                f"({len(existing_records)} records) -> will write into {os.path.basename(master_path)}"
            )
    else:
        print(f"No existing master file found; will create new {os.path.basename(master_path)}.")

    # 2. Load & group inputs: local .xlsx files OR Google Sheets URLs
    raw_inputs = load_urls(args.urls, args.urls_file)
    local_xlsx_files: List[str] = []
    spreadsheet_order: List[str] = []
    fallback_gids: Dict[str, List[str]] = {}
    for item in raw_inputs:
        if os.path.isfile(item) and item.lower().endswith(".xlsx"):
            local_xlsx_files.append(item)
            continue
        sid = extract_spreadsheet_id(item)
        if not sid:
            print(f"Warning: Skipping unrecognized input/URL: {item}")
            continue
        if sid not in fallback_gids:
            spreadsheet_order.append(sid)
            fallback_gids[sid] = []
        gid = extract_gid(item)
        if gid and gid not in fallback_gids[sid]:
            fallback_gids[sid].append(gid)

    print(f"Unique Google Spreadsheets queued: {len(spreadsheet_order)}")
    for sid in spreadsheet_order:
        print(f"  - {sid}")
    if local_xlsx_files:
        print(f"Local .xlsx workbooks queued:      {len(local_xlsx_files)}")
        for path in local_xlsx_files:
            print(f"  - {os.path.basename(path)}")
    if args.include_local_jsons:
        print("Local historical JSON sweep:       ENABLED")
    print(f"Single accumulating output:  {os.path.basename(master_path)}")

    if args.dry_run:
        print("\n[Dry run complete — no network requests or file writes performed.]")
        return 0

    if not spreadsheet_order and not local_xlsx_files and not args.include_local_jsons:
        print(
            f"\nNo spreadsheet URLs found. Paste one Google Sheets URL per line into:\n  {args.urls_file}\n"
            "or pass URLs / local .xlsx paths directly as command-line arguments."
        )
        return 1

    # 3. Extract every tab from each spreadsheet & local workbook
    newly_extracted: List[Dict[str, object]] = []

    if args.include_local_jsons:
        local_json_count = 0
        for pattern in ("Sheets Data Extractor*.json", "students_data_*.json"):
            for json_path in sorted(glob.glob(os.path.join(BASE_DIR, pattern))):
                try:
                    with open(json_path, "r", encoding="utf-8") as jf:
                        jdata = json.load(jf)
                        if isinstance(jdata, list):
                            newly_extracted.extend(jdata)
                            local_json_count += 1
                except Exception as jexc:
                    print(f"Warning: Could not read {os.path.basename(json_path)}: {jexc}")
        print(f"Swept {local_json_count} historical local JSON file(s).")

    for xlsx_path in local_xlsx_files:
        try:
            newly_extracted.extend(extract_all_tabs_from_local_xlsx(xlsx_path))
        except Exception as exc:
            print(f"Warning: Failed to parse local workbook {xlsx_path}: {exc}")

    for sid in spreadsheet_order:
        sheet_rows: List[Dict[str, str]] = []
        try:
            sheet_rows = fetch_spreadsheet_all_tabs_xlsx(sid)
        except Exception as exc:
            print(f"Note: Direct HTTP .xlsx export unavailable for {sid} ({exc}).")
            gdrive_rows = fetch_spreadsheet_via_gdrive(sid)
            if gdrive_rows is not None:
                sheet_rows = gdrive_rows
            elif fallback_gids[sid]:
                print(f"  Trying CSV fallback for {len(fallback_gids[sid])} explicit gid(s)...")
                for gid in fallback_gids[sid]:
                    try:
                        sheet_rows.extend(fetch_single_tab_csv(sid, gid))
                    except Exception as csv_exc:
                        print(f"    - CSV fallback failed for gid={gid}: {csv_exc}")
            else:
                print("  Blocked or inaccessible for this account (permission denied or rate-limited).")

        if sheet_rows:
            newly_extracted.extend(sheet_rows)
            if args.save_per_sheet:
                per_sheet_path = os.path.join(BASE_DIR, f"Sheets Data Extractor {sid}.json")
                with open(per_sheet_path, "w", encoding="utf-8") as f_sheet:
                    json.dump(sheet_rows, f_sheet, ensure_ascii=False, indent=2)
                print(f"  Saved per-sheet backup: {os.path.basename(per_sheet_path)} ({len(sheet_rows)} rows)")

    # 4. Merge existing master (first, to preserve history) + newly extracted rows, then deduplicate
    _, existing_unique = deduplicate_students(existing_records)
    combined_raw = list(existing_records) + list(newly_extracted)
    _, final_unique = deduplicate_students(combined_raw)
    brand_new_count = len(final_unique) - len(existing_unique)

    # Atomic write so the master file is never left half-written on interruption
    tmp_path = master_path + ".tmp"
    with open(tmp_path, "w", encoding="utf-8") as f_master:
        json.dump(final_unique, f_master, ensure_ascii=False, indent=2)
    os.replace(tmp_path, master_path)

    if args.save_dated_copy:
        today_str = datetime.now().strftime("%d-%m-%Y")
        dated_path = os.path.join(BASE_DIR, f"ALL THE STUDENTS {today_str} Duplicates Removed.json")
        with open(dated_path, "w", encoding="utf-8") as f_dated:
            json.dump(final_unique, f_dated, ensure_ascii=False, indent=2)
        print(f"Dated snapshot saved:     {dated_path}")

    print("\n================ SUMMARY ================")
    print(f"Previous unique contacts: {len(existing_unique)}")
    print(f"Raw rows extracted now:   {len(newly_extracted)}")
    print(f"Brand-new unique emails:  +{brand_new_count}")
    print(f"Total unique contacts:    {len(final_unique)}")
    print(f"Master file updated:      {master_path}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
