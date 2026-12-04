import json
import os
import re
import shutil
from collections import defaultdict

ROOT = r"D:\DOWNLOAD\JAMES'S ANATOMY"
EXTRACTED = os.path.join(ROOT, "extracted")
WEB_DIR = os.path.join(ROOT, "james-anatomy-web")
DATA_OUT = os.path.join(WEB_DIR, "public", "assets", "data")
PLATES_OUT = os.path.join(WEB_DIR, "public", "assets", "plates")
MOUNTS_DIR = os.path.join(ROOT, "asset-mounts")

os.makedirs(DATA_OUT, exist_ok=True)
os.makedirs(PLATES_OUT, exist_ok=True)
os.makedirs(MOUNTS_DIR, exist_ok=True)

with open(os.path.join(EXTRACTED, "netter", "netter_cards_ta2.json"), encoding="utf-8") as f:
    netter_raw = json.load(f)
netter_cards = netter_raw["cards"] if isinstance(netter_raw, dict) else netter_raw

with open(os.path.join(EXTRACTED, "dafstruk", "dafstruk_unified_ta2.json"), encoding="utf-8") as f:
    daf_raw = json.load(f)

with open(os.path.join(EXTRACTED, "ta2", "ta2_2019.json"), encoding="utf-8") as f:
    ta2_raw = json.load(f)
ta2_terms = ta2_raw["terms"] if isinstance(ta2_raw, dict) else ta2_raw
ta2_by_id = {int(t["ta2_id"]): t for t in ta2_terms}

SECTION_MAP = {
    "1 Head and Neck": ("sec_01", "SEC 01", "Head and Neck", "1-1 - 1-84", "plates-mount-1"),
    "2 Back and Spinal Cord": ("sec_02", "SEC 02", "Back and Spinal Cord", "2-1 - 2-21", "plates-mount-1"),
    "3 Thorax": ("sec_03", "SEC 03", "Thorax", "3-1 - 3-26", "plates-mount-2"),
    "4 Abdomen": ("sec_04", "SEC 04", "Abdomen", "4-1 - 4-31", "plates-mount-2"),
    "5 Pelvis and Perineum": ("sec_05", "SEC 05", "Pelvis and Perineum", "5-1 - 5-24", "plates-mount-2"),
    "6 Upper Limb": ("sec_06", "SEC 06", "Upper Limb", "6-1 - 6-66", "plates-mount-3"),
    "7 Lower Limb": ("sec_07", "SEC 07", "Lower Limb", "7-1 - 7-72", "plates-mount-4"),
}

BLOK_META = [
    ("blok_1_2", "BLOK 1.2", "Introduction to Human Body", "Pengantar anatomi dasar, integumen, kelenjar endokrin awal, bidang & kavitas tubuh"),
    ("blok_1_3", "BLOK 1.3", "Basic Science of Control System", "Neuroanatomi (CNS, nervi craniales, medulla spinalis, plexus, indera khusus) & endokrin"),
    ("blok_1_4", "BLOK 1.4", "Support & Movement Systems", "Muskuloskeletal (osteologi, artrologi, ligamen, miologi aksial & ekstremitas)"),
    ("blok_2_1", "BLOK 2.1", "Cardiovascular & Respiratory", "Kardiovaskular (Cor, arteri, vena) & Respirasi (Tractus respiratorius, Pulmones, Pleura, Diaphragma)"),
    ("blok_2_2", "BLOK 2.2", "Digestive & Nephrourinary", "Digestif (saluran cerna, hepatobilier, pankreas, peritoneum) & Nefrourinarius (Ren, Ureter, Vesica urinaria)"),
    ("blok_2_3", "BLOK 2.3", "Continuity & Life Cycle", "Sistem Reproduksi (Organa genitalia masculina/feminina, Pelvis & Perineum)"),
    ("blok_2_5", "BLOK 2.5", "Healthy Lifestyle & Health Promotion", "Slot blok kartu custom & korelasi anatomi kebugaran/gizi"),
    ("blok_3_1", "BLOK 3.1", "Balance and Pathology", "Sistem Limfoid (Splen/Lien, Thymus, Nodi lymphoidei, Ductus lymphatici, Tonsillae)"),
]

