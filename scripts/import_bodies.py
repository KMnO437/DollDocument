"""Update the static body catalog from the first two sheets of the wiki workbook."""
import argparse
import json
import re
import unicodedata
from pathlib import Path

from openpyxl import load_workbook


METRIC_COLUMNS = {
    "身高(不含头)": "height",
    "脖围": "neck",
    "肩宽": "shoulder",
    "臂长(不含手)": "arm",
    "手长": "hand",
    "腕围": "wrist",
    "臂围": "armCircumference",
    "胸围": "chest",
    "腰围": "waist",
    "臀围": "hip",
    "大腿围": "thighCircumference",
    "小腿围": "calfCircumference",
    "腿长": "leg",
    "脚长": "foot",
    "脚宽": "footWidth",
    "大腿长": "thighLength",
    "小腿长": "calfLength",
}
RADICALS = str.maketrans("⻄⻅⻆⻛⻦⻬⻰", "西见角风鸟齐龙")
ANNOTATED_METRICS = {
    ("height", "含头"): "heightWithHead",
    ("arm", "含手"): "armWithHand",
    ("neck", "脖宽"): "neckWidth",
}


def clean(value):
    if not isinstance(value, str):
        return value
    return re.sub(
        r"[\u2e80-\u2fdf]", lambda match: unicodedata.normalize("NFKC", match[0]), value.translate(RADICALS)
    ).strip() or None


def metric_value(metric, value):
    if not isinstance(value, str):
        return metric, value
    normalized = unicodedata.normalize("NFKC", value)
    annotation = re.fullmatch(r"(\d+(?:\.\d+)?)\s*\(([^)]+)\)", normalized)
    if annotation and (metric, annotation[2]) in ANNOTATED_METRICS:
        return ANNOTATED_METRICS[metric, annotation[2]], float(annotation[1])
    if re.fullmatch(r"\d+(?:\.\d+)?", normalized):
        return metric, float(normalized)
    return metric, value


def read_sheet(sheet, group):
    headings, *rows = sheet.values
    used_ids = set()
    for cells in rows:
        row = dict(zip(headings, map(clean, cells)))
        if not row.get("企划名"):
            continue
        identifier = f'{group}-{row["编号"]}'
        if identifier in used_ids or row["编号"] is None:
            raise ValueError(f"Invalid record number in {sheet.title}: {row['编号']}")
        used_ids.add(identifier)
        metrics = {}
        for column, value in row.items():
            if not column or value is None:
                continue
            key = METRIC_COLUMNS.get(unicodedata.normalize("NFKC", column))
            if key:
                metric, measurement = metric_value(key, value)
                metrics[metric] = measurement
        values = {
            "id": identifier,
            "series": row["企划名"],
            "name": row.get("素体名称"),
            "size": row.get("大小"),
            "mechanism": row.get("bjd/mjd"),
            "gender": row.get("性别"),
            "special": row.get("特体"),
            "parts": row.get("可替换配件"),
            "material": row.get("特殊材质"),
            "note": row.get("备注"),
            "head": row.get("可插头"),
            "metrics": metrics,
        }
        if values["mechanism"]:
            values["mechanism"] = values["mechanism"].upper()
        yield {key: value for key, value in values.items() if value is not None}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("workbook", type=Path)
    args = parser.parse_args()
    workbook = load_workbook(args.workbook, read_only=True, data_only=True)
    standard, special = workbook.worksheets[:2]
    output = Path(__file__).resolve().parents[1] / "dist" / "body-data.js"
    records = {
        "standardBodies": list(read_sheet(standard, "body")),
        "specialBodies": list(read_sheet(special, "special")),
    }
    with output.open("w", encoding="utf-8") as stream:
        for name, rows in records.items():
            stream.write(f"const {name} = [\n")
            for row in rows:
                stream.write("  " + json.dumps(row, ensure_ascii=False) + ",\n")
            stream.write("];\n")


if __name__ == "__main__":
    main()