def infer_bloks(card):
    """Combine verified dafstruk_blok_refs with deterministic anatomical system rules."""
    bloks = set(card.get("dafstruk_blok_refs") or [])
    sec = card.get("section", "")
    sub = (card.get("subtopic") or "").lower()
    title = (card.get("title_source_en") or "").lower()
    labels_txt = " ".join((l.get("source_en") or "") for l in card.get("numbered_labels_ta2", [])).lower()
    combo = f"{title} {labels_txt}"

    if sub in ("bones and joints", "muscles"):
        bloks.add("blok_1_4")
    if sub == "nerves" or any(k in combo for k in ["brain", "cerebr", "cranial nerve", "spinal cord", "plexus", "eye", "ear", "cochlea", "retina", "ganglion", "pituitary", "thyroid", "adrenal", "suprarenal", "autonomic", "sympathetic", "parasympathetic"]):
        bloks.add("blok_1_3")
    if sec == "3 Thorax":
        if any(k in combo for k in ["heart", "cor ", "atrium", "ventricle", "aorta", "coronary", "lung", "pulmon", "bronch", "trachea", "pleura", "mediastin", "diaphragm", "esophag", "pericardi", "thoracic duct", "azygos"]):
            if "esophag" in combo:
                bloks.add("blok_2_2")
            if "thoracic duct" in combo or "lymph" in combo:
                bloks.add("blok_3_1")
            if not ("rib" in title and "muscle" not in title and "heart" not in title and "lung" not in title):
                bloks.add("blok_2_1")
        if sub == "vessels":
            bloks.add("blok_2_1")
    elif sec == "4 Abdomen":
        if any(k in combo for k in ["stomach", "intestin", "duoden", "jejun", "ileum", "colon", "cecum", "rectum", "liver", "hepar", "gallbladder", "biliar", "pancrea", "peritone", "mesenter", "oment", "kidney", "ren ", "renal", "ureter", "celiac", "portal"]):
            bloks.add("blok_2_2")
        if any(k in combo for k in ["spleen", "splen", "lymph"]):
            bloks.add("blok_3_1")
        if sub == "vessels" and "renal" not in title and "celiac" not in title and "mesenteric" not in title and "portal" not in title:
            bloks.add("blok_2_1")
    elif sec == "5 Pelvis and Perineum":
        if any(k in combo for k in ["uterus", "ovary", "testis", "prostate", "penis", "vagina", "perineum", "pelvic diaphragm", "pelvic floor", "seminal", "ductus deferens", "clitoris", "scrotum"]):
            bloks.add("blok_2_3")
        if any(k in combo for k in ["bladder", "vesica", "urethra", "ureter", "rectum", "anal canal"]):
            bloks.add("blok_2_2")
        if "lymph" in combo:
            bloks.add("blok_3_1")
    elif sec in ("1 Head and Neck", "2 Back and Spinal Cord", "6 Upper Limb", "7 Lower Limb"):
        if sub == "vessels":
            bloks.add("blok_2_1")
        if any(k in combo for k in ["tonsil", "lymph", "thymus"]):
            bloks.add("blok_3_1")
        if any(k in combo for k in ["pharynx", "salivary", "parotid", "submandibular", "sublingual", "tongue", "teeth", "tooth", "palate", "esophagus"]):
            bloks.add("blok_2_2")
        if any(k in combo for k in ["larynx", "nasal cavity", "paranasal", "trachea"]):
            bloks.add("blok_2_1")

    if not bloks:
        if sec == "1 Head and Neck":
            bloks.add("blok_1_3")
        elif sec == "2 Back and Spinal Cord":
            bloks.add("blok_1_4")
        elif sec == "3 Thorax":
            bloks.add("blok_2_1")
        elif sec == "4 Abdomen":
            bloks.add("blok_2_2")
        elif sec == "5 Pelvis and Perineum":
            bloks.add("blok_2_3")
        else:
            bloks.add("blok_1_4")

    order = [b[0] for b in BLOK_META]
    return sorted(bloks, key=lambda x: order.index(x) if x in order else 99)


def map_review_status(lbl):
    ms = lbl.get("match_status", "")
    if lbl.get("ta2_id") and ms != "unmatched":
        return "VERIFIED"
    src = (lbl.get("source_en") or "").lower()
    if "styloid process" in src:
        return "FLAGGED_AMBIGUOUS"
    if "schlemm" in src:
        return "FLAGGED_EPONYM"
    return "FLAGGED_NON_TA2"


# Index Dafstruk entries by card ID for sampleStructures
card_to_daf_samples = defaultdict(list)
compact_daf_bloks = {}

for blok_id, blok_obj in daf_raw.get("bloks", {}).items():
    compact_entries = []
    for ent in blok_obj.get("entries", []):
        raw_eid = ent.get("entry_id") if ent.get("entry_id") is not None else ent.get("id")
        eid = f"{blok_id}-{raw_eid}" if isinstance(raw_eid, int) else str(raw_eid)
        prakt = str(ent.get("praktikum_title") or ent.get("praktikum") or "") or None
        stase_val = str(ent["stase"]) if ent.get("stase") is not None else None
        refs = ent.get("netter_card_refs") or []
        compact_ent = {
            "id": eid,
            "praktikum": prakt,
            "stase": stase_val,
            "topik": ent.get("topik"),
            "kategori": ent.get("kategori"),
            "subtopik": ent.get("subtopik"),
            "struktur": str(ent.get("struktur") or ""),
            "isLeaf": ent.get("is_leaf", True),
            "ta2Id": ent.get("ta2_id"),
            "ta2Latin": ent.get("ta2_latin_term"),
            "ta2English": ent.get("ta2_english_uk"),
            "matchStatus": ent.get("match_status"),
            "correctionNote": ent.get("correction_note"),
            "extractedTerms": ent.get("ta2_extracted_terms") or [],
            "netterRefs": refs,
            "coverageStatus": ent.get("coverage_status", "DAFSTRUK_ONLY"),
        }
        compact_entries.append(compact_ent)
        for cid in refs:
            if ent.get("is_leaf", True):
                card_to_daf_samples[cid].append({
                    "entryId": eid,
                    "blokId": blok_id,
                    "praktikum": prakt,
                    "stase": stase_val,
                    "struktur": str(ent.get("struktur") or ""),
                    "ta2Latin": ent.get("ta2_latin_term"),
                })
    compact_daf_bloks[blok_id] = {
        "blokId": blok_id,
        "sourceFile": blok_obj.get("source_file"),
        "totalEntries": len(compact_entries),
        "bothCount": sum(1 for e in compact_entries if e["coverageStatus"] == "BOTH_NETTER_AND_DAFSTRUK"),
        "dafstrukOnlyCount": sum(1 for e in compact_entries if e["coverageStatus"] == "DAFSTRUK_ONLY"),
        "entries": compact_entries,
    }

# Copy plates to public/assets/plates AND prepare 3 multi-repo mount directories
plates_src_dir = os.path.join(EXTRACTED, "netter", "plates_300dpi")
mount_counts = defaultdict(int)
mount_sizes = defaultdict(int)

# Clear old plates in PLATES_OUT if any
for oldf in os.listdir(PLATES_OUT):
    if oldf.endswith(".webp"):
        os.remove(os.path.join(PLATES_OUT, oldf))

for mname in ("plates-mount-1", "plates-mount-2", "plates-mount-3", "plates-mount-4"):
    mdir = os.path.join(MOUNTS_DIR, mname, "plates")
    os.makedirs(mdir, exist_ok=True)
    for oldf in os.listdir(mdir):
        if oldf.endswith(".webp"):
            os.remove(os.path.join(mdir, oldf))

web_cards = []
audit_flags = []
sec_subtopics = defaultdict(set)
sec_counts = defaultdict(int)
blok_card_counts = defaultdict(int)
mount_manifest = {}

for card in netter_cards:
    sec_name = card["section"]
    sec_id, sec_code, sec_title, sec_range, mount_name = SECTION_MAP[sec_name]
    sec_counts[sec_id] += 1
    if card.get("subtopic"):
        sec_subtopics[sec_id].add(card["subtopic"])

    unsoed_bloks = infer_bloks(card)
    for b in unsoed_bloks:
        blok_card_counts[b] += 1

    # Images
    images_out = []
    for idx, fname in enumerate(card.get("front_images", []), start=1):
        src_img = os.path.join(plates_src_dir, fname)
        if not os.path.exists(src_img):
            raise FileNotFoundError(f"Missing plate image: {src_img}")
        shutil.copy2(src_img, os.path.join(PLATES_OUT, fname))
        shutil.copy2(src_img, os.path.join(MOUNTS_DIR, mount_name, "plates", fname))
        fsize = os.path.getsize(src_img)
        mount_counts[mount_name] += 1
        mount_sizes[mount_name] += fsize
        mount_manifest[fname] = mount_name

        images_out.append({
            "assetId": f"{card['id']}_img_{idx}",
            "storageType": "static_path",
            "staticPath": f"/assets/plates/{fname}",
            "filename": fname,
            "mountId": mount_name,
            "mimeType": "image/webp",
            "width": 1200,
            "height": 1800,
            "order": idx,
        })

    # Labels
    label_answers = []
    for lbl in card.get("numbered_labels_ta2", []):
        rstat = map_review_status(lbl)
        tid = lbl.get("ta2_id")
        if rstat != "VERIFIED":
            audit_flags.append({
                "cardId": card["id"],
                "title": card["title_source_en"],
                "key": str(lbl["key"]),
                "sourceTextEn": lbl["source_en"],
                "reviewStatus": rstat,
            })
        label_answers.append({
            "key": str(lbl["key"]),
            "sourceTextEn": lbl["source_en"],
            "ta2LatinDisplay": lbl.get("ta2_latin_display") or lbl["source_en"],
            "ta2Id": int(tid) if tid else None,
            "reviewStatus": rstat,
        })

    # Muscle attributes
    ma = card.get("muscle_attributes")
    cleaned_ma = None
    if isinstance(ma, dict):
        non_empty = {k: v for k, v in ma.items() if v}
        if non_empty:
            cleaned_ma = non_empty

    # Tags
    slug_sec = re.sub(r"[^a-z0-9]+", "_", sec_title.lower()).strip("_")
    slug_sub = re.sub(r"[^a-z0-9]+", "_", (card.get("subtopic") or "").lower()).strip("_")
    tags = [f"topografi::{slug_sec}"]
    if slug_sub:
        tags.append(f"subtopik::{slug_sub}")
    for b in unsoed_bloks:
        tags.append(f"blok::{b.replace('blok_', '').replace('_', '.')}")
    tags.append(f"coverage::{(card.get('coverage_status') or 'NETTER_ONLY').lower()}")

    daf_samples = card_to_daf_samples.get(card["id"], [])
    web_cards.append({
        "id": card["id"],
        "netterCode": card["netterCode"],
        "origin": "builtin",
        "isModified": False,
        "deletedAt": None,
        "topographyNodeId": sec_id,
        "topographyAncestry": [sec_id, sec_title, card.get("subtopic") or ""],
        "unsoedBlokIds": unsoed_bloks,
        "dafstrukBlokRefs": card.get("dafstruk_blok_refs") or [],
        "dafstrukEntryCount": card.get("dafstruk_entry_count") or 0,
        "dafstrukSamples": daf_samples[:12],
        "coverageStatus": card.get("coverage_status") or "NETTER_ONLY",
        "atlasPlateRef": card.get("atlas_plate"),
        "tags": tags,
        "front": {
            "images": images_out,
        },
        "back": {
            "titleSourceEn": card["title_source_en"],
            "titleTa2Converted": card["title_ta2"],
            "titleTa2Id": int(card["title_ta2_id"]) if card.get("title_ta2_id") else None,
            "labelAnswers": label_answers,
            "structuredAttributes": cleaned_ma,
            "commentBlock": card.get("comment") or None,
            "clinicalBlock": card.get("clinical") or None,
        },
        "leitner": {
            "box": 1,
            "nextReviewAt": 0,
            "lastReviewedAt": None,
            "streak": 0,
            "lapses": 0,
            "totalReviews": 0,
        },
        "createdAt": 1764800000000,
        "updatedAt": 1764800000000,
    })

# Build taxonomy.json
taxonomy = {
    "version": "2026.1",
    "source": "Netter's Anatomy Flash Cards 4th Ed x Terminologia Anatomica 2nd Ed (2019) x Dafstruk FK Unsoed",
    "topography": [
        {
            "id": sec_id,
            "code": sec_code,
            "title": sec_title,
            "range": sec_range,
            "cardCount": sec_counts[sec_id],
            "subtopics": sorted(sec_subtopics[sec_id]),
        }
        for _, (sec_id, sec_code, sec_title, sec_range, _) in SECTION_MAP.items()
    ],
    "unsoedBloks": [
        {
            "id": bid,
            "code": bcode,
            "title": btitle,
            "description": bdesc,
            "netterCardCount": blok_card_counts[bid],
            "dafstrukEntryCount": compact_daf_bloks.get(bid, {}).get("totalEntries", 0),
            "dafstrukOnlyCount": compact_daf_bloks.get(bid, {}).get("dafstrukOnlyCount", 0),
        }
        for bid, bcode, btitle, bdesc in BLOK_META
    ],
}

# Build mounts.json
mounts_cfg = {
    "mode": "local-first",
    "localBasePath": "/assets/plates/",
    "mounts": {
        "plates-mount-1": {
            "label": "Netter Plates Mount 1 (SEC 01-02: Head, Neck, Back)",
            "fileCount": mount_counts["plates-mount-1"],
            "sizeBytes": mount_sizes["plates-mount-1"],
            "cdnBaseUrl": "",
            "exampleJsDelivr": "https://cdn.jsdelivr.net/gh/<GITHUB_USER>/james-anatomy-plates-1@main/plates/",
        },
        "plates-mount-2": {
            "label": "Netter Plates Mount 2 (SEC 03-05: Thorax, Abdomen, Pelvis)",
            "fileCount": mount_counts["plates-mount-2"],
            "sizeBytes": mount_sizes["plates-mount-2"],
            "cdnBaseUrl": "",
            "exampleJsDelivr": "https://cdn.jsdelivr.net/gh/<GITHUB_USER>/james-anatomy-plates-2@main/plates/",
        },
        "plates-mount-3": {
            "label": "Netter Plates Mount 3 (SEC 06: Upper Limb)",
            "fileCount": mount_counts["plates-mount-3"],
            "sizeBytes": mount_sizes["plates-mount-3"],
            "cdnBaseUrl": "",
            "exampleJsDelivr": "https://cdn.jsdelivr.net/gh/<GITHUB_USER>/james-anatomy-plates-mount-3@main/plates/",
        },
        "plates-mount-4": {
            "label": "Netter Plates Mount 4 (SEC 07: Lower Limb)",
            "fileCount": mount_counts["plates-mount-4"],
            "sizeBytes": mount_sizes["plates-mount-4"],
            "cdnBaseUrl": "",
            "exampleJsDelivr": "https://cdn.jsdelivr.net/gh/<GITHUB_USER>/james-anatomy-plates-mount-4@main/plates/",
        },
    },
    "fileToMount": mount_manifest,
}

# Write README files inside each mount shard so they are ready-to-push GitHub repos
for mname in ("plates-mount-1", "plates-mount-2", "plates-mount-3", "plates-mount-4"):
    m_readme = os.path.join(MOUNTS_DIR, mname, "README.md")
    with open(m_readme, "w", encoding="utf-8") as f:
        f.write(
            f"# {mname}\n\n"
            f"Asset mount repository for **JAMES'S ANATOMY FLASH CARD**.\n\n"
            f"- Files: `{mount_counts[mname]}` WebP plates (300 DPI)\n"
            f"- Total Size: `{mount_sizes[mname] / (1024*1024):.2f} MB`\n\n"
            f"Push this directory as an independent public GitHub repository and mount via jsDelivr/Vercel rewrites in `public/assets/mounts.json` or `VITE_MOUNT_*_URL`.\n"
        )

# Write audit log
audit_log = {
    "totalCards": len(web_cards),
    "totalLabels": sum(len(c["back"]["labelAnswers"]) for c in web_cards),
    "verifiedLabels": sum(1 for c in web_cards for l in c["back"]["labelAnswers"] if l["reviewStatus"] == "VERIFIED"),
    "flaggedLabelsCount": len(audit_flags),
    "flaggedLabels": audit_flags,
    "gates": {
        "AUTO-01_card_parity": len(web_cards) == 324,
        "AUTO-02_image_parity": len(os.listdir(PLATES_OUT)) == 324,
        "AUTO-03_label_parity": all(len(c["back"]["labelAnswers"]) > 0 for c in web_cards),
        "AUTO-04_title_ta2_parity": all(c["back"]["titleTa2Id"] is not None for c in web_cards),
    },
}

with open(os.path.join(DATA_OUT, "cards.json"), "w", encoding="utf-8") as f:
    json.dump(web_cards, f, ensure_ascii=False)
with open(os.path.join(DATA_OUT, "taxonomy.json"), "w", encoding="utf-8") as f:
    json.dump(taxonomy, f, ensure_ascii=False, indent=2)
with open(os.path.join(DATA_OUT, "dafstruk.json"), "w", encoding="utf-8") as f:
    json.dump({"bloks": compact_daf_bloks}, f, ensure_ascii=False)
with open(os.path.join(DATA_OUT, "ta2_audit_log.json"), "w", encoding="utf-8") as f:
    json.dump(audit_log, f, ensure_ascii=False, indent=2)
with open(os.path.join(WEB_DIR, "public", "assets", "mounts.json"), "w", encoding="utf-8") as f:
    json.dump(mounts_cfg, f, ensure_ascii=False, indent=2)

print("Built web dataset successfully!")
print("  cards.json:", len(web_cards), "cards,", os.path.getsize(os.path.join(DATA_OUT, "cards.json")) // 1024, "KB")
print("  dafstruk.json:", os.path.getsize(os.path.join(DATA_OUT, "dafstruk.json")) // 1024, "KB")
print("  taxonomy.json:", os.path.getsize(os.path.join(DATA_OUT, "taxonomy.json")) // 1024, "KB")
print("  plates:", len(os.listdir(PLATES_OUT)), "files")
for m in sorted(mount_counts):
    print(f"  {m}: {mount_counts[m]} files ({mount_sizes[m] / (1024*1024):.2f} MB)")
print("  Blok card counts:", dict(blok_card_counts))
